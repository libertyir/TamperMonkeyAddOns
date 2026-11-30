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

        async parseDirectory(directoryUrl, seedResult = null) {
            if (this.cancelled) return null;

            const normalized = this.normalizeDirectory(directoryUrl);
            if (seedResult && Array.isArray(seedResult.records)) {
                try {
                    if (
                        this.normalizeDirectory(seedResult.directoryUrl) === normalized
                    ) {
                        return seedResult;
                    }
                } catch { }
            }

            try {
                // Do not force a new scan. ModuleManager's provider cache
                // returns the previously parsed DS_Store for this directory.
                // The scanner target is always <directory>/.DS_Store;
                // the directory URL itself is never requested.
                return await Framework.Scanners.start("DS_Store_Scanner", {
                    force: false,
                    directoryUrl: normalized,
                    fileUrl: new URL(".DS_Store", normalized).href
                });
            } catch {
                this.stats.directoriesWithoutStore++;
                return null;
            }
        }

        getWebStructureChildren(directoryUrl) {
            const result = {
                directories: new Map(),
                files: new Map()
            };
            const store = globalThis.AnonymousInspectorWebStructure
                ?.stores?.get(location.origin);

            if (!(store instanceof Map)) return result;

            const parent = this.normalizeDirectory(directoryUrl);
            const parentPath = new URL(parent).pathname;

            for (const record of store.values()) {
                if (!record?.url) continue;

                let url;
                try {
                    url = new URL(record.url, location.origin);
                } catch {
                    continue;
                }

                if (url.origin !== location.origin) continue;
                url.search = "";
                url.hash = "";

                const isDirectory = record.type === "directory";
                let childPath = url.pathname;
                if (isDirectory && !childPath.endsWith("/")) {
                    childPath += "/";
                }

                if (!childPath.startsWith(parentPath)) continue;

                let relative = childPath.slice(parentPath.length);
                if (!relative || relative.includes("/")) continue;
                if (relative.endsWith("/")) relative = relative.slice(0, -1);
                if (!relative) continue;

                let name = relative;
                try { name = decodeURIComponent(relative); } catch { }

                const entry = {
                    name,
                    url: new URL(encodeURIComponent(name), parent),
                    record
                };

                const key = entry.url.pathname;
                if (isDirectory) {
                    result.directories.set(key, entry);
                } else if (!["endpoint", "web-address", "route"].includes(record.type)) {
                    result.files.set(key, entry);
                }
            }

            return result;
        }

        async registerDsStoreFile(directoryUrl, parsed) {
            if (!parsed || !Array.isArray(parsed.records)) return;

            const fileUrl = new URL(".DS_Store", directoryUrl);
            const analyzer = globalThis.AnonymousInspectorWebStructure?.ResourceAnalyzer;
            if (!analyzer) return;

            const record = new analyzer().analyze(
                fileUrl.href,
                "DS_Store_Scanner",
                { status: "verified", contentType: "application/x-apple-ds-store" }
            );
            if (!record) return;

            record.type = "binary";
            record.status = "verified";
            record.httpStatus = 200;
            record.contentType = "application/x-apple-ds-store";
            record.sources = [...new Set([...(record.sources || []), "DS_Store_Scanner"])];
            record.tags = [...new Set([
                ...(record.tags || []),
                "ds-store-file",
                "ds-store-parsed"
            ])];
            record.metadata = {
                ...(record.metadata || {}),
                parsed: true,
                directoryUrl: this.normalizeDirectory(directoryUrl),
                scannedAt: parsed.scannedAt || new Date().toISOString()
            };

            await this.saveTreeRecord(record);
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
                filesInspected: 0,
                cachedStoresUsed: 0
            };

            const start = this.normalizeDirectory(
                mode === "tree"
                    ? location.origin + "/"
                    : (context.directoryUrl || location.href)
            );
            const visited = new Set();
            const entriesSeen = new Set();
            const postOrder = [];

            const discoverRecursively = async (directory, seedResult = null) => {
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

                const parsed = await this.parseDirectory(normalized, seedResult);
                const files = [];

                if (!parsed || !Array.isArray(parsed.records)) {
                    this.stats.directoriesWithoutStore++;
                    postOrder.push({ directory: normalized, files });
                    return;
                }

                this.stats.directoriesWithStore++;
                if (seedResult === parsed) this.stats.cachedStoresUsed++;

                // Record the .DS_Store file itself in WebStructure. Its parsed
                // result is also persisted by ModuleManager under this directory.
                await this.registerDsStoreFile(normalized, parsed);

                const webChildren = this.getWebStructureChildren(normalized);
                const directoryCandidates = new Map(webChildren.directories);
                const fileCandidates = new Map(webChildren.files);

                // DS_Store names are not reliable file/folder flags. Match
                // them against actual WebStructure directories; only known
                // special directory names are accepted as an additional hint.
                for (const item of parsed.records) {
                    const name = String(item.name || "").trim();
                    const url = this.makeEntryUrl(normalized, name);
                    if (!url) continue;

                    const key = url.pathname;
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

                    if (
                        webChildren.directories.has(key) ||
                        this.directoryNames.has(name.toLowerCase())
                    ) {
                        if (!directoryCandidates.has(key)) {
                            directoryCandidates.set(key, entry);
                        }
                        fileCandidates.delete(key);
                        continue;
                    }

                    // Unknown extensionless names are deliberately not
                    // guessed to be folders or files. Extension-bearing
                    // entries are treated as files and handled in phase 2.
                    if (this.getExtension(name) || webChildren.files.has(key)) {
                        if (!fileCandidates.has(key)) {
                            fileCandidates.set(key, entry);
                        }
                    }
                }

                // Search the .DS_Store inside every known direct child folder.
                // Never request the folder URL itself.
                for (const [key, candidate] of directoryCandidates) {
                    if (this.cancelled || visited.size >= this.maxDirectories) break;

                    const childDirectory = new URL(candidate.url.href);
                    if (!childDirectory.pathname.endsWith("/")) {
                        childDirectory.pathname += "/";
                    }

                    await this.discoverRecursively(childDirectory.href);
                }

                // Collect file paths once. Text/page resources are validated
                // once in phase 2; binary resources are only added to the tree.
                for (const [key, candidate] of fileCandidates) {
                    if (this.cancelled || entriesSeen.size >= this.maxEntries) break;

                    const url = candidate.url instanceof URL
                        ? candidate.url
                        : new URL(candidate.url, normalized);

                    const uniqueKey = url.pathname;
                    if (files.some(file => file.url.pathname === uniqueKey)) {
                        this.stats.duplicates++;
                        continue;
                    }

                    const analyzer = globalThis.AnonymousInspectorWebStructure?.ResourceAnalyzer;
                    const policy = analyzer
                        ? new analyzer().getInspectionPolicy(url.href)
                        : { kind: "unknown" };
                    const binary = policy.kind === "binary";
                    const inferred = analyzer
                        ? new analyzer().analyze(url.href, "ds-store-crawler")
                        : null;
                    const existing = webChildren.files.get(uniqueKey)?.record || null;
                    const fileType = binary
                        ? "binary"
                        : (inferred?.type && inferred.type !== "endpoint"
                            ? inferred.type
                            : existing?.type || "file");

                    const file = {
                        name: candidate.name || decodeURIComponent(url.pathname.split("/").pop() || ""),
                        url,
                        property: candidate.property || "",
                        existing
                    };
                    files.push(file);

                    await this.discoverPath(
                        url,
                        fileType,
                        [
                            "not-fetched",
                            binary ? "binary-not-fetched" : "awaiting-file-inspection",
                            candidate.property
                                ? "ds-store-property:" + candidate.property
                                : "ds-store-property-unknown"
                        ]
                    );
                }

                postOrder.push({
                    directory: normalized,
                    files
                });
            };

            // A DS_Store viewer supplies its already parsed current result.
            // This prevents the currently open .DS_Store from being fetched again.
            await discoverRecursively(
                start,
                mode === "current" ? context.seedResult : null
            );

            // Phase 2: process files from leaf directories back to the root.
            for (const entry of postOrder) {
                if (this.cancelled) break;

                for (const file of entry.files) {
                    if (this.cancelled) break;

                    const analyzer = globalThis.AnonymousInspectorWebStructure?.ResourceAnalyzer;
                    const policy = analyzer
                        ? new analyzer().getInspectionPolicy(file.url.href)
                        : { kind: "unknown", inspect: false };

                    if (policy.kind === "binary") {
                        this.stats.unknown++;
                        continue;
                    }

                    if (!["text", "page"].includes(policy.kind)) {
                        this.stats.unknown++;
                        continue;
                    }

                    // A previously validated 200 resource does not need a
                    // second validation during this crawler run.
                    if (
                        file.existing?.httpStatus === 200 &&
                        ["verified", "confirmed"].includes(file.existing.status)
                    ) {
                        this.stats.duplicates++;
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
