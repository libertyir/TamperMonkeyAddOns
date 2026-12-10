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
            this.maxEntries = 2000;
            this.maxTextSize = 64 * 1024;
            this.directoryNames = new Set([
                ".git", ".svn", ".hg", ".well-known", ".github",
                ".vscode", ".idea", "node_modules", "vendor", "storage",
                "cache", "logs", "backup", "backups", "uploads",
                "images", "assets", "static", "public", "src", "dist"
            ]);
            this.stats = null;
            this.treeUpdatesSinceSave = 0;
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
            this.treeUpdatesSinceSave++;
            if (this.treeUpdatesSinceSave >= 100) {
                await this.flushTreeStore();
            }
            return merged;
        }

        async flushTreeStore() {
            const records = globalThis.AnonymousInspectorWebStructure
                ?.stores?.get(location.origin);
            if (!(records instanceof Map)) return;
            await Framework.Storage.saveMetadata(
                "web-structure-tree:" + location.origin,
                {
                    version: 1,
                    origin: location.origin,
                    updatedAt: new Date().toISOString(),
                    records: [...records.values()]
                }
            );
            this.treeUpdatesSinceSave = 0;
        }

        async discoverPath(url, type, tags = [], source = "ds-store-crawler") {
            const service = Framework.SiteIntelligence;
            const rawUrl = url.href || String(url);
            const metadata = {
                resourceType: type,
                contentInspected: false,
                crawlerMode: this.stats.mode
            };
            await service.registerMany([{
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
            const result = await Framework.ResourceScanner.scan(url.href, {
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
                const result = await Framework.Scanners.start("DS_Store_Scanner", {
                    force: false,
                    directoryUrl: normalized,
                    fileUrl: new URL(".DS_Store", normalized).href
                }, "DS_StoreModule");

                return result &&
                    result.available !== false &&
                    Array.isArray(result.records)
                    ? result
                    : null;
            } catch (error) {
                console.debug("[DS_Store_Crawler] Directory has no usable DS_Store:", {
                    directory: normalized,
                    reason: error?.message || String(error)
                });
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

                let childPath = url.pathname;
                const isDirectory = record.type === "directory" ||
                    childPath.endsWith("/");
                if (isDirectory && !childPath.endsWith("/")) {
                    childPath += "/";
                }

                if (!childPath.startsWith(parentPath)) continue;

                const relative = childPath.slice(parentPath.length);
                const segments = relative.split("/").filter(Boolean);
                if (!segments.length) continue;

                // Older WebStructure trees may contain only leaf resources,
                // without explicit parent-directory records. Reconstruct the
                // next path segment so every previously known folder is
                // visited and its own .DS_Store is analyzed.
                const firstSegment = segments[0];
                const name = (() => {
                    try { return decodeURIComponent(firstSegment); }
                    catch { return firstSegment; }
                })();

                if (segments.length > 1 || isDirectory) {
                    const folderUrl = new URL(
                        encodeURIComponent(name) + "/",
                        parent
                    );
                    result.directories.set(folderUrl.pathname, {
                        name,
                        url: folderUrl,
                        record: {
                            type: "directory",
                            status: record.status || "observed",
                            httpStatus: record.httpStatus ?? null,
                            metadata: {
                                inferredFromWebStructure: segments.length > 1
                            }
                        }
                    });
                    continue;
                }

                if (["endpoint", "web-address", "route"].includes(record.type)) {
                    continue;
                }

                const entryUrl = new URL(encodeURIComponent(name), parent);
                result.files.set(entryUrl.pathname, {
                    name,
                    url: entryUrl,
                    record: {
                        type: record.type || null,
                        status: record.status || null,
                        httpStatus: record.httpStatus ?? null
                    }
                });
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

        isWithinRoot(candidateUrl, rootUrl) {
            const candidate = new URL(candidateUrl);
            const root = new URL(rootUrl);

            if (candidate.origin !== root.origin) return false;
            const rootPath = root.pathname.endsWith("/")
                ? root.pathname
                : root.pathname + "/";
            return candidate.pathname === rootPath.slice(0, -1) ||
                candidate.pathname.startsWith(rootPath);
        }

        async scan(context = {}) {
            this.cancelled = false;
            const mode = context.mode === "inspect" ? "inspect" : "discover";
            const root = this.normalizeDirectory(
                context.rootDirectoryUrl ||
                context.directoryUrl ||
                (context.seedResult?.directoryUrl) ||
                new URL(".", context.seedResult?.fileUrl || location.href).href
            );

            this.rootDirectoryUrl = root;
            this.stats = {
                mode,
                rootDirectory: root,
                directoriesVisited: 0,
                directoriesWithStore: 0,
                directoriesWithoutStore: 0,
                entriesFound: 0,
                directoriesAdded: 0,
                filesAdded: 0,
                pathsAdded: 0,
                textFiles: 0,
                invalid: 0,
                unknown: 0,
                duplicates: 0,
                filesQueued: 0,
                filesInspected: 0,
                cachedStoresUsed: 0
            };

            const visitedDirectories = new Set();
            const discoveredPaths = new Set();
            const filesToInspect = new Map();

            const addPath = async (url, type, tags = []) => {
                const normalized = new URL(url.href || String(url), root);
                if (!this.isWithinRoot(normalized.href, root)) return false;

                const key = normalized.pathname;
                if (discoveredPaths.has(key)) {
                    this.stats.duplicates++;
                    return false;
                }
                discoveredPaths.add(key);

                await this.discoverPath(normalized, type, tags);
                if (type === "directory") this.stats.directoriesAdded++;
                else this.stats.filesAdded++;
                return true;
            };

            // Iterative depth-first traversal. A single stack replaces recursive
            // async calls, so parent directory frames and their temporary maps
            // are not retained while descendants are being processed.
            const directoryStack = [{
                url: root,
                seedResult: context.seedResult || null
            }];

            while (directoryStack.length && !this.cancelled) {
                const current = directoryStack.pop();
                const directory = this.normalizeDirectory(current.url);

                if (!this.isWithinRoot(directory, root)) continue;
                if (visitedDirectories.has(directory)) {
                    this.stats.duplicates++;
                    continue;
                }

                visitedDirectories.add(directory);
                this.stats.directoriesVisited++;

                const childDirectoryUrls = [];

                {
                    let parsed = await this.parseDirectory(
                        directory,
                        current.seedResult || null
                    );

                    // Existing WebStructure records are an independent source
                    // of folder candidates. A directory without a DS_Store
                    // must still be traversed so older discovered subfolders
                    // are migrated into the current DS_Store analysis flow.
                    const hasParsedStore = Boolean(
                        parsed &&
                        parsed.available !== false &&
                        Array.isArray(parsed.records)
                    );

                    if (hasParsedStore) {
                        this.stats.directoriesWithStore++;
                        if (parsed === current.seedResult) {
                            this.stats.cachedStoresUsed++;
                        }
                        await this.registerDsStoreFile(directory, parsed);
                    } else {
                        this.stats.directoriesWithoutStore++;
                        parsed = null;
                    }

                    const webChildren = this.getWebStructureChildren(directory);
                    const childDirectories = new Map(webChildren.directories);
                    const childFiles = new Map(webChildren.files);

                    // Merge DS_Store entries with paths already classified by
                    // WebStructure. Unknown names with extensions remain files.
                    for (const item of parsed?.records || []) {
                        const name = String(item.name || "").trim();
                        const url = this.makeEntryUrl(directory, name);
                        if (!url) continue;

                        this.stats.entriesFound++;
                        const key = url.pathname;
                        const entry = {
                            name,
                            url,
                            property: String(item.property || "")
                        };

                        if (
                            webChildren.directories.has(key) ||
                            this.directoryNames.has(name.toLowerCase()) ||
                            !this.getExtension(name)
                        ) {
                            const folderUrl = new URL(url.href);
                            if (!folderUrl.pathname.endsWith("/")) {
                                folderUrl.pathname += "/";
                            }
                            childDirectories.set(folderUrl.pathname, {
                                ...entry,
                                url: folderUrl
                            });
                            childFiles.delete(key);
                        } else if (!childFiles.has(key)) {
                            childFiles.set(key, entry);
                        }
                    }

                    // Queue files now; content validation remains a distinct
                    // second phase after discovery of all reachable folders.
                    for (const [key, child] of childFiles) {
                        if (this.cancelled ||
                            discoveredPaths.size >= this.maxEntries) break;

                        const fileUrl = child.url instanceof URL
                            ? new URL(child.url.href)
                            : new URL(child.url, directory);
                        if (!this.isWithinRoot(fileUrl.href, root)) continue;

                        const added = await addPath(
                            fileUrl,
                            this.getExtension(child.name || fileUrl.pathname)
                                ? "file"
                                : (child.record?.type === "binary" ? "binary" : "file"),
                            [
                                "ds-store-entry",
                                this.getExtension(child.name || fileUrl.pathname)
                                    ? "awaiting-file-inspection"
                                    : "web-structure-file"
                            ]
                        );

                        if (added) {
                            const existing = child.record || null;
                            filesToInspect.set(fileUrl.pathname, {
                                name: child.name || fileUrl.pathname.split("/").pop(),
                                url: fileUrl,
                                existingStatus: existing?.status || null,
                                existingHttpStatus: existing?.httpStatus ?? null
                            });
                        }
                    }

                    // Keep only URL strings in the traversal stack, not parser
                    // records, WebStructure records, or child-entry objects.
                    for (const child of childDirectories.values()) {
                        if (this.cancelled) break;
                        const childUrl = new URL(child.url.href);
                        if (!childUrl.pathname.endsWith("/")) {
                            childUrl.pathname += "/";
                        }
                        if (!this.isWithinRoot(childUrl.href, root)) continue;

                        await addPath(
                            childUrl,
                            "directory",
                            ["directory", "ds-store-directory-candidate"]
                        );
                        childDirectoryUrls.push(childUrl.href);
                    }

                    parsed = null;
                    current.seedResult = null;
                }

                // Reverse push preserves the previous depth-first sibling order.
                for (let i = childDirectoryUrls.length - 1; i >= 0; i--) {
                    directoryStack.push({
                        url: childDirectoryUrls[i],
                        seedResult: null
                    });
                }
            }

            // Validation is deliberately a separate second phase. It starts
            // only after every reachable child .DS_Store has been processed.
            if (mode === "inspect") {
                for (const file of filesToInspect.values()) {
                    if (this.cancelled) break;
                    if (!this.isWithinRoot(file.url.href, root)) continue;

                    const analyzer = globalThis.AnonymousInspectorWebStructure
                        ?.ResourceAnalyzer;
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

                    if (
                        file.existingHttpStatus === 200 &&
                        ["verified", "confirmed"].includes(file.existingStatus)
                    ) {
                        this.stats.duplicates++;
                        continue;
                    }

                    this.stats.filesQueued++;
                    await this.scanTextFile(file.url);
                    this.stats.filesInspected++;
                }
            }

            await this.flushTreeStore();
            this.available = true;
            return {
                ...this.stats,
                discoveryOrder: "depth-first",
                inspectionOrder: mode === "inspect" ? "after-discovery" : "disabled",
                limitReached: discoveredPaths.size >= this.maxEntries,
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
