(function (root) {
    "use strict";

    const ns = root.AnonymousInspectorWebStructure =
        root.AnonymousInspectorWebStructure || {};

    class DirectoryScanner {
        constructor(module) {
            this.module = module;
            this.maxResponseSize = 256 * 1024;
            this.timeout = 7000;
            this.maxEntries = 500;
            this.controller = null;
        }

        stop() {
            if (this.controller) {
                this.controller.abort();
                this.controller = null;
            }
        }

        normalizeDirectory(rawUrl) {
            const url = new URL(rawUrl, location.href);

            if (url.origin !== location.origin) {
                throw new Error("Directory must belong to the current origin.");
            }

            if (url.username || url.password) {
                throw new Error("URLs containing credentials are not allowed.");
            }

            if (!url.pathname.endsWith("/")) {
                url.pathname += "/";
            }

            url.search = "";
            url.hash = "";

            return url;
        }

        async readLimited(response) {
            if (!response.body) return "";

            const reader = response.body.getReader();
            const decoder = new TextDecoder();

            let output = "";
            let total = 0;
            let truncated = false;

            try {
                while (total < this.maxResponseSize) {
                    const { done, value } = await reader.read();

                    if (done) break;
                    if (!value) continue;

                    const remaining = this.maxResponseSize - total;
                    const chunk = value.subarray(0, remaining);

                    output += decoder.decode(chunk, { stream: true });
                    total += chunk.length;

                    if (chunk.length < value.length) {
                        truncated = true;
                        break;
                    }
                }

                if (!truncated && total >= this.maxResponseSize) {
                    truncated = true;
                }

                output += decoder.decode();

                if (truncated) {
                    throw new Error("Directory response exceeds the maximum allowed size.");
                }
            } finally {
                reader.cancel().catch(() => {});
            }

            return output;
        }

        detectListing(doc) {
            const heading = [
                doc.title || "",
                ...Array.from(doc.querySelectorAll("h1,h2"))
                    .map(item => item.textContent || "")
            ].join(" ");

            if (
                /\bindex of\b/i.test(heading) ||
                /\bdirectory listing\b/i.test(heading) ||
                /\bdirectory contents\b/i.test(heading)
            ) {
                return true;
            }

            const parentLink = Array.from(
                doc.querySelectorAll("a[href]")
            ).some(anchor =>
                /parent directory|^\s*\.\.\/?\s*$/i.test(
                    anchor.textContent.trim()
                )
            );

            const tableHeaders = Array.from(
                doc.querySelectorAll("th")
            ).map(item => item.textContent.trim().toLowerCase());

            const hasListingHeaders =
                tableHeaders.some(value => value === "name") &&
                tableHeaders.some(value =>
                    value.includes("last modified") ||
                    value === "size"
                );

            return parentLink && hasListingHeaders;
        }

        extractEntries(doc, directoryUrl) {
            const entries = [];
            const seen = new Set();

            for (const anchor of doc.querySelectorAll("a[href]")) {
                if (entries.length >= this.maxEntries) break;

                const label = anchor.textContent.trim();
                const href = anchor.getAttribute("href");

                if (!href || !label) continue;
                if (/^(?:\?|#|javascript:|mailto:|data:|blob:)/i.test(href)) continue;
                if (/parent directory|^\.\.\/?$/i.test(label)) continue;

                let url;

                try {
                    url = new URL(href, directoryUrl);
                } catch {
                    continue;
                }

                if (url.origin !== directoryUrl.origin) continue;
                if (url.username || url.password) continue;
                if (!url.pathname.startsWith(directoryUrl.pathname)) continue;

                url.search = "";
                url.hash = "";

                if (url.href === directoryUrl.href) continue;
                if (seen.has(url.href)) continue;

                seen.add(url.href);

                const isDirectory = url.pathname.endsWith("/");
                const record = this.module.analyzer.analyze(
                    url.href,
                    "directory-listing",
                    {
                        status: "observed"
                    }
                );

                if (!record) continue;

                record.status = "observed";
                record.directoryListing = true;
                // A directory listing is direct evidence that a non-slash
                // entry is a file, even when its filename has no extension.
                record.type = isDirectory
                    ? "directory"
                    : (record.type === "endpoint" ? "file" : record.type);
                record.tags.push("directory-listing");

                entries.push(record);
            }

            return entries;
        }

        async scan(rawUrl) {
            const directoryUrl = this.normalizeDirectory(rawUrl);
            const controller = new AbortController();

            this.controller = controller;

            const timeoutId = setTimeout(
                () => controller.abort(),
                this.timeout
            );

            try {
                const response = await Framework.SiteIntelligence.fetch(directoryUrl.href, {
                    method: "GET",
                    credentials: "same-origin",
                    cache: "no-store",
                    maxContentSize: this.maxResponseSize
                });

                if (response.status === 403) {
                    // HTTP 403 means the directory exists but listing access is
                    // denied. Keep it in the tree; it is not a missing resource.
                    const record = this.module.analyzer.analyze(
                        directoryUrl.href,
                        "directory-scan",
                        { status: "observed" }
                    );

                    if (record) {
                        record.type = "directory";
                        record.status = "browsing-disabled";
                        record.httpStatus = 403;
                        record.directoryListing = false;
                        record.tags = [...new Set([
                            ...(record.tags || []),
                            "directory",
                            "directory-browsing-disabled",
                            "http-403"
                        ])];
                        await this.module.store.upsertMany([record]);
                    }

                    return {
                        directory: directoryUrl.href,
                        entries: 0,
                        httpStatus: 403,
                        listingEnabled: false,
                        scannedAt: new Date().toISOString()
                    };
                }

                if (!response.ok) {
                    throw new Error("Directory request returned HTTP " + response.status);
                }

                const finalUrl = new URL(response.url || directoryUrl.href);

                if (finalUrl.origin !== location.origin) {
                    throw new Error("Cross-origin response rejected.");
                }

                if (finalUrl.username || finalUrl.password) {
                    throw new Error("Response URL contains credentials.");
                }

                const contentType =
                    response.headers.get("content-type") || "";

                if (!/text\/html/i.test(contentType)) {
                    throw new Error("Response is not an HTML directory listing.");
                }

                const html = await response.text();

                if (!html || new TextEncoder().encode(html).byteLength > this.maxResponseSize) {
                    throw new Error("Directory response is empty or exceeds the maximum allowed size.");
                }

                const doc = new DOMParser().parseFromString(
                    html,
                    "text/html"
                );

                if (!this.detectListing(doc)) {
                    throw new Error("Directory listing was not detected.");
                }

                const entries = this.extractEntries(doc, finalUrl);

                const directoryRecord = this.module.analyzer.analyze(
                    finalUrl.href,
                    "directory-scan",
                    {
                        status: "confirmed",
                        contentType
                    }
                );

                if (!directoryRecord) {
                    throw new Error("Directory record could not be created.");
                }

                directoryRecord.status = "confirmed";
                directoryRecord.directoryListing = true;
                directoryRecord.tags.push("directory-listing");

                const service = Framework.SiteIntelligence;

                if (!service || typeof service.discoverMany !== "function") {
                    throw new Error("Central Site Intelligence service is unavailable.");
                }

                const discovered = [directoryRecord, ...entries];

                await service.discoverMany(
                    discovered.map(record => ({
                        url: record.url,
                        source: "WebStructureInspector.DirectoryScanner",
                        tags: [...(record.tags || []), "directory-listing"],
                        metadata: {
                            resourceType: record.type,
                            directoryListing: true
                        }
                    }))
                );

                const inspectionCandidates = entries
                    .map(entry => ({
                        entry,
                        policy: this.module.analyzer.getInspectionPolicy(entry.url)
                    }))
                    .filter(item => item.policy.inspect);

                const validation = inspectionCandidates.length
                    ? await service.scanMany(
                        inspectionCandidates.map(({ entry, policy }) => ({
                            url: entry.url,
                            source: "WebStructureInspector.DirectoryScanner",
                            needContent: policy.needContent === true,
                            validateContent: true,
                            maxContentSize: 64 * 1024
                        })),
                        {
                            source: "WebStructureInspector.DirectoryScanner",
                            force: true
                        }
                    )
                    : [];

                const validatedByUrl = new Map(
                    validation.map(result => [result.url, result])
                );
                const missingUrls = [];

                for (const entry of entries) {
                    const policy = this.module.analyzer.getInspectionPolicy(entry.url);

                    if (!policy.inspect) {
                        // Archives, images, media and unknown extensions are
                        // path-only resources. Do not issue even a HEAD request.
                        entry.status = "observed";
                        entry.tags.push("not-fetched");
                        continue;
                    }

                    const result = validatedByUrl.get(entry.url);
                    const record = result?.record;

                    if (!record) {
                        entry.status = "unverified";
                        continue;
                    }

                    entry.httpStatus = record.httpStatus;
                    entry.contentType = record.contentType || null;

                    if (
                        record.httpStatus === 404 ||
                        record.status === "not-found" ||
                        record.status === "soft-not-found" ||
                        record.semanticStatus === "soft-404"
                    ) {
                        missingUrls.push(entry.url);
                        continue;
                    }

                    if (record.status === "accessible" && record.httpStatus === 200) {
                        if (
                            policy.kind === "text" &&
                            (
                                result.contentAvailable !== true ||
                                !/^(?:text\/|application\/(?:json|xml|javascript|x-yaml|yaml))/i
                                    .test(record.contentType || "")
                            )
                        ) {
                            entry.status = "observed";
                            entry.tags.push("content-not-inspected");
                        } else {
                            entry.status = "verified";
                        }
                    } else {
                        entry.status = record.status || "unverified";
                    }
                }

                if (missingUrls.length) {
                    await this.module.store.removeMany(missingUrls);
                }

                const currentDiscovered = [
                    directoryRecord,
                    ...entries.filter(entry => !missingUrls.includes(entry.url))
                ];
                await this.module.store.replaceMany(currentDiscovered);

                return {
                    directory: finalUrl.href,
                    entries: entries.length,
                    scannedAt: new Date().toISOString()
                };
            } finally {
                clearTimeout(timeoutId);

                if (this.controller === controller) {
                    this.controller = null;
                }
            }
        }
    }

    ns.DirectoryScanner = DirectoryScanner;

})(globalThis);