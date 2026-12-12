(function (root) {
    "use strict";

    class ModuleRunner {
        constructor(kernel) {
            if (!kernel) {
                throw new Error("ModuleRunner requires a Kernel instance.");
            }

            this.kernel = kernel;
            this.scannerQueue = [];
            this.nextScannerIndex = 0;
            this.completedScanners = 0;
            this.failedScanners = 0;
            this.activeScannerId = null;
            this.scanPromise = null;
            this.refreshPromise = null;
            this.scanPaused = false;
            this.scanStatus = "idle";
            this.menuEntries = [];
            this.activeDescriptorIds = [];
            this.onDynamicMenuChange = () => {
                this.refreshMenuEntries()
                    .then(() => this.kernel.uiManager?.refreshMenu())
                    .catch(error => console.warn("[Anonymous Inspector] Dynamic menu refresh failed:", error));
            };
            if (typeof window !== "undefined") {
                window.addEventListener("aih:menu-refresh", this.onDynamicMenuChange);
            }
        }

        async run(moduleIds = [], options = {}) {
            const kernel = this.kernel;
            const manager = kernel.moduleManager;
            root.AnonymousInspectorDiagnostics?.log("info", "ModuleRunner", "run-started", { requestedModules: moduleIds.length, loadOnly: options.loadOnly === true });

            if (!manager || !kernel.uiManager) {
                throw new Error(
                    "ModuleRunner requires ModuleManager and UIManager."
                );
            }

            const configuredIds = [...new Set(
                moduleIds.filter(id => typeof id === "string")
            )];

            const disabled = new Set(
                await kernel.kernelConfig.getDisabledModules()
            );

            // Exclude disabled modules before inspecting, loading, restoring,
            // or resolving any of their Viewer/Provider components.
            const ids = configuredIds.filter(id => !disabled.has(id));
            const debugModeEnabled = ids.some(id => /debugmodeinspector/i.test(id));
            root.AnonymousInspectorDiagnostics?.setLevel(debugModeEnabled ? "debug" : "info");
            root.AnonymousInspectorDiagnostics?.log("info", "ModuleRunner", "module-selection-complete", { configured: configuredIds.length, enabled: ids.length, disabled: configuredIds.length - ids.length, debugModeEnabled });
            manager.setAllowedModuleIds?.(ids);

            this.activeDescriptorIds = [];
            this.scannerQueue = [];
            this.nextScannerIndex = 0;
            this.menuEntries = [];

            // Enabled modules are loaded in both startup and Play flows so their
            // descriptors/providers can restore prior results. loadOnly never
            // initializes scanners or starts a new scan.
            const disabledActiveIds = manager.getActiveIds().filter(
                id => disabled.has(id)
            );

            for (const id of disabledActiveIds) {
                await manager.destroy(id);
            }

            kernel.uiManager.showProgress("Loading modules...");

            const loadResults = await Promise.allSettled(
                ids.map(id => manager.load(id))
            );

            const loadedIds = [];
            const failedLoads = [];

            for (let index = 0; index < loadResults.length; index++) {
                const result = loadResults[index];

                if (result.status === "fulfilled") {
                    loadedIds.push(ids[index]);
                } else {
                    failedLoads.push({
                        id: ids[index],
                        error: result.reason
                    });

                    root.AnonymousInspectorDiagnostics?.log("error", "ModuleRunner", "module-load-failed", { moduleId: ids[index], message: result.reason?.message || String(result.reason) });
                    console.error(
                        "[Anonymous Inspector] Module load failed:",
                        ids[index],
                        result.reason
                    );
                }
            }

            root.AnonymousInspectorDiagnostics?.log(failedLoads.length ? "warn" : "info", "ModuleRunner", "module-load-summary", { requested: ids.length, loaded: loadedIds.length, failed: failedLoads.length });
            const descriptorIds = loadedIds.filter(
                id => manager.isDescriptor(id)
            );
            const descriptorIdSet = new Set(descriptorIds);

            // Descriptor metadata becomes available only after enabled module
            // sources are intentionally loaded (Play or explicit execution).
            this.activeDescriptorIds = [...descriptorIds];

            const legacyIds = loadedIds.filter(
                id => !descriptorIdSet.has(id)
            );

            const alwaysInitializeIds = legacyIds.filter(id =>
                manager.get(id)?.alwaysInitialize === true
            );

            if (alwaysInitializeIds.length) {
                await manager.initializeMany(
                    alwaysInitializeIds,
                    {
                        concurrency: kernel.config.maxConcurrentModules
                    }
                );
            }

            const regularLegacyIds = legacyIds.filter(id =>
                !alwaysInitializeIds.includes(id)
            );

            // On shell startup, restore only prior successful analyses for
            // legacy modules. Never call init() here: a cache miss must not
            // trigger a new GET/HEAD inspection before the user presses Play.
            if (regularLegacyIds.length && options.loadOnly) {
                for (const id of regularLegacyIds) {
                    const ModuleClass = manager.get(id);

                    if (
                        !ModuleClass ||
                        typeof ModuleClass.prototype?.restoreResult !== "function"
                    ) continue;

                    try {
                        const scopes = await manager.getModuleScopes(id, ModuleClass);
                        const ttl = await manager.getEffectiveTTL(id, ModuleClass);

                        for (const scopeInfo of scopes) {
                            let record = await manager.getScanRecord(
                                id,
                                scopeInfo.scope
                            );

                            // Restore the scan record first. If it is stale or points
                            // to a missing result, fall back to the module's last-result
                            // metadata. This path is read-only and never calls init()/scan().
                            let restored = false;

                            if (record?.status === "success" && record.resultGuid) {
                                restored = Boolean(await manager.restoreCachedInstance(
                                    id,
                                    ModuleClass,
                                    scopeInfo,
                                    record
                                ));
                            }

                            if (!restored) {
                                try {
                                    const metadata = await manager.Framework.Storage.getMetadata(
                                        "module:" + id
                                    );
                                    const resultGuid = metadata?.lastResultGuid;

                                    if (
                                        resultGuid &&
                                        metadata?.lastExecutionStatus !== "failed" &&
                                        metadata?.lastExecutionStatus !== "unavailable"
                                    ) {
                                        const storedResult = await manager.Framework.Storage.getResult(
                                            resultGuid
                                        );
                                        const storedScopeOrigin = storedResult?.scope
                                            ? new URL(storedResult.scope, location.href).origin
                                            : location.origin;
                                        const matchesCurrentScope =
                                            storedResult &&
                                            storedResult.moduleId === id &&
                                            storedScopeOrigin === location.origin &&
                                            (
                                                !storedResult.websiteGuid ||
                                                !manager.websiteGuid ||
                                                storedResult.websiteGuid === manager.websiteGuid
                                            ) &&
                                            storedResult.data &&
                                            typeof storedResult.data === "object";

                                        if (matchesCurrentScope) {
                                            const fallbackRecord = {
                                                moduleId: id,
                                                scope: scopeInfo.scope,
                                                status: "success",
                                                completedAt:
                                                    storedResult.createdAt ||
                                                    metadata.lastExecutedAt ||
                                                    null,
                                                resultGuid
                                            };

                                            restored = Boolean(await manager.restoreCachedInstance(
                                                id,
                                                ModuleClass,
                                                scopeInfo,
                                                fallbackRecord
                                            ));
                                        }
                                    }
                                } catch (error) {
                                    console.warn(
                                        "[Anonymous Inspector] Legacy result metadata lookup failed:",
                                        id,
                                        error
                                    );
                                }
                            }

                            if (!restored) {
                                root.AnonymousInspectorDiagnostics?.log(
                                    "debug",
                                    "ModuleRunner",
                                    "cached-result-not-restored",
                                    {
                                        moduleId: id,
                                        scope: scopeInfo.scope,
                                        recordStatus: record?.status || null,
                                        hasResultGuid: Boolean(record?.resultGuid)
                                    }
                                );
                            }
                        }
                    } catch (error) {
                        console.warn(
                            "[Anonymous Inspector] Previous module result could not be restored:",
                            id,
                            error
                        );
                    }
                }
            }

            if (regularLegacyIds.length && !options.loadOnly) {
                await manager.initializeMany(
                    regularLegacyIds,
                    {
                        concurrency: kernel.config.maxConcurrentModules
                    }
                );
            }

            const availableModules = [];

            // Initialize only explicitly persistent modules. Scanner and
            // Viewer classes have already been loaded with their descriptor;
            // their execution is deliberately deferred.
            const enabledDescriptorIds = descriptorIds.filter(id =>
                (this.kernel.allowedModuleIds || []).includes(id)
            );

            for (const descriptorId of enabledDescriptorIds) {
                const descriptor = manager.getDescriptor(descriptorId);
                if (!descriptor) continue;

                for (const component of descriptor.components) {
                    if (component.type !== "module") continue;

                    const ModuleClass = manager.get(component.runtimeId);
                    const shouldInitialize = options.loadOnly
                        ? ModuleClass?.initializeOnStartup === true
                        : ModuleClass?.autoInitialize === true;

                    if (!ModuleClass || !shouldInitialize) {
                        continue;
                    }

                    try {
                        const instance = await manager.initialize(
                            component.runtimeId,
                            {
                                url: location.href,
                                currentUrl: location.href,
                                origin: location.origin
                            }
                        );

                        if (instance) availableModules.push(component.runtimeId);
                    } catch (error) {
                        console.warn(
                            "[Anonymous Inspector] Persistent module initialization failed:",
                            component.id,
                            error
                        );
                    }
                }
            }

            if (!options.loadOnly) {
                await this.buildScannerQueue([...descriptorIds]);
                root.AnonymousInspectorDiagnostics?.log("info", "ModuleRunner", "scanner-queue-ready", { total: this.scannerQueue.length, scanners: this.scannerQueue.map(item => item.id) });
            }
            await this.refreshMenuEntries([...descriptorIds]);

            kernel.uiManager.refreshMenu();
            kernel.uiManager.hideProgress();
            kernel.uiManager.setScanState({
                status: "idle"
            });

            root.AnonymousInspectorDiagnostics?.log("info", "ModuleRunner", "module-startup-completed", { loaded: loadedIds.length, failed: failedLoads.length, scanners: this.scannerQueue.length, availableModules: availableModules.length });
            return {
                loaded: loadedIds.length,
                failed: failedLoads.length,
                failedLoads,
                availableModules,
                scanners: this.scannerQueue.length
            };
        }

        async getCachedScannerResult(
            scannerId,
            scope,
            ttl,
            manager,
            options = {}
        ) {
            const currentKey = [
                "module-result",
                scannerId,
                encodeURIComponent(scope)
            ].join(":");

            const currentRecord = await manager.Framework.Storage.getMetadata(
                currentKey
            );

            if (this.isCachedResultValid(
                currentRecord,
                scannerId,
                scope,
                ttl,
                manager,
                options
            )) {
                return currentRecord;
            }

            const ownerId = manager.getComponentOwner(scannerId);
            const localScannerId = String(scannerId).split("::").pop();
            const legacyModuleId = ownerId
                ? manager.getComponentRuntimeId(ownerId, localScannerId.replace(/_Scanner$/, "_Viewer"))
                : localScannerId.replace(/_Scanner$/, "_Viewer");

            if (legacyModuleId === scannerId) {
                return null;
            }

            const legacyModuleClass = manager.get(legacyModuleId);
            const legacyTTL = await manager.getEffectiveTTL(
                legacyModuleId,
                legacyModuleClass || manager.get(scannerId)
            );

            const legacyRecord = await manager.getScanRecord(
                legacyModuleId,
                scope
            );

            if (!manager.isScanRecordValid(legacyRecord, legacyTTL)) {
                return null;
            }

            if (legacyRecord.status === "unavailable") {
                return {
                    moduleId: scannerId,
                    scope,
                    schemaVersion: 1,
                    createdAt: legacyRecord.completedAt,
                    data: null,
                    unavailable: true
                };
            }

            if (!legacyRecord.resultGuid) {
                return null;
            }

            const legacyResult = await manager.Framework.Storage.getResult(
                legacyRecord.resultGuid
            );

            if (
                !legacyResult ||
                !legacyResult.data ||
                typeof legacyResult.data !== "object"
            ) {
                return null;
            }

            const migratedRecord = {
                moduleId: scannerId,
                scope,
                schemaVersion: 1,
                createdAt: legacyResult.createdAt ||
                    legacyRecord.completedAt,
                data: {
                    ...legacyResult.data,
                    directoryUrl: scope
                }
            };

            if (options.persist !== false) {
                await manager.Framework.Storage.saveMetadata(
                    currentKey,
                    migratedRecord
                );
            }

            return migratedRecord;
        }

        isCachedResultValid(
            record,
            moduleId,
            scope,
            ttl,
            manager,
            options = {}
        ) {
            if (
                !record ||
                record.moduleId !== moduleId ||
                record.scope !== scope ||
                record.schemaVersion !== 1
            ) {
                return false;
            }

            const isUnavailable = record.unavailable === true;

            if (
                !isUnavailable &&
                (
                    !record.data ||
                    typeof record.data !== "object" ||
                    record.data.directoryUrl !== scope
                )
            ) {
                return false;
            }

            // TTL decides whether a new scan is needed. It must not hide
            // a result produced moments ago by the current Play operation.
            if (options.allowExpired === true) {
                return true;
            }

            if (ttl === "always") {
                return false;
            }

            if (ttl === "permanent") {
                return true;
            }

            const createdAt = Date.parse(
                record.createdAt ||
                record.data?.scannedAt ||
                ""
            );

            if (!Number.isFinite(createdAt)) {
                return false;
            }

            return Date.now() <
                createdAt + manager.getTTLMilliseconds(ttl);
        }

        async buildScannerQueue(
            descriptorIds = this.kernel.allowedModuleIds || [],
            options = {}
        ) {
            const manager = this.kernel.moduleManager;
            const queue = [];

            const enabledDescriptorIds = descriptorIds.filter(id =>
                (this.kernel.allowedModuleIds || []).includes(id)
            );

            for (const descriptorId of enabledDescriptorIds) {
                const descriptor = manager.getDescriptor(descriptorId);

                if (!descriptor) {
                    continue;
                }

                for (const component of descriptor.components) {
                    // Only *_Scanner modules belong to the automatic scanner
                    // queue. Crawlers and other orchestration modules may also
                    // expose scan(), but are started explicitly by their owners.
                    if (
                        component.type !== "module" ||
                        !component.id.endsWith("_Scanner")
                    ) {
                        continue;
                    }

                    const ScannerClass = manager.get(component.runtimeId);

                    if (
                        !ScannerClass ||
                        ScannerClass.passiveOnly === true ||
                        typeof ScannerClass.prototype?.scan !== "function"
                    ) {
                        continue;
                    }

                    const scopes = await manager.getModuleScopes(
                        component.runtimeId,
                        ScannerClass
                    );

                    for (const scopeInfo of scopes) {
                        const ttl = await manager.getEffectiveTTL(
                            component.runtimeId,
                            ScannerClass
                        );

                        const cached = await this.getCachedScannerResult(
                            component.runtimeId,
                            scopeInfo.scope,
                            ttl,
                            manager
                        );

                        const localViewerId = component.id.replace(/_Scanner$/, "_Viewer");
                        const viewerRuntimeId = manager.getComponentRuntimeId(descriptorId, localViewerId);
                        const viewerClass = manager.get(viewerRuntimeId);
                        const providerId = viewerClass?.providerId ||
                            component.id.replace(/_Scanner$/, "_Provider");
                        const provider = manager.getProvider(providerId, descriptorId);

                        if (
                            !provider ||
                            typeof provider.shouldScan !== "function"
                        ) {
                            console.error(
                                "[Anonymous Inspector] Scanner provider is missing its scan gate:",
                                providerId
                            );
                            continue;
                        }

                        const shouldScan = await provider.shouldScan({
                            scannerId: component.runtimeId,
                            scope: scopeInfo.scope,
                            ttl,
                            ttlMilliseconds: manager.getTTLMilliseconds(ttl),
                            cachedRecord: cached,
                            force: options.force === true
                        });

                        if (!options.includeCached && !shouldScan) {
                            continue;
                        }

                        queue.push({
                            id: component.runtimeId,
                            context: {
                                ...scopeInfo.context,
                                url: location.href,
                                currentUrl: location.href,
                                origin: location.origin,
                                directoryUrl: scopeInfo.scope,
                                scope: scopeInfo.scope,
                                force: options.force === true
                            }
                        });
                    }
                }
            }

            this.scannerQueue = queue;
            this.nextScannerIndex = 0;
            this.completedScanners = 0;
            this.failedScanners = 0;

            return queue;
        }

        async playScan() {
            if (this.scanPromise) {
                return this.scanPromise;
            }

            const currentPromise = (async () => {
                const scanStartedAt = Date.now();
                root.AnonymousInspectorDiagnostics?.log("info", "ModuleRunner", "scan-started", { queuedScanners: this.scannerQueue.length, origin: location.origin });
                try {
                    this.scanPaused = false;
                    this.scanStatus = "preparing";

                    this.kernel.uiManager.setScanState({
                        status: "running"
                    });

                    if (
                        (this.kernel.allowedModuleIds || []).length > 0 &&
                        !this.kernel.websiteGuid
                    ) {
                        await this.kernel.siteInitializer.ensureWebsite();
                    }

                    if (!this.kernel.modulesStarted) {
                        await this.kernel.startModules();
                    }

                    if (this.scanPaused) {
                        this.scanStatus = "paused";
                        this.kernel.uiManager.setScanState({
                            status: "paused"
                        });

                        return {
                            status: "paused",
                            completed: this.completedScanners,
                            total: this.scannerQueue.length
                        };
                    }

                    await this.buildScannerQueue();

                    if (this.scanPaused) {
                        this.scanStatus = "paused";
                        this.kernel.uiManager.setScanState({
                            status: "paused"
                        });

                        return {
                            status: "paused",
                            completed: this.completedScanners,
                            total: this.scannerQueue.length
                        };
                    }

                    if (!this.scannerQueue.length) {
                        this.scanStatus = "completed";
                        root.AnonymousInspectorDiagnostics?.log("info", "ModuleRunner", "scan-completed", { durationMs: Date.now() - scanStartedAt, completed: 0, failed: 0, total: 0, reason: "empty-queue" });
                        this.kernel.uiManager.setScanState({
                            status: "completed"
                        });
                        this.kernel.uiManager.hideProgress();

                        return {
                            status: "completed",
                            completed: 0,
                            total: 0
                        };
                    }

                    this.scanStatus = "running";
                    this.kernel.resourceScannerInstance?.resume?.();

                    this.kernel.uiManager.setScanState({
                        status: "running"
                    });

                    const result = await this.processScannerQueue();
                    root.AnonymousInspectorDiagnostics?.log(result.status === "completed" ? "info" : "warn", "ModuleRunner", "scan-finished", { ...result, durationMs: Date.now() - scanStartedAt });
                    return result;

                } catch (error) {
                    root.AnonymousInspectorDiagnostics?.log("error", "ModuleRunner", "scan-failed", { durationMs: Date.now() - scanStartedAt, message: error?.message || String(error) });
                    throw error;
                } finally {
                    if (this.scanPromise === currentPromise) {
                        this.scanPromise = null;
                    }
                }
            })();

            this.scanPromise = currentPromise;

            return currentPromise;
        }

        getMenuEntries() {
            return this.menuEntries || [];
        }

        hasMeaningfulViewerData(value, key = "") {
            const ignoredKeys = new Set([
                "available", "success", "status", "httpstatus", "statuscode",
                "url", "uri", "path", "origin", "scope", "directoryurl",
                "scannedat", "capturedat", "createdat", "updatedat",
                "timestamp", "message", "error", "description"
            ]);
            const normalizedKey = String(key).toLowerCase();

            if (ignoredKeys.has(normalizedKey)) return false;

            if (Array.isArray(value)) {
                return value.length > 0;
            }

            if (typeof value === "string") {
                return value.trim().length > 0;
            }

            if (typeof value === "number") {
                return value > 0 &&
                    /(?:count|total|found|length|size|records|files|resources|findings|entries)$/i.test(key);
            }

            if (!value || typeof value !== "object") {
                return false;
            }

            return Object.entries(value).some(([childKey, childValue]) =>
                this.hasMeaningfulViewerData(childValue, childKey)
            );
        }

        async refreshMenuEntries(descriptorIds = this.activeDescriptorIds.length
            ? this.activeDescriptorIds
            : (this.kernel.allowedModuleIds || [])) {
            const manager = this.kernel.moduleManager;
            const entries = [];

            for (const descriptorId of descriptorIds) {
                const descriptor = manager.getDescriptor(descriptorId);
                if (!descriptor) continue;

                for (const component of descriptor.components) {
                    if (
                        component.type !== "module" ||
                        !component.id.endsWith("_Viewer")
                    ) continue;

                    const ViewerClass = manager.get(component.runtimeId);
                    const scannerLocalId = component.id.replace(/_Viewer$/, "_Scanner");
                    const scannerId = manager.getComponentRuntimeId(descriptorId, scannerLocalId);
                    const ScannerClass = manager.get(scannerId);

                    const alwaysVisibleViewer =
                        ViewerClass?.alwaysVisible === true;
                    const hasExecutableScanner =
                        !!ScannerClass &&
                        typeof ScannerClass.prototype?.scan === "function";

                    if (
                        !ViewerClass ||
                        ViewerClass.showInMenu === false ||
                        typeof ViewerClass.providerId !== "string" ||
                        (!hasExecutableScanner && !alwaysVisibleViewer)
                    ) continue;

                    // Passive viewers can be opened without an executable Scanner
                    // or a cached scan result.
                    const scopes = hasExecutableScanner
                        ? await manager.getModuleScopes(scannerId, ScannerClass)
                        : [{
                            scope: location.hostname,
                            context: {
                                site: location.hostname,
                                hostname: location.hostname
                            }
                        }];

                    const ttl = hasExecutableScanner
                        ? await manager.getEffectiveTTL(scannerId, ScannerClass)
                        : 0;

                    for (const scopeInfo of scopes) {
                        const cached = hasExecutableScanner
                            ? await this.getCachedScannerResult(
                                scannerId,
                                scopeInfo.scope,
                                ttl,
                                manager,
                                {
                                    // TTL controls whether Play should rescan;
                                    // it must not control whether an existing
                                    // successful result can be opened after reload.
                                    allowExpired: true
                                }
                            )
                            : null;

                        const context = {
                            ...scopeInfo.context,
                            url: location.href,
                            currentUrl: location.href,
                            origin: location.origin,
                            scope: scopeInfo.scope,
                            directoryUrl: scopeInfo.scope,
                            result: null
                        };

                        const provider = manager.getProvider(
                            ViewerClass.providerId,
                            descriptorId
                        );
                        let usableResult = null;

                        if (provider && typeof provider.getResult === "function") {
                            try {
                                usableResult = await provider.getResult({
                                    ...context,
                                    // Some providers resolve their storage key from url.
                                    // Use the scanner scope rather than the current page URL.
                                    url: scopeInfo.scope
                                });
                            } catch (error) {
                                console.warn(
                                    "[Anonymous Inspector] Viewer result lookup failed:",
                                    component.runtimeId,
                                    error
                                );
                            }
                        }

                        // A provider may expose results only after its Scanner has
                        // run in this session. On startup, use the persisted Scanner
                        // record when the provider has no usable in-memory result.
                        // An explicit unavailable result must not be overridden.
                        if (
                            (!usableResult ||
                                (
                                    usableResult.available !== false &&
                                    !this.hasMeaningfulViewerData(usableResult)
                                )) &&
                            cached &&
                            cached.unavailable !== true &&
                            cached.data &&
                            typeof cached.data === "object" &&
                            this.isCachedResultValid(
                                cached,
                                scannerId,
                                scopeInfo.scope,
                                ttl,
                                manager,
                                { allowExpired: true }
                            )
                        ) {
                            usableResult = cached.data;
                        }


                        if (
                            usableResult?.available === false ||
                            (!usableResult && !alwaysVisibleViewer) ||
                            (
                                usableResult &&
                                !this.hasMeaningfulViewerData(usableResult) &&
                                !alwaysVisibleViewer
                            )
                        ) {
                            continue;
                        }

                        // Always-visible viewers can open before their first scan.
                        context.result = usableResult || {
                            available: true,
                            pages: []
                        };

                        const metadata = typeof ViewerClass.getMetadata === "function"
                            ? ViewerClass.getMetadata()
                            : {
                                id: component.runtimeId,
                                title: ViewerClass.title || component.id,
                                description: ViewerClass.description || "",
                                icon: ViewerClass.icon || null
                            };

                        entries.push({
                            id: component.runtimeId,
                            getMetadata: () => metadata,
                            open: async () => {
                                const opened = await this.kernel.viewerHost.open(
                                    component.runtimeId,
                                    context
                                );
                                return opened.instance;
                            }
                        });
                    }
                }
            }

            // Keep persistent tools discoverable before Play without
            // initializing them. Their initialization is deferred until the
            // user explicitly opens the menu item.
            const activeIds = new Set(manager.getActiveIds());

            for (const descriptorId of descriptorIds) {
                const descriptor = manager.getDescriptor(descriptorId);
                if (!descriptor) continue;

                for (const component of descriptor.components) {
                    if (component.type !== "module") continue;

                    const ModuleClass = manager.get(component.runtimeId);
                    if (
                        ModuleClass?.autoInitialize !== true ||
                        ModuleClass?.showInMenu === false ||
                        component.id.endsWith("_Scanner")
                    ) continue;

                    const metadata = typeof ModuleClass.getMetadata === "function"
                        ? ModuleClass.getMetadata()
                        : {
                            // Use the class's local module ID so this entry deduplicates
                            // against the same initialized instance in the active-instance
                            // menu pass below.
                            id: ModuleClass.id || component.id,
                            title: ModuleClass.title || component.id,
                            description: ModuleClass.description || "",
                            icon: ModuleClass.icon || null
                        };

                    entries.push({
                        id: component.runtimeId,
                        getMetadata: () => metadata,
                        open: async () => manager.initialize(component.runtimeId, {
                            url: location.href,
                            currentUrl: location.href,
                            origin: location.origin
                        })
                    });
                }
            }

            for (const moduleId of this.kernel.allowedModuleIds || []) {
                if (manager.isDescriptor(moduleId) || activeIds.has(moduleId)) continue;

                const ModuleClass = manager.get(moduleId);
                if (ModuleClass?.alwaysInitialize !== true) continue;

                if (ModuleClass.menuVisibility === "dynamic") {
                    if (typeof ModuleClass.hasCachedMenuData !== "function") continue;
                    try {
                        if (!await ModuleClass.hasCachedMenuData()) continue;
                    } catch (error) {
                        console.warn(
                            "[Anonymous Inspector] Cached menu availability check failed:",
                            moduleId,
                            error
                        );
                        continue;
                    }
                }

                const metadata = {
                    id: moduleId,
                    title: ModuleClass.title || moduleId,
                    description: ModuleClass.description || "",
                    icon: ModuleClass.icon || null
                };

                entries.push({
                    id: moduleId,
                    getMetadata: () => metadata,
                    open: async () => manager.initialize(moduleId, {
                        url: location.href,
                        currentUrl: location.href,
                        origin: location.origin
                    })
                });
            }

            // Restored legacy modules with prior results remain discoverable
            // even when they are not persistent auto-initialized tools.
            for (const instance of manager.getActiveInstances()) {
                const ModuleClass = instance?.constructor;
                if (
                    typeof instance?.getMetadata !== "function" ||
                    ModuleClass?.showInMenu === false
                ) continue;

                const isDynamic = ModuleClass?.menuVisibility === "dynamic";
                if (isDynamic) {
                    if (
                        typeof instance.shouldShowInMenu !== "function" ||
                        !instance.shouldShowInMenu()
                    ) continue;
                } else {
                    let result = null;
                    try {
                        result = typeof instance.getResult === "function"
                            ? instance.getResult()
                            : null;
                    } catch {
                        continue;
                    }

                    const hasHistory = Boolean(
                        result &&
                        (
                            result.scannedAt ||
                            result.capturedAt ||
                            result.completedAt ||
                            this.hasMeaningfulViewerData(result)
                        )
                    );

                    if (!hasHistory) continue;
                }

                const metadata = instance.getMetadata();
                entries.push({
                    id: ModuleClass.id || metadata.id,
                    getMetadata: () => metadata,
                    open: async () => instance
                });
            }

            const uniqueEntries = new Map();
            for (const entry of entries) {
                let metadata = null;
                try {
                    metadata = entry.getMetadata?.() || null;
                } catch {
                    // Ignore malformed optional metadata and fall back to entry ID.
                }
                const key = String(metadata?.id || entry.id || "").trim();
                if (key && !uniqueEntries.has(key)) {
                    uniqueEntries.set(key, entry);
                }
            }

            this.menuEntries = [...uniqueEntries.values()];
            return this.menuEntries;
        }

        async initializeViewerForScanner(item = null) {
            // Scanner completion only changes menu eligibility. The Viewer
            // is instantiated lazily when the user clicks its menu entry.
            root.AnonymousInspectorDiagnostics?.log("info", "ModuleRunner", "scanner-result-publishing", { moduleId: item?.id || null });
            await this.refreshMenuEntries();
            this.kernel.uiManager.refreshMenu();
            root.AnonymousInspectorDiagnostics?.log("info", "ModuleRunner", "scanner-result-published", { moduleId: item?.id || null, viewerEntries: this.menuEntries.length });
        }

        async processScannerQueue() {
            const manager = this.kernel.moduleManager;
            const ui = this.kernel.uiManager;
            const total = this.scannerQueue.length;

            ui.showProgress("Preparing website scan...");

            while (
                !this.scanPaused &&
                this.nextScannerIndex < total
            ) {
                const item = this.scannerQueue[this.nextScannerIndex];
                const ownerId = manager.getComponentOwner?.(item.id) ||
                    String(item.id).split("::", 1)[0];

                if (!(this.kernel.allowedModuleIds || []).includes(ownerId)) {
                    this.nextScannerIndex++;
                    continue;
                }

                this.activeScannerId = item.id;

                const scannerStartedAt = Date.now();
                root.AnonymousInspectorDiagnostics?.log("info", "ModuleRunner", "scanner-queue-item-started", { moduleId: item.id, index: this.nextScannerIndex + 1, total });
                ui.setProgress({
                    total,
                    completed: this.completedScanners,
                    failed: this.failedScanners,
                    id: item.id,
                    phase: "started"
                });

                try {
                    const scanResult = await manager.startScanner(
                        item.id,
                        item.context
                    );
                    root.AnonymousInspectorDiagnostics?.log("info", "ModuleRunner", "scanner-result-ready", { moduleId: item.id, durationMs: Date.now() - scannerStartedAt, available: scanResult?.available !== false, resultKeys: scanResult && typeof scanResult === "object" ? Object.keys(scanResult).slice(0, 24) : [] });

                    if (
                        !this.scanPaused &&
                        (this.kernel.allowedModuleIds || []).includes(ownerId)
                    ) {
                        await this.initializeViewerForScanner(item);
                    }
                } catch (error) {
                    root.AnonymousInspectorDiagnostics?.log("error", "ModuleRunner", "scanner-queue-item-failed", { moduleId: item.id, durationMs: Date.now() - scannerStartedAt, message: error?.message || String(error) });
                    if (!this.scanPaused) {
                        this.failedScanners++;

                        console.error(
                            "[Anonymous Inspector] Scanner failed:",
                            item.id,
                            error
                        );
                    }
                }

                this.activeScannerId = null;

                if (this.scanPaused) {
                    break;
                }

                this.nextScannerIndex++;
                this.completedScanners++;
                root.AnonymousInspectorDiagnostics?.log("debug", "ModuleRunner", "scanner-queue-progress", { completed: this.completedScanners, failed: this.failedScanners, total, moduleId: item.id });

                ui.setProgress({
                    total,
                    completed: this.completedScanners,
                    failed: this.failedScanners,
                    id: item.id,
                    phase: "completed"
                });
            }

            if (this.scanPaused) {
                this.scanStatus = "paused";

                ui.setScanState({
                    status: "paused"
                });

                ui.showProgress(
                    "Paused: " +
                    this.completedScanners +
                    " / " +
                    total +
                    " scanners completed"
                );

                return {
                    status: "paused",
                    completed: this.completedScanners,
                    total
                };
            }

            this.scanStatus = "completed";

            ui.setScanState({
                status: "completed"
            });

            ui.hideProgress();
            this.kernel.resourceScannerInstance?.pause?.();
            root.AnonymousInspectorDiagnostics?.log("info", "ModuleRunner", "scanner-queue-completed", { completed: this.completedScanners, failed: this.failedScanners, total });

            return {
                status: "completed",
                completed: this.completedScanners,
                failed: this.failedScanners,
                total
            };
        }

        async stopScan() {
            if (
                ![
                    "running",
                    "preparing"
                ].includes(this.scanStatus) &&
                !this.scanPromise
            ) {
                return false;
            }

            this.scanPaused = true;
            this.scanStatus = "paused";

            this.kernel.resourceScannerInstance?.pause?.();

            if (this.activeScannerId) {
                await this.kernel.moduleManager.stopScanner(
                    this.activeScannerId
                );
            }

            this.kernel.uiManager.setScanState({
                status: "paused"
            });

            if (this.scanPromise) {
                try {
                    await this.scanPromise;
                } catch {
                    // A stopped scanner must not block the pause operation.
                }
            }

            return true;
        }

        async refreshScan() {
            if (this.refreshPromise) return this.refreshPromise;

            this.refreshPromise = (async () => {
                await this.stopScan();

                this.scanStatus = "refreshing";
                this.scanPaused = true;

                this.kernel.uiManager.setScanState({
                    status: "refreshing"
                });
                this.kernel.uiManager.showProgress(
                    "Clearing all stored data for this website..."
                );

                await this.clearWebsiteCache();

                if (!this.kernel.modulesStarted) {
                    await this.kernel.startModules();
                }

                await this.buildScannerQueue(
                    this.kernel.allowedModuleIds || [],
                    { force: true }
                );

                this.scanPaused = false;
                this.scanStatus = "idle";
                this.kernel.resourceScannerInstance?.resume?.();

                return this.playScan();
            })();

            try {
                return await this.refreshPromise;
            } finally {
                this.refreshPromise = null;
            }
        }

        async clearWebsiteCache() {
            const kernel = this.kernel;
            const manager = kernel.moduleManager;
            const service = kernel.siteIntelligenceServiceInstance;
            const storage = kernel.Framework.Storage;
            const cleanupStartedAt = Date.now();
            let phaseStartedAt = Date.now();
            const origin = location.origin;
            const scopeTasks = new Map();
            const adapterName = kernel.storageAdapterName || "unknown";

            console.info("[AIH Refresh] Website cleanup started.", {
                origin,
                adapter: adapterName
            });

            const addScope = (moduleId, scope) => {
                if (!moduleId || !scope) return;
                const normalizedScope = manager.normalizeScope(scope);
                const key = moduleId + "::" + normalizedScope;
                if (scopeTasks.has(key)) return;
                scopeTasks.set(key, { moduleId, scope: normalizedScope });
            };

            // Stop every scanner before deleting its persisted data.
            await Promise.all(
                [...manager.scannerInstances.keys()].map(id =>
                    manager.stopScanner(id)
                )
            );
            console.info("[AIH Refresh] Scanners stopped.", {
                elapsedMs: Date.now() - phaseStartedAt,
                activeScannerCount: manager.scannerInstances.size
            });
            phaseStartedAt = Date.now();

            // Resolve descriptor scopes in small parallel groups. The previous
            // descriptor-by-descriptor loop serialized many independent storage
            // lookups and dominated refresh time on WebAPI-backed storage.
            const descriptorIds = [...new Set(kernel.allowedModuleIds || [])];
            const discoveryConcurrency = 4;

            const resolveDescriptorScopes = async descriptorId => {
                const descriptor = manager.getDescriptor(descriptorId);
                if (!descriptor) return;

                const descriptorStartedAt = Date.now();
                const scopesBefore = scopeTasks.size;
                const components = (descriptor.components || []).filter(
                    component => component.type === "module"
                );

                const scopeResults = await Promise.allSettled(
                    components.map(async component => {
                        const ModuleClass = manager.get(component.runtimeId);
                        if (!ModuleClass) return;

                        const scopes = await manager.getModuleScopes(
                            component.runtimeId,
                            ModuleClass
                        );

                        for (const item of scopes || []) {
                            addScope(component.runtimeId, item.scope);

                            if (component.id.endsWith("_Scanner")) {
                                const viewerId = manager.getComponentRuntimeId(
                                    descriptorId,
                                    component.id.replace(/_Scanner$/, "_Viewer")
                                );
                                if (viewerId && viewerId !== component.runtimeId) {
                                    addScope(viewerId, item.scope);
                                }
                            }
                        }
                    })
                );

                for (const result of scopeResults) {
                    if (result.status === "rejected") {
                        console.warn(
                            "[Anonymous Inspector] Could not resolve refresh scopes:",
                            result.reason
                        );
                    }
                }

                console.debug("[AIH Refresh] Descriptor scopes resolved.", {
                    descriptorId,
                    componentCount: components.length,
                    newScopes: scopeTasks.size - scopesBefore,
                    elapsedMs: Date.now() - descriptorStartedAt
                });
            };

            for (let offset = 0; offset < descriptorIds.length; offset += discoveryConcurrency) {
                const group = descriptorIds.slice(offset, offset + discoveryConcurrency);
                await Promise.all(group.map(resolveDescriptorScopes));
            }

            console.info("[AIH Refresh] Scope discovery completed.", {
                elapsedMs: Date.now() - phaseStartedAt,
                descriptorCount: new Set(kernel.allowedModuleIds || []).size,
                uniqueScopes: scopeTasks.size
            });

            const clearScope = async ({ moduleId, scope }) => {
                const scopeStartedAt = Date.now();
                const lookupStartedAt = Date.now();
                const moduleKey = [
                    "module-result",
                    moduleId,
                    encodeURIComponent(scope)
                ].join(":");
                const scanKey = manager.createScanMetadataKey(moduleId, scope);
                const scanRecord = await manager.getScanRecord(moduleId, scope);
                const lookupElapsedMs = Date.now() - lookupStartedAt;
                const deleteStartedAt = Date.now();

                const deletes = [
                    storage.deleteMetadata(moduleKey),
                    storage.deleteMetadata(scanKey)
                ];

                if (scanRecord?.resultGuid) {
                    deletes.push(storage.deleteResult(scanRecord.resultGuid));
                }
                if (scanRecord?.executionGuid) {
                    deletes.push(storage.deleteExecution(scanRecord.executionGuid));
                }

                await Promise.all(deletes);
                console.debug("[AIH Refresh] Scope data deleted.", {
                    moduleId,
                    scope,
                    adapter: adapterName,
                    lookupElapsedMs,
                    deleteElapsedMs: Date.now() - deleteStartedAt,
                    totalElapsedMs: Date.now() - scopeStartedAt,
                    deleteOperations: deletes.length,
                    estimatedAdapterRequests: 1 + (deletes.length * 2)
                });
            };

            // Clear independent storage areas concurrently. Scope deletion is
            // bounded to avoid overwhelming GM/WebAPI adapters with a burst.
            const globalClears = [
                kernel.resourceScannerInstance?.clearTemporaryCache(origin),
                (async () => {
                    const startedAt = Date.now();
                    const result = await service?.repository?.clear();
                    console.debug("[AIH Refresh] Resource repository cleared.", {
                        elapsedMs: Date.now() - startedAt
                    });
                    return result;
                })(),
                storage.deleteMetadata("web-structure-tree:" + origin),
                storage.deleteMetadata("sensitive-findings:" + origin)
            ].filter(Boolean);

            const tasks = [...scopeTasks.values()];
            const batchSize = 24;
            console.info("[AIH Refresh] Cleanup plan prepared.", {
                adapter: adapterName,
                globalTasks: globalClears.length,
                uniqueScopes: tasks.length,
                batchSize
            });

            for (let index = 0; index < tasks.length; index += batchSize) {
                const batch = tasks.slice(index, index + batchSize);
                const batchStartedAt = Date.now();
                const operations = [Promise.all(batch.map(clearScope))];

                if (index === 0) {
                    const globalStartedAt = Date.now();
                    operations.push(Promise.all(globalClears).then(result => {
                        console.info("[AIH Refresh] Global cleanup completed.", {
                            elapsedMs: Date.now() - globalStartedAt,
                            taskCount: globalClears.length
                        });
                        return result;
                    }));
                }

                await Promise.all(operations);
                console.info("[AIH Refresh] Scope batch completed.", {
                    batch: Math.floor(index / batchSize) + 1,
                    batchScopes: batch.length,
                    completedScopes: Math.min(index + batch.length, tasks.length),
                    totalScopes: tasks.length,
                    elapsedMs: Date.now() - batchStartedAt
                });
            }

            if (!tasks.length) {
                const globalStartedAt = Date.now();
                await Promise.all(globalClears);
                console.info("[AIH Refresh] Global cleanup completed.", {
                    elapsedMs: Date.now() - globalStartedAt,
                    taskCount: globalClears.length
                });
            }

            phaseStartedAt = Date.now();
            const webNamespace = globalThis.AnonymousInspectorWebStructure;
            const sharedStore = webNamespace?.stores?.get(origin);
            await sharedStore?.clear?.();
            console.debug("[AIH Refresh] Shared WebStructure store cleared.", {
                elapsedMs: Date.now() - phaseStartedAt
            });

            for (const instance of manager.getActiveInstances()) {
                if (instance?.constructor?.id === "WebStructureInspector_Business") {
                    if (typeof instance.resetForRefresh === "function") {
                        await instance.resetForRefresh();
                    } else if (instance.store) {
                        instance.store.records.clear();
                        await instance.store.clear?.();
                    }
                }

                if (
                    instance?.constructor?.id === "SensitiveDataInspectorModule" &&
                    typeof instance.resetForRefresh === "function"
                ) {
                    await instance.resetForRefresh();
                }

                if (
                    instance?.constructor?.id === "ApiAnalyzerModule" &&
                    typeof instance.resetForRefresh === "function"
                ) {
                    await instance.resetForRefresh();
                }
            }

            this.scannerQueue = [];
            this.nextScannerIndex = 0;
            this.completedScanners = 0;
            this.failedScanners = 0;
            this.activeScannerId = null;

            const cleanupSummary = {
                origin,
                adapter: adapterName,
                moduleScopesCleared: scopeTasks.size,
                elapsedMs: Date.now() - cleanupStartedAt
            };
            console.info("[AIH Refresh] Website cleanup completed.", cleanupSummary);

            return cleanupSummary;
        }

        getScanStatus() {
            return {
                status: this.scanStatus,
                activeScannerId: this.activeScannerId,
                completed: this.completedScanners,
                failed: this.failedScanners,
                total: this.scannerQueue.length,
                nextIndex: this.nextScannerIndex,
                paused: this.scanPaused
            };
        }
    }

    root.AnonymousInspectorModuleRunner = ModuleRunner;
})(globalThis);
