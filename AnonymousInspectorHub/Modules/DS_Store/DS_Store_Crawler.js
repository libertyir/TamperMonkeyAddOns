(function (Framework) {
    "use strict";

    class DSStoreCrawler extends Framework.BaseModule {
        static id = "DS_Store_Crawler";
        static title = "DS_Store Crawler";
        static description = "Analyze DS_Store entries without downloading binary resources";
        static scanPolicy = { scope: "directory", defaultTTL: "always" };

        constructor() {
            super();
            this.cancelled = false;
            this.maxDirectories = 500;
            this.maxEntries = 8000;
            this.maxTextSize = 64 * 1024;
            this.directoryNames = new Set([
                ".git", ".svn", ".hg", ".well-known", ".github",
                ".vscode", ".idea", "node_modules", "vendor", "storage",
                "cache", "logs", "backup", "backups", "uploads",
                "images", "assets", "static", "public", "src", "dist"
            ]);
            this.stats = null;
        }

        normalizeDirectory(raw) {
            const url = new URL(raw, location.href);
            if (url.origin !== location.origin || url.username || url.password) {
                throw new Error("DS_Store crawler is restricted to the current origin.");
            }
            url.search = "";
            url.hash = "";
            if (!url.pathname.endsWith("/")) url.pathname += "/";
            return url.href;
        }

        makeEntryUrl(directory, name) {
            const value = String(name || "").trim();
            if (!value || value === "." || value === ".." ||
                /[\\/\\\\\u0000-\u001f]/.test(value)) return null;
            try {
                const url = new URL(encodeURIComponent(value), directory);
                if (url.origin !== location.origin) return null;
                url.search = "";
                url.hash = "";
                return url;
            } catch {
                return null;
            }
        }

        getExtension(name) {
            const match = String(name).toLowerCase().match(/\.([a-z0-9]{1,12})$/);
            return match ? match[1] : "";
        }

        isValidResult(result) {
            const record = result?.record;
            return result?.status === 200 &&
                record?.httpStatus === 200 &&
                record?.status === "accessible" &&
                ![
                    "not-found", "soft-404", "forbidden", "soft-403",
                    "redirect", "soft-redirect", "authentication-required",
                    "invalid-content", "http-error"
                ].includes(result.semanticStatus || record.semanticStatus);
        }

        async saveTreeRecord(record) {
            if (!record || typeof record.url !== "string") return null;

            const stores = globalThis.AnonymousInspectorWebStructure?.stores;
            const records = stores?.get(location.origin);
            if (!(records instanceof Map)) return null;

            let normalized;
            try {
                normalized = new URL(record.url);
            } catch {
                return null;
            }
            if (normalized.origin !== location.origin) return null;

            normalized.search = "";
            normalized.hash = "";
            const url = normalized.href;
            const key = normalized.pathname;
            const previous = records.get(key) || {};
            const incomingTags = record.status === "verified"
                ? (record.tags || []).filter(tag => tag !== "not-fetched")
                : (record.tags || []);
            const merged = {
                ...previous,
                ...record,
                url,
                path: key,
                sources: [...new Set([
                    ...(previous.sources || []),
                    ...(record.sources || [])
                ])],
                tags: [...new Set([
                    ...(previous.tags || []).filter(tag =>
                        !(record.status === "verified" && tag === "not-fetched")
                    ),
                    ...incomingTags
                ])],
                firstSeen: previous.firstSeen || record.firstSeen ||
                    new Date().toISOString(),
                lastSeen: new Date().toISOString()
            };

            records.set(key, merged);
            await Framework.Storage.saveMetadata(
                "web-structure-tree:" + location.origin,
                {
                    version: 1,
                    origin: location.origin,
                    updatedAt: new Date().toISOString(),
                    records: [...records.values()]
                }
            );
            return merged;
        }

        async discoverPath(url, type, tags = [], source = "ds-store-crawler") {
            const service = Framework.SiteIntelligence;
            const rawUrl = url.href || String(url);
            const metadata = {
                resourceType: type,
                contentInspected: false,
                crawlerMode: this.stats.mode
            };
            await service.discoverMany([{
                url: rawUrl,
                source,
                tags: ["ds-store-crawler", ...tags],
                metadata
            }]);

            // Discovery events belong to Site Intelligence; mirror the
            // resulting path into the WSI tree immediately as well.
            const stores = globalThis.AnonymousInspectorWebStructure?.stores;
            const store = stores?.get(location.origin);
            const analyzer = globalThis.AnonymousInspectorWebStructure?.ResourceAnalyzer;
            const treeRecord = analyzer
                ? new analyzer().analyze(rawUrl, source, {
                    status: "observed",
                    contentType: null
                })
                : null;

            if (store && treeRecord) {
                if (type === "directory") {
                    treeRecord.type = "directory";
                } else if (
                    ["file", "binary"].includes(type) &&
                    treeRecord.type === "endpoint"
                ) {
                    treeRecord.type = type;
                }
                treeRecord.status = "observed";
                treeRecord.sources = [...new Set([
                    ...(treeRecord.sources || []),
                    source
                ])];
                treeRecord.tags = [...new Set([
                    ...(treeRecord.tags || []),
                    "ds-store-crawler",
                    "not-fetched",
                    ...tags
                ])];
                treeRecord.metadata = metadata;
                const previous = store.get(new URL(rawUrl).pathname);
                treeRecord.sources = [...new Set([
                    ...(previous?.sources || []),
                    ...(treeRecord.sources || [])
                ])];
                treeRecord.tags = [...new Set([
                    ...(previous?.tags || []),
                    ...(treeRecord.tags || [])
                ])];
                await this.saveTreeRecord(treeRecord);
            }

            this.stats.pathsAdded++;
        }

        async scanTextFile(url) {
            const result = await Framework.SiteIntelligence.scan(url.href, {
                source: "DS_Store_Crawler",
                force: true,
                needContent: true,
                validateContent: true,
                maxContentSize: this.maxTextSize
            });

            if (!this.isValidResult(result)) {
                this.stats.invalid++;
                return;
            }

            const record = result.record;
            const contentType = String(
                result.contentType || record.contentType || ""
            ).toLowerCase();
            const content = typeof result.content === "string"
                ? result.content
                : "";
            const isText = /^(?:text\/|application\/(?:json|xml|javascript|x-javascript|x-yaml|yaml|graphql|sql))/i
                .test(contentType) || (
                    !contentType &&
                    !Array.from(content).some(character => {
                        const code = character.charCodeAt(0);
                        return code === 0 ||
                            (code < 32 && ![9, 10, 13].includes(code));
                    })
                );

            if (!isText || !result.contentAvailable ||
                typeof result.content !== "string") {
                await this.discoverPath(url, "file", ["content-not-inspected"]);
                this.stats.unknown++;
                return;
            }

            const length = Number(record.contentLength);
            if (Number.isFinite(length) && length > this.maxTextSize) {
                await this.discoverPath(url, "file", ["content-too-large"]);
                this.stats.unknown++;
                return;
            }

            // Site Intelligence already emitted resource:content for the
            // sensitive-data inspector as part of the successful scan.
            const stores = globalThis.AnonymousInspectorWebStructure?.stores;
            const store = stores?.get(location.origin);
            const analyzer = globalThis.AnonymousInspectorWebStructure?.ResourceAnalyzer;
            if (store && analyzer) {
                const treeRecord = new analyzer().analyze(
                    url.href,
                    "ds-store-crawler",
                    { status: "verified", contentType }
                );
                if (treeRecord) {
                    treeRecord.status = "verified";
                    treeRecord.httpStatus = 200;
                    treeRecord.metadata = {
                        crawlerMode: this.stats.mode,
                        contentInspected: true,
                        contentType
                    };
                    treeRecord.tags = [...new Set([
                        ...(treeRecord.tags || []),
                        "ds-store-crawler",
                        "text-content-inspected"
                    ])];
                    await this.saveTreeRecord(treeRecord);
                }
            }
            this.stats.textFiles++;
        }

        async verifyDirectory(url) {
            const directoryUrl = new URL(url.href);
            if (!directoryUrl.pathname.endsWith("/")) {
                directoryUrl.pathname += "/";
            }

            const result = await Framework.SiteIntelligence.scan(
                directoryUrl.href,
                {
                    source: "DS_Store_Crawler.Directory",
                    force: true,
                    needContent: false,
                    validateContent: true,
                    maxContentSize: 16 * 1024
                }
            );

            if (!this.isValidResult(result)) {
                this.stats.directoryProbeFailures++;
                return false;
            }

            this.stats.directoriesVerified++;
            await this.discoverPath(
                directoryUrl,
                "directory",
                ["directory", "directory-verified"]
            );
            const stores = globalThis.AnonymousInspectorWebStructure?.stores;
            const store = stores?.get(location.origin);
            if (store) {
                const existing = store.get(new URL(directoryUrl.href).pathname);
                if (existing) {
                    existing.status = "verified";
                    existing.httpStatus = 200;
                    existing.tags = [...new Set([
                        ...(existing.tags || []).filter(tag => tag !== "not-fetched"),
                        "directory-verified"
                    ])];
                    await this.saveTreeRecord(existing);
                }
            }
            return true;
        }

        async parseDirectory(directoryUrl) {
            if (this.cancelled) return null;
            try {
                return await Framework.Scanners.start("DS_Store_Scanner", {
                    force: true,
                    directoryUrl,
                    fileUrl: new URL(".DS_Store", directoryUrl).href
                });
            } catch {
                this.stats.directoriesWithoutStore++;
                return null;
            }
        }

        getKnownDirectories() {
            const output = new Set([location.origin + "/"]);
            const stores = globalThis.AnonymousInspectorWebStructure?.stores;
            const store = stores?.get(location.origin);
            if (store instanceof Map) {
                for (const record of store.values()) {
                    if (record.type === "directory" && record.url) {
                        try {
                            output.add(this.normalizeDirectory(record.url));
                        } catch { }
                    }
                }
            }
            return [...output];
        }

        async scan(context = {}) {
            this.cancelled = false;
            const mode = context.mode === "tree" ? "tree" : "current";
            this.stats = {
                mode,
                directoriesVisited: 0,
                directoriesWithStore: 0,
                directoriesWithoutStore: 0,
                directoriesVerified: 0,
                directoryProbeFailures: 0,
                entriesFound: 0,
                pathsAdded: 0,
                textFiles: 0,
                unknown: 0,
                invalid: 0,
                duplicates: 0,
                filesQueued: 0,
                filesInspected: 0
            };

            // Tree mode always starts at the origin root. Current mode is
            // restricted to the requested directory.
            const start = this.normalizeDirectory(
                mode === "tree"
                    ? location.origin + "/"
                    : (context.directoryUrl || location.href)
            );
            const visited = new Set();
            const entriesSeen = new Set();
            const postOrder = [];

            const discoverRecursively = async directory => {
                if (
                    this.cancelled ||
                    visited.size >= this.maxDirectories ||
                    entriesSeen.size >= this.maxEntries
                ) return;

                let normalized;
                try {
                    normalized = this.normalizeDirectory(directory);
                } catch {
                    return;
                }

                if (visited.has(normalized)) {
                    this.stats.duplicates++;
                    return;
                }

                visited.add(normalized);
                this.stats.directoriesVisited++;

                const parsed = await this.parseDirectory(normalized);
                const files = [];

                if (parsed && Array.isArray(parsed.records)) {
                    this.stats.directoriesWithStore++;

                    // DS_Store structureType is Finder metadata, not a
                    // reliable file/folder discriminator. To avoid requesting
                    // ordinary files as directories (for example sample.php),
                    // only probe explicitly recognized directory names.
                    // Unknown directory names are intentionally skipped as
                    // recursion candidates; their paths are still recorded.
                    const candidates = [];
                    const directoryCandidates = [];

                    for (const item of parsed.records) {
                        const name = String(item.name || "").trim();
                        const url = this.makeEntryUrl(normalized, name);
                        if (!url) continue;

                        const key = url.href;
                        if (entriesSeen.has(key)) {
                            this.stats.duplicates++;
                            continue;
                        }
                        entriesSeen.add(key);
                        this.stats.entriesFound++;

                        const entry = {
                            name,
                            url,
                            property: String(item.property || "")
                        };

                        if (this.directoryNames.has(name.toLowerCase())) {
                            directoryCandidates.push(entry);
                        } else {
                            candidates.push(entry);
                        }

                        if (entriesSeen.size >= this.maxEntries) break;
                    }

                    // Recurse only into known directory names (including
                    // special dot-directories such as .git and .well-known).
                    // Files, especially names with extensions, are never
                    // probed as directories and are deferred to phase 2.
                    for (const candidate of directoryCandidates) {
                        if (this.cancelled ||
                            visited.size >= this.maxDirectories) break;

                        const directoryUrl = new URL(candidate.url.href);
                        if (!directoryUrl.pathname.endsWith("/")) {
                            directoryUrl.pathname += "/";
                        }

                        if (await this.verifyDirectory(directoryUrl)) {
                            // Both modes recurse: "current" starts at the
                            // selected DS_Store directory, while "tree"
                            // starts at the origin root.
                            await discoverRecursively(directoryUrl.href);
                        }
                    }

                    for (const candidate of candidates) {
                        const extension = this.getExtension(candidate.name);
                        const analyzer = globalThis.AnonymousInspectorWebStructure?.ResourceAnalyzer;
                        const policy = analyzer
                            ? new analyzer().getInspectionPolicy(candidate.url.href)
                            : { kind: "unknown" };
                        const binary = policy.kind === "binary";
                        const inferredType = analyzer
                            ? new analyzer().analyze(candidate.url.href, "ds-store-crawler")
                            : null;
                        const fileType = binary
                            ? "binary"
                            : (inferredType?.type && inferredType.type !== "endpoint"
                                ? inferredType.type
                                : "file");

                        files.push(candidate);
                        await this.discoverPath(
                            candidate.url,
                            fileType,
                            [
                                "not-fetched",
                                binary
                                    ? "binary-not-fetched"
                                    : extension
                                        ? "awaiting-file-inspection"
                                        : "unclassified-entry-not-recursed",
                                candidate.property
                                    ? "ds-store-property:" + candidate.property
                                    : "ds-store-property-unknown"
                            ]
                        );
                    }
                } else {
                    this.stats.directoriesWithoutStore++;
                }

                // A directory is appended only after all its descendants:
                // this list is therefore ordered deepest-first.
                postOrder.push({
                    directory: normalized,
                    files
                });
            };

            await discoverRecursively(start);

            // Phase 2: inspect files bottom-up, starting at leaf directories.
            // Binary and unknown resources remain path-only records.
            for (const entry of postOrder) {
                if (this.cancelled) break;

                for (const file of entry.files) {
                    if (this.cancelled) break;

                    const analyzer = globalThis.AnonymousInspectorWebStructure?.ResourceAnalyzer;
                    const policy = analyzer
                        ? new analyzer().getInspectionPolicy(file.url.href)
                        : { kind: "unknown", inspect: false };

                    if (!["text", "page"].includes(policy.kind)) {
                        this.stats.unknown++;
                        continue;
                    }

                    this.stats.filesQueued++;
                    await this.scanTextFile(file.url);
                    this.stats.filesInspected++;
                }
            }

            this.available = true;
            return {
                ...this.stats,
                directoriesQueued: 0,
                discoveryOrder: "depth-first",
                inspectionOrder: "bottom-up",
                limitReached: visited.size >= this.maxDirectories ||
                    entriesSeen.size >= this.maxEntries,
                cancelled: this.cancelled,
                completedAt: new Date().toISOString()
            };
        }
        stop() {
            this.cancelled = true;
        }
    }

    Framework.register(DSStoreCrawler.id, DSStoreCrawler);
})(Framework);
