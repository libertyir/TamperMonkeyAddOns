(function (root) {
    "use strict";

    const ns = root.AnonymousInspectorWebStructure =
        root.AnonymousInspectorWebStructure || {};

    class Grabber {
        constructor(module) {
            this.module = module;
            this.maxPages = 30;
            this.maxDepth = 2;
            this.maxPageSize = 64 * 1024;
            this.timeout = 7000;
        }

        isAllowed(url) {
            if (!["http:", "https:"].includes(url.protocol)) {
                return false;
            }

            if (url.username || url.password) return false;

            if (url.origin === location.origin) return true;

            if (this.module.settings.grabberScope !== "subdomain") {
                return false;
            }

            const base = location.hostname.toLowerCase();
            const host = url.hostname.toLowerCase();

            return host.endsWith("." + base);
        }

        isPageUrl(url) {
            const policy = this.module.analyzer.getInspectionPolicy(url.href);
            // Only follow explicit HTML pages and directory URLs. An
            // extensionless path is ambiguous and must remain path-only.
            return policy.kind === "page" || policy.kind === "directory";
        }

        async readLimited(response) {
            if (!response.body) return "";

            const reader = response.body.getReader();
            const decoder = new TextDecoder();

            let output = "";
            let total = 0;
            let truncated = false;

            try {
                while (total < this.maxPageSize) {
                    const { done, value } = await reader.read();

                    if (done) break;
                    if (!value) continue;

                    const remaining = this.maxPageSize - total;
                    const chunk = value.subarray(0, remaining);

                    output += decoder.decode(chunk, { stream: true });
                    total += chunk.length;

                    if (chunk.length < value.length) {
                        truncated = true;
                        break;
                    }
                }

                if (!truncated && total >= this.maxPageSize) {
                    truncated = true;
                }

                output += decoder.decode();

                if (truncated) {
                    throw new Error("Page response exceeds the maximum allowed size.");
                }
            } finally {
                reader.cancel().catch(() => {});
            }

            return output;
        }

        extractLinks(doc, baseUrl) {
            const links = new Set();

            for (const anchor of doc.querySelectorAll("a[href]")) {
                try {
                    const url = new URL(
                        anchor.getAttribute("href"),
                        baseUrl
                    );

                    url.hash = "";

                    if (!this.isAllowed(url)) continue;
                    if (!this.isPageUrl(url)) continue;

                    links.add(url.href);
                } catch {
                }
            }

            return [...links];
        }

        extractResources(doc, baseUrl) {
            const resources = [];
            const seen = new Set();

            const selectors = [
                "script[src]",
                "link[href]",
                "img[src]",
                "source[src]",
                "iframe[src]",
                "video[src]",
                "audio[src]",
                "track[src]",
                "object[data]",
                "embed[src]"
            ];

            for (const element of doc.querySelectorAll(
                selectors.join(",")
            )) {
                const raw =
                    element.getAttribute("src") ||
                    element.getAttribute("href") ||
                    element.getAttribute("data");

                if (!raw) continue;

                try {
                    const url = new URL(raw, baseUrl);

                    if (!this.isAllowed(url)) continue;
                    if (seen.has(url.href)) continue;

                    seen.add(url.href);

                    const record = this.module.analyzer.analyze(
                        url.href,
                        "grabber-resource"
                    );

                    if (!record) continue;

                    record.status = "observed";
                    resources.push(record);
                } catch {
                }
            }

            return resources;
        }

        async fetchPage(rawUrl, redirectCount = 0) {
            const url = new URL(rawUrl);
            const currentDocumentUrl = new URL(location.href);
            currentDocumentUrl.hash = "";
            const requestedDocumentUrl = new URL(url.href);
            requestedDocumentUrl.hash = "";

            const isCurrentHtmlDocument =
                requestedDocumentUrl.href === currentDocumentUrl.href &&
                /html/i.test(document.contentType || "");

            if (!this.isAllowed(url)) {
                throw new Error("Page is outside the configured Grabber scope.");
            }

            // The current tab already has the authoritative HTML document.
            // Re-fetching it can fail on redirects, anti-bot rules, or a
            // non-HTML response despite the page being visibly rendered.
            if (isCurrentHtmlDocument) {
                const currentUrl = new URL(location.href);
                currentUrl.hash = "";
                const links = this.extractLinks(document, currentUrl.href);
                const resources = this.extractResources(document, currentUrl.href);

                Framework.SiteIntelligence?.publishContent?.(
                    currentUrl.href,
                    document.documentElement?.outerHTML || "",
                    {
                        source: "WebStructureInspector.Grabber",
                        contentType: document.contentType || "text/html"
                    }
                );

                return {
                    url: currentUrl.href,
                    links,
                    resources
                };
            }

            if (!this.isPageUrl(url)) {
                throw new Error("URL is not classified as an HTML page or directory.");
            }

            const controller = new AbortController();
            const timeoutId = setTimeout(
                () => controller.abort(),
                this.timeout
            );

            try {
                const response = await fetch(url.href, {
                    method: "GET",
                    credentials: url.origin === location.origin
                        ? "same-origin"
                        : "omit",
                    redirect: "follow",
                    cache: "no-store",
                    signal: controller.signal,
                    headers: {
                        "Accept": "text/html"
                    }
                });

                if (!response.ok) {
                    throw new Error("Page request failed with HTTP " + response.status);
                }

                const finalUrl = new URL(response.url || url.href);

                if (!this.isAllowed(finalUrl)) {
                    throw new Error("Redirected page is outside the configured Grabber scope.");
                }

                const contentType =
                    response.headers.get("content-type") || "";

                if (!/text\/html/i.test(contentType)) {
                    throw new Error("Response is not HTML (Content-Type: " + (contentType || "missing") + ").");
                }

                const html = await this.readLimited(response);
                if (!html) {
                    throw new Error("Page response is empty.");
                }

                // Grabber uses its own bounded fetch pipeline, so explicitly
                // publish the fetched page to the shared sensitive-data monitor.
                Framework.SiteIntelligence?.publishContent?.(
                    finalUrl.href,
                    html,
                    {
                        source: "WebStructureInspector.Grabber",
                        contentType
                    }
                );

                const doc = new DOMParser().parseFromString(
                    html,
                    "text/html"
                );

                return {
                    url: finalUrl.href,
                    links: this.extractLinks(doc, finalUrl.href),
                    resources: this.extractResources(doc, finalUrl.href)
                };
            } finally {
                clearTimeout(timeoutId);
            }
        }

        async run(startUrl = location.href) {
            const start = new URL(startUrl);

            if (!this.isAllowed(start)) {
                throw new Error("Grabber start URL is outside the configured scope.");
            }

            start.hash = "";

            const queue = [{ url: start.href, depth: 0 }];
            const visited = new Set();
            const collected = [];
            const collectedResources = new Set();
            let pagesVisited = 0;
            let pagesFailed = 0;
            this.module.grabberProgress = {
                startUrl: start.href,
                currentUrl: start.href,
                pagesVisited,
                pagesFailed,
                queued: queue.length,
                resourcesFound: 0,
                status: "running"
            };
            this.module.uiManager?.refresh();

            while (
                queue.length &&
                visited.size < this.maxPages
            ) {
                const item = queue.shift();

                if (visited.has(item.url)) continue;
                visited.add(item.url);

                let page;

                try {
                    page = await this.fetchPage(item.url);
                } catch (error) {
                    pagesFailed++;
                    this.module.grabberProgress = {
                        ...this.module.grabberProgress,
                        currentUrl: item.url,
                        pagesVisited,
                        pagesFailed,
                        lastError: error.message || String(error)
                    };
                    this.module.uiManager?.refresh();
                    continue;
                }

                if (!page) {
                    pagesFailed++;
                    this.module.grabberProgress = {
                        ...this.module.grabberProgress,
                        currentUrl: item.url,
                        pagesVisited,
                        pagesFailed,
                        lastError: "Page could not be fetched as same-scope HTML."
                    };
                    this.module.uiManager?.refresh();
                    continue;
                }

                visited.add(page.url);
                pagesVisited++;

                const pageRecord = this.module.analyzer.analyze(
                    page.url,
                    "grabber-page"
                );

                if (pageRecord) {
                    pageRecord.status = "confirmed";
                    collected.push(pageRecord);
                }

                for (const resource of page.resources) {
                    if (collectedResources.has(resource.path)) continue;

                    collectedResources.add(resource.path);
                    collected.push(resource);
                }

                if (item.depth < this.maxDepth) {
                    for (const link of page.links) {
                        if (!visited.has(link)) {
                            queue.push({
                                url: link,
                                depth: item.depth + 1
                            });
                        }
                    }
                }

                this.module.grabberProgress = {
                    ...this.module.grabberProgress,
                    currentUrl: page.url,
                    pagesVisited,
                    pagesFailed,
                    queued: queue.length,
                    resourcesFound: collectedResources.size,
                    lastError: null
                };
                this.module.uiManager?.refresh();
            }

            const service = Framework.SiteIntelligence;

            if (!service || typeof service.discoverMany !== "function") {
                throw new Error("Central Site Intelligence service is unavailable.");
            }

            await service.discoverMany(
                collected.map(record => ({
                    url: record.url,
                    source: "WebStructureInspector.Grabber",
                    tags: record.tags || [],
                    metadata: {
                        resourceType: record.type
                    }
                }))
            );

            const inspectionCandidates = collected.filter(record =>
                this.module.analyzer.getInspectionPolicy(record.url).kind === "text"
            );

            const validation = inspectionCandidates.length
                ? await service.scanMany(
                    inspectionCandidates.map(record => ({
                        url: record.url,
                        source: "WebStructureInspector.Grabber",
                        needContent: true,
                        validateContent: true,
                        maxContentSize: 64 * 1024
                    })),
                    {
                        source: "WebStructureInspector.Grabber",
                        force: true
                    }
                )
                : [];

            const validatedByUrl = new Map(
                validation.map(result => [result.url, result])
            );
            const rejectedTextUrls = [];

            for (const record of inspectionCandidates) {
                const result = validatedByUrl.get(record.url);
                if (
                    result?.status === 200 &&
                    result.record?.status === "accessible" &&
                    result.record?.httpStatus === 200
                ) {
                    record.status = "verified";
                    record.httpStatus = 200;
                    record.contentType = result.record.contentType || null;
                } else if (result) {
                    rejectedTextUrls.push(record.url);
                }
            }

            if (rejectedTextUrls.length) {
                await this.module.store.removeMany(rejectedTextUrls);
            }

            await this.module.store.upsertMany(
                collected.filter(record => !rejectedTextUrls.includes(record.url))
            );

            this.module.grabberProgress = {
                ...this.module.grabberProgress,
                pagesVisited,
                pagesFailed,
                queued: 0,
                resourcesFound: collectedResources.size,
                status: "complete"
            };

            return {
                pagesVisited,
                pagesFailed,
                resourcesFound: collectedResources.size,
                completedAt: new Date().toISOString()
            };
        }
    }

    ns.Grabber = Grabber;

})(globalThis);
