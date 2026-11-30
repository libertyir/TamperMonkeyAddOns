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
                this.stats.invalid++;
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
            this.stats = {
                mode: context.mode === "tree" ? "tree" : "current",
                directoriesVisited: 0,
                directoriesWithStore: 0,
                directoriesWithoutStore: 0,
                directoriesVerified: 0,
                entriesFound: 0,
                pathsAdded: 0,
                textFiles: 0,
                unknown: 0,
                invalid: 0,
                duplicates: 0
            };

            const mode = this.stats.mode;
            const start = this.normalizeDirectory(
                context.directoryUrl || location.href
            );
            const queue = mode === "tree"
                ? this.getKnownDirectories()
                : [start];
            if (!queue.includes(start)) queue.unshift(start);

            const visited = new Set();
            const entriesSeen = new Set();

            while (queue.length && !this.cancelled &&
                visited.size < this.maxDirectories &&
                entriesSeen.size < this.maxEntries) {
                const directory = queue.shift();
                let normalized;
                try {
                    normalized = this.normalizeDirectory(directory);
                } catch {
                    continue;
                }
                if (visited.has(normalized)) {
                    this.stats.duplicates++;
                    continue;
                }
                visited.add(normalized);
                this.stats.directoriesVisited++;

                const parsed = await this.parseDirectory(normalized);
                if (!parsed || !Array.isArray(parsed.records)) continue;
                this.stats.directoriesWithStore++;

                const childDirectories = [];
                for (const item of parsed.records) {
                    if (this.cancelled || entriesSeen.size >= this.maxEntries) break;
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

                    const extension = this.getExtension(name);
                    const stores = globalThis.AnonymousInspectorWebStructure?.stores;
                    const treeStore = stores?.get(location.origin);
                    const knownTreeDirectory = treeStore instanceof Map
                        ? treeStore.get(
                            new URL(
                                url.href.endsWith("/") ? url.href : url.href + "/"
                            ).pathname
                        )?.type === "directory"
                        : false;

                    // DS_Store names do not reliably encode file-vs-folder.
                    // Never probe an ambiguous extensionless item: it may be
                    // a binary file. Only known folder names or directories
                    // already classified by WebStructure may be requested.
                    const isDirectoryCandidate =
                        this.directoryNames.has(name.toLowerCase()) ||
                        knownTreeDirectory;

                    if (isDirectoryCandidate) {
                        const directoryUrl = new URL(url.href);
                        if (!directoryUrl.pathname.endsWith("/")) {
                            directoryUrl.pathname += "/";
                        }

                        const valid = await this.verifyDirectory(directoryUrl);
                        if (valid) {
                            // verifyDirectory has already registered the path.
                            childDirectories.push(directoryUrl.href);
                        } else {
                            await this.discoverPath(
                                url,
                                "endpoint",
                                ["directory-candidate", "not-verified"]
                            );
                            this.stats.unknown++;
                        }
                        continue;
                    }

                    const analyzer = globalThis.AnonymousInspectorWebStructure?.ResourceAnalyzer;
                    const policy = analyzer
                        ? new analyzer().getInspectionPolicy(url.href)
                        : { kind: "unknown", inspect: false };

                    if (!["text", "page"].includes(policy.kind)) {
                        const isBinary = policy.kind === "binary";
                        const recordType = isBinary ? "binary" : "file";
                        await this.discoverPath(
                            url,
                            recordType,
                            [
                                "not-fetched",
                                isBinary
                                    ? "binary-not-fetched"
                                    : extension
                                        ? "unsupported-type"
                                        : "ambiguous-type-not-fetched"
                            ]
                        );
                        this.stats.unknown++;
                        continue;
                    }

                    await this.scanTextFile(url);
                }

                if (mode === "tree") {
                    for (const child of childDirectories) {
                        if (!visited.has(child)) queue.push(child);
                    }
                }
            }

            this.available = true;
            return {
                ...this.stats,
                directoriesQueued: queue.length,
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
