(function (Framework) {
    "use strict";

    class WebStructureInspector extends Framework.BaseModule {
        static id = "WebStructureInspector";
        static providerId = "WebStructureInspector_Provider";
        static autoInitialize = true;
        static initializeOnStartup = true;
        static title = "Web Structure Inspector";
        static description = "Persistent website resource and directory explorer";
        static icon = "📁";

        // Reinitialize on every page load.
        // The resource tree itself is stored permanently.
        static scanPolicy = {
            scope: "origin-root",
            defaultTTL: "always"
        };

        // Manifest asset IDs are the only dependency identifiers.
        // Physical filenames and paths are owned exclusively by AssetManifest.
        static dependencies = [
            "Modules_WebStructureInspectorModule_WebStructureInspector.ResourceStore",
            "Modules_WebStructureInspectorModule_WebStructureInspector.ResourceAnalyzer",
            "Modules_WebStructureInspectorModule_WebStructureInspector.Collector",
            "Modules_WebStructureInspectorModule_WebStructureInspector.DirectoryScanner",
            "Modules_WebStructureInspectorModule_WebStructureInspector.SensitiveScanner",
            "Modules_WebStructureInspectorModule_WebStructureInspector.Grabber",
            "Modules_WebStructureInspectorModule_WebStructureInspector.TreeBuilder",
            "Modules_WebStructureInspectorModule_WebStructureInspector.UIManager"
        ];

        constructor() {
            super();

            this.available = false;
            this.error = null;

            this.namespace = null;
            this.store = null;
            this.analyzer = null;
            this.collector = null;
            this.directoryScanner = null;
            this.sensitiveScanner = null;
            this.grabber = null;
            this.treeBuilder = null;
            this.uiManager = null;

            this.settings = {
                sensitiveScope: "both",
                sensitivePathScope: "both",
                grabberScope: "same-origin",
                sensitiveDetection: "both"
            };

            this.currentDirectory = new URL(
                location.pathname.endsWith("/")
                    ? location.href
                    : new URL(".", location.href).href
            ).href;

            this.operation = null;
            this.lastError = null;
            this.siteIntelligenceUnsubscribe = null;
            this.apiEndpointHandler = event => this.handleApiEndpoint(event?.detail);
            this.apiAnalyzerReadyHandler = event => {
                const endpoints = event?.detail?.endpoints;
                if (Array.isArray(endpoints)) {
                    for (const path of endpoints) this.handleApiEndpoint({ origin: location.origin, path });
                }
            };
        }

        async loadDependency(assetId) {
            const source = Framework.getAssetTextById(assetId);

            if (typeof source !== "string" || !source.trim()) {
                throw new Error("Unable to load dependency asset: " + assetId);
            }

            new Function(
                "Framework",
                source + "\n//# sourceURL=asset://" + assetId
            )(Framework);
        }

        async loadDependencies() {
            let ns = globalThis.AnonymousInspectorWebStructure;
            const required = [
                "ResourceStore",
                "ResourceAnalyzer",
                "Collector",
                "DirectoryScanner",
                "SensitiveScanner",
                "Grabber",
                "TreeBuilder",
                "UIManager"
            ];

            const dependenciesReady = ns &&
                required.every(name => typeof ns[name] === "function");

            if (!dependenciesReady) {
                for (const assetId of WebStructureInspector.dependencies) {
                    await this.loadDependency(assetId);
                }
                ns = globalThis.AnonymousInspectorWebStructure;
            }

            if (!ns) {
                throw new Error("Web Structure namespace is unavailable.");
            }

            this.namespace = ns;

            for (const name of required) {
                if (typeof ns[name] !== "function") {
                    throw new Error("Missing component: " + name);
                }
            }

            this.store = new ns.ResourceStore(Framework, location.origin);
            this.analyzer = new ns.ResourceAnalyzer();
            this.collector = new ns.Collector(this);
            this.directoryScanner = new ns.DirectoryScanner(this);
            this.sensitiveScanner = new ns.SensitiveScanner(this);
            this.grabber = new ns.Grabber(this);
            this.treeBuilder = new ns.TreeBuilder();
            this.uiManager = new ns.UIManager(this);
        }

        async loadSettings() {
            const key = "web-structure-settings:" + location.origin;

            try {
                const saved = await Framework.Storage.getMetadata(key);

                if (saved && typeof saved === "object") {
                    this.settings = {
                        ...this.settings,
                        ...saved
                    };
                }
            } catch (error) {
                console.warn(
                    "[WebStructureInspector] Settings load failed:",
                    error
                );
            }

            this.settings.sensitiveScope =
                ["current", "root", "both"].includes(
                    this.settings.sensitiveScope
                )
                    ? this.settings.sensitiveScope
                    : "both";

            this.settings.sensitivePathScope =
                ["root", "current", "both"].includes(this.settings.sensitivePathScope)
                    ? this.settings.sensitivePathScope
                    : "both";

            this.settings.grabberScope =
                ["same-origin", "subdomain"].includes(
                    this.settings.grabberScope
                )
                    ? this.settings.grabberScope
                    : "same-origin";

            this.settings.sensitiveDetection =
                ["extension-name", "content", "both"].includes(
                    this.settings.sensitiveDetection
                )
                    ? this.settings.sensitiveDetection
                    : "both";
        }

        async init(context = {}) {
            this.available = false;
            this.error = null;

            try {
                await this.loadDependencies();

                const siteIntelligence = Framework.SiteIntelligence;
                if (!siteIntelligence || typeof siteIntelligence.getAllResourceReferences !== "function") {
                    throw new Error("Site Intelligence service is unavailable.");
                }

                // Viewer mode consumes the live in-memory Site Intelligence index.
                // It must not read the selected persistence adapter or start collection.
                if (context.result?.source === "site-intelligence-memory") {
                    if (siteIntelligence.on) {
                        this.siteIntelligenceUnsubscribe = siteIntelligence.on(
                            "resource:scanned",
                            event => {
                                this.handleCentralResourceScanned(event).catch(error =>
                                    console.warn(
                                        "[WebStructureInspector] Resource sync failed:",
                                        error
                                    )
                                );
                            }
                        );
                    }

                    window.addEventListener("aih:api-endpoint", this.apiEndpointHandler);
                    window.addEventListener("aih:api-analyzer-ready", this.apiAnalyzerReadyHandler);
                    this.available = true;
                    window.dispatchEvent(new Event("aih:webstructure-ready"));
                    return;
                }

                await this.loadSettings();
                if (this.siteIntelligenceUnsubscribe) {
                    this.siteIntelligenceUnsubscribe();
                    this.siteIntelligenceUnsubscribe = null;
                }
                if (siteIntelligence?.on) {
                    this.siteIntelligenceUnsubscribe = siteIntelligence.on(
                        "resource:scanned",
                        event => {
                            this.handleCentralResourceScanned(event).catch(error =>
                                console.warn(
                                    "[WebStructureInspector] Resource sync failed:",
                                    error
                                )
                            );
                        }
                    );
                }

                if (!siteIntelligence || typeof siteIntelligence.getAllResources !== "function") {
                    throw new Error("Site Intelligence service is unavailable.");
                }

                // Core is the single source of truth; do not mirror its records into a module store.

                // Passive collection only. No directory requests are made here.
                await this.collector.collectCurrentPage();
                this.collector.start();

                window.addEventListener("aih:api-endpoint", this.apiEndpointHandler);
                window.addEventListener("aih:api-analyzer-ready", this.apiAnalyzerReadyHandler);
                window.dispatchEvent(new Event("aih:webstructure-ready"));

                this.available = true;

            } catch (error) {
                this.available = false;
                this.error = error.message || String(error);

                if (this.collector) {
                    this.collector.stop();
                }

                console.error(
                    "[WebStructureInspector] Initialization failed:",
                    error
                );

                throw error;
            }
        }

        isDefinitiveResourceFailure(record = {}) {
            const rejectedStatuses = new Set([
                "not-found", "soft-not-found", "access-denied",
                "soft-access-denied", "forbidden", "soft-403",
                "redirect", "soft-redirect", "authentication-required",
                "invalid-content", "http-error"
            ]);
            const httpStatus = Number(record.httpStatus);
            return rejectedStatuses.has(record.status) ||
                rejectedStatuses.has(record.semanticStatus) ||
                (Number.isInteger(httpStatus) && httpStatus > 0 && httpStatus !== 200);
        }

        getSiteRoot(hostname) {
            const host = String(hostname || "").toLowerCase();
            if (!host || host.includes(":") || /^\\d{1,3}(?:\\.\\d{1,3}){3}$/.test(host)) return host;
            const labels = host.split(".").filter(Boolean);
            if (labels.length <= 2) return host;
            const multiLabelSuffixes = new Set([
                "co.uk", "org.uk", "gov.uk", "ac.uk", "com.au", "net.au",
                "org.au", "co.nz", "com.br", "com.cn", "com.sg", "com.tr",
                "co.in", "co.jp", "com.mx", "co.za", "com.tw", "com.hk",
                "com.my", "com.ar"
            ]);
            const suffix = labels.slice(-2).join(".");
            return labels.slice(-(multiLabelSuffixes.has(suffix) ? 3 : 2)).join(".");
        }

        async handleApiEndpoint(detail) {
            if (!this.store || !detail) return null;
            try {
                const raw = detail.url || detail.path;
                if (typeof raw !== "string" || !raw) return null;
                const url = new URL(raw, location.origin);
                const pageRoot = this.getSiteRoot(location.hostname);
                const host = url.hostname.toLowerCase();
                if (host !== pageRoot && !host.endsWith("." + pageRoot)) return null;
                if (!["http:", "https:", "ws:", "wss:"].includes(url.protocol)) return null;
                if (url.protocol === "ws:") url.protocol = "http:";
                if (url.protocol === "wss:") url.protocol = "https:";
                url.search = "";
                url.hash = "";
                const path = url.pathname || "/";
                const record = await this.store.upsert({
                    url: url.href,
                    path,
                    name: path.split("/").filter(Boolean).pop() || "/",
                    type: "api-endpoint",
                    status: "observed",
                    sources: ["api-analyzer"],
                    tags: ["api-endpoint", "api-host:" + host]
                });
                this.uiManager?.refresh();
                return record;
            } catch {
                return null;
            }
        }

        async handleCentralResourceScanned(event) {
            if (!this.store || !this.analyzer) return;

            const data = event?.data || {};
            const result = data.result || {};
            const central = result.record || data.record || null;
            const rawUrl = result.url || data.url || central?.url;

            if (!rawUrl) return;

            // Sensitive Search performs its own candidate validation and
            // writes only accepted findings to ResourceStore. Do not let the
            // generic Site Intelligence listener reclassify its probes as
            // ordinary tree discoveries (especially HTTP-200 unknown pages).
            if (
                Array.isArray(central?.sources) &&
                central.sources.includes("WebStructureInspector.SensitiveScanner")
            ) {
                return;
            }

            const semanticStatus =
                result.semanticStatus ||
                central?.semanticStatus ||
                "unknown";

            const status = result.status ?? central?.httpStatus ?? 0;
            const rejected = new Set([
                "not-found",
                "soft-404",
                "forbidden",
                "soft-403",
                "redirect",
                "soft-redirect",
                "authentication-required",
                "invalid-content",
                "http-error"
            ]);

            // A 403 on a directory means directory browsing is forbidden,
            // not that the directory is absent. Preserve it as a known folder.
            const existing = this.store.get(rawUrl);
            // Do not infer a directory from a trailing slash: extensionless
            // application routes (for example /about/) are often real pages.
            // A 403 is preserved as a directory only when there is explicit
            // directory evidence from metadata or an existing tree record.
            const isDirectory =
                central?.metadata?.resourceType === "directory" ||
                existing?.type === "directory";

            if (
                status === 403 &&
                central?.httpStatus === 403 &&
                isDirectory
            ) {
                const directoryRecord = this.analyzer.analyze(
                    rawUrl,
                    "site-intelligence",
                    { status: "observed" }
                );
                if (directoryRecord) {
                    directoryRecord.type = "directory";
                    directoryRecord.status = "browsing-disabled";
                    directoryRecord.httpStatus = 403;
                    directoryRecord.directoryListing = false;
                    directoryRecord.tags = [...new Set([
                        ...(directoryRecord.tags || []),
                        "directory",
                        "directory-browsing-disabled",
                        "http-403"
                    ])];
                    await this.store.upsertMany([directoryRecord]);
                }
                this.uiManager?.refresh();
                return;
            }

            // Remove only confirmed failures. HTTP 200 with an unknown
            // body classification is not proof that a discovered URL is bad.
            if (this.isDefinitiveResourceFailure({
                httpStatus: central?.httpStatus ?? status,
                status: central?.status,
                semanticStatus
            })) {
                await this.store.remove(rawUrl);
                this.uiManager?.refresh();
                return;
            }

            if (
                status === 200 &&
                central?.httpStatus === 200 &&
                (central?.status !== "accessible" || semanticStatus === "unknown")
            ) {
                let url;
                try { url = new URL(rawUrl); } catch { return; }
                if (url.origin !== location.origin) return;

                const previous = this.store.get(rawUrl);
                const inferred = previous || this.analyzer.analyze(
                    url.href,
                    "site-intelligence",
                    {
                        contentType: central.contentType || null,
                        size: central.contentLength || null
                    }
                );
                if (inferred) {
                    await this.store.upsertMany([{
                        ...inferred,
                        url: url.href,
                        status: "observed",
                        httpStatus: 200,
                        tags: [...new Set([
                            ...(inferred.tags || []),
                            "http-200-unverified"
                        ])]
                    }]);
                }
                this.uiManager?.refresh();
                return;
            }

            if (
                status !== 200 ||
                central?.httpStatus !== 200 ||
                central?.status !== "accessible" ||
                rejected.has(semanticStatus)
            ) {
                this.uiManager?.refresh();
                return;
            }

            let url;
            try {
                url = new URL(rawUrl);
            } catch {
                return;
            }
            if (url.origin !== location.origin) return;

            const inferred = this.analyzer.analyze(
                url.href,
                "site-intelligence",
                {
                    contentType: central.contentType || null,
                    size: central.contentLength || null
                }
            );
            if (!inferred) return;

            await this.store.upsertMany([{
                ...inferred,
                status: "verified",
                httpStatus: 200,
                contentType: central.contentType || null,
                size: central.contentLength || null,
                sources: central.sources || ["site-intelligence"],
                tags: [...new Set([
                    ...(inferred.tags || []),
                    ...(central.tags || [])
                ])]
            }]);

            this.uiManager?.refresh();
        }

        getMetadata() {
            let icon = WebStructureInspector.icon;

            if (this.store) {
                const sensitive = this.store.getSensitive();

                const hasConfirmed = sensitive.some(record =>
                    (record.tags || []).includes("sensitive-confirmed")
                );

                if (hasConfirmed) {
                    icon = "🚨";
                } else if (sensitive.length > 0) {
                    icon = "⚠️";
                }
            }

            return {
                id: WebStructureInspector.id,
                title: WebStructureInspector.title,
                description: WebStructureInspector.description,
                icon
            };
        }

        getRecords() {
            return this.store
                ? this.store.getAll()
                : [];
        }

        getSensitiveRecords() {
            return this.store
                ? this.store.getSensitive()
                : [];
        }

        async executeOperation(name, callback) {
            if (this.operation) return false;

            this.operation = name;
            this.lastError = null;

            this.uiManager?.refresh();

            try {
                await callback();
                return true;

            } catch (error) {
                this.lastError = error.message || String(error);

                console.error(
                    "[WebStructureInspector] Operation failed:",
                    name,
                    error
                );

                return false;

            } finally {
                this.operation = null;
                this.uiManager?.refresh();
            }
        }

        async discoverDSStoreDirectories(rawDirectoryUrl) {
            const directory = new URL(
                rawDirectoryUrl || location.origin + "/",
                location.href
            );
            if (directory.origin !== location.origin) {
                throw new Error("DS_Store discovery is restricted to the current origin.");
            }
            directory.search = "";
            directory.hash = "";
            if (!directory.pathname.endsWith("/")) {
                directory.pathname += "/";
            }

            try {
                const result = await Framework.Scanners.start(
                    "DS_Store_Crawler",
                    {
                        force: true,
                        mode: "discover",
                        rootDirectoryUrl: directory.href,
                        directoryUrl: directory.href
                    },
                    "DS_StoreModule"
                );

                if (result) {
                    console.info(
                        "[WebStructureInspector] DS_Store folder analysis completed:",
                        {
                            rootDirectory: directory.href,
                            directoriesVisited: result.directoriesVisited,
                            directoriesWithStore: result.directoriesWithStore,
                            directoriesWithoutStore: result.directoriesWithoutStore,
                            entriesFound: result.entriesFound,
                            pathsAdded: result.pathsAdded,
                            cancelled: result.cancelled
                        }
                    );
                }
                return result;
            } catch (error) {
                // DS_Store is independently configurable. A disabled module
                // must not make normal WebStructure directory discovery fail.
                console.info(
                    "[WebStructureInspector] DS_Store discovery skipped:",
                    error?.message || String(error)
                );
                return null;
            }
        }

        async scanDirectory(rawUrl) {
            return this.executeOperation(
                "directory",
                async () => {
                    await this.directoryScanner.scan(rawUrl);
                    await this.discoverDSStoreDirectories(rawUrl);
                }
            );
        }

        async scanAllDirectories() {
            return this.executeOperation(
                "directory-all",
                async () => {
                    const directories = new Set([location.origin + "/"]);

                    // Scan every directory represented by the current tree.
                    // Parent paths are included because TreeBuilder may infer
                    // folders from discovered file and page paths.
                    for (const record of this.store.getAll()) {
                        if (!record || typeof record.path !== "string") continue;
                        if (!record.path.startsWith("/")) continue;

                        const segments = record.path.split("/").filter(Boolean);
                        if (!segments.length) continue;

                        const isDirectory = record.type === "directory";
                        const parentCount = isDirectory
                            ? segments.length
                            : segments.length - 1;

                        let path = "";
                        for (let i = 0; i < parentCount; i++) {
                            path += "/" + segments[i];
                            directories.add(
                                new URL(path + "/", location.origin).href
                            );
                        }

                        if (isDirectory) {
                            directories.add(
                                new URL("/" + segments.join("/") + "/", location.origin).href
                            );
                        }
                    }

                    const targets = [...directories].sort((a, b) =>
                        a.split("/").length - b.split("/").length ||
                        a.localeCompare(b)
                    );

                    let scanned = 0;
                    const failures = [];

                    for (const directory of targets) {
                        try {
                            await this.directoryScanner.scan(directory);
                            scanned++;
                        } catch (error) {
                            failures.push({
                                directory,
                                error: error?.message || String(error)
                            });
                            console.warn(
                                "[WebStructureInspector] Directory scan skipped:",
                                directory,
                                error
                            );
                        }
                    }

                    const dsStore = await this.discoverDSStoreDirectories(
                        location.origin + "/"
                    );

                    this.lastDirectoryScanSummary = {
                        total: targets.length,
                        scanned,
                        failed: failures.length,
                        failures,
                        dsStore: dsStore ? {
                            directoriesVisited: dsStore.directoriesVisited,
                            directoriesWithStore: dsStore.directoriesWithStore,
                            directoriesWithoutStore: dsStore.directoriesWithoutStore,
                            entriesFound: dsStore.entriesFound,
                            pathsAdded: dsStore.pathsAdded
                        } : null
                    };

                    if (!scanned && failures.length) {
                        throw new Error(
                            "Directory scan failed for all " +
                            failures.length + " discovered directories."
                        );
                    }
                }
            );
        }

        async scanSensitive(rawUrl) {
            return this.executeOperation(
                "sensitive",
                async () => {
                    await this.sensitiveScanner.scan(rawUrl);
                }
            );
        }

        async runGrabber(startUrl = location.href) {
            return this.executeOperation(
                "grabber",
                async () => {
                    await this.grabber.run(startUrl);
                }
            );
        }

        async saveSettings(settings) {
            this.settings = {
                ...this.settings,
                ...settings
            };

            await Framework.Storage.saveMetadata(
                "web-structure-settings:" + location.origin,
                this.settings
            );

            this.uiManager?.refresh();
        }

        render() {
            if (!this.uiManager) {
                const element = Framework.createElement("div", {});
                element.textContent =
                    this.error || "Web Structure Inspector is not initialized.";

                return element;
            }

            return this.uiManager.render();
        }

        getResult() {
            const records = this.getRecords();

            return {
                origin: location.origin,
                capturedAt: new Date().toISOString(),
                totalResources: records.length,
                resources: records
            };
        }

        async reloadFromStorage() {
            if (!this.store) {
                throw new Error("Web Structure storage is not initialized.");
            }

            // Each browser tab has its own in-memory Map. Reloading the
            // ResourceStore reads the latest shared Tampermonkey metadata.
            await this.store.load();

            this.lastError = null;
            this.uiManager?.refresh();

            return {
                totalResources: this.store.getAll().length,
                refreshedAt: new Date().toISOString()
            };
        }

        async resetForRefresh() {
            if (this.directoryScanner) this.directoryScanner.stop?.();
            if (this.grabber) this.grabber.stop?.();

            // Flush pre-refresh observations before clearing, then collect
            // the live document again without disabling its observers.
            if (this.collector?.flushPending) {
                await this.collector.flushPending();
            }

            if (this.store) {
                await this.store.clear();
            }

            if (this.collector?.collectCurrentPage) {
                await this.collector.collectCurrentPage();
            }

            this.operation = null;
            this.lastError = null;
            this.available = true;
            this.uiManager?.refresh();
        }

        destroy() {
            if (this.collector) {
                this.collector.stop();
            }

            if (this.siteIntelligenceUnsubscribe) {
                this.siteIntelligenceUnsubscribe();
                this.siteIntelligenceUnsubscribe = null;
            }
            window.removeEventListener("aih:api-endpoint", this.apiEndpointHandler);
            window.removeEventListener("aih:api-analyzer-ready", this.apiAnalyzerReadyHandler);

            this.available = false;
        }
    }

    Framework.register(
        WebStructureInspector.id,
        WebStructureInspector
    );

})(Framework);