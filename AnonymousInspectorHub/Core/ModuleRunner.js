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
            this.scanPaused = false;
            this.scanStatus = "idle";
            this.menuEntries = [];
            this.activeDescriptorIds = [];
            // Results completed in this session remain eligible for their Viewer
            // even when the scanner TTL is configured as Every Time.
            this.freshScannerResults = new Map();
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

            if (!manager || !kernel.uiManager) {
                throw new Error(
                    "ModuleRunner requires ModuleManager and UIManager."
                );
            }

            const ids = [...new Set(
                moduleIds.filter(id => typeof id === "string")
            )];

            // Keep the descriptor set for every later menu refresh, including
            // refreshes triggered after an individual scanner completes.
            this.activeDescriptorIds = ids.filter(id => manager.isDescriptor(id));

            const disabled = new Set(
                kernel.kernelConfig.getDisabledModules()
            );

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

                    console.error(
                        "[Anonymous Inspector] Module load failed:",
                        ids[index],
                        result.reason
                    );
                }
            }

            const descriptorIds = new Set(
                loadedIds.filter(id => manager.isDescriptor(id))
            );

            const legacyIds = loadedIds.filter(
                id => !descriptorIds.has(id)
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
                            const record = await manager.getScanRecord(
                                id,
                                scopeInfo.scope
                            );

                            if (
                                !manager.isScanRecordValid(record, ttl) ||
                                record.status !== "success"
                            ) continue;

                            await manager.restoreCachedInstance(
                                id,
                                ModuleClass,
                                scopeInfo,
                                record
                            );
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
            for (const descriptorId of descriptorIds) {
                const descriptor = manager.getDescriptor(descriptorId);
                if (!descriptor) continue;

                for (const component of descriptor.components) {
                    if (component.type !== "module") continue;

                    const ModuleClass = manager.get(component.id);
                    if (!ModuleClass || ModuleClass.autoInitialize !== true) {
                        continue;
                    }

                    try {
                        const instance = await manager.initialize(
                            component.id,
                            {
                                url: location.href,
                                currentUrl: location.href,
                                origin: location.origin
                            }
                        );

                        if (instance) availableModules.push(component.id);
                    } catch (error) {
                        console.warn(
                            "[Anonymous Inspector] Persistent module initialization failed:",
                            component.id,
                            error
                        );
                    }
                }
            }

            await this.buildScannerQueue([...descriptorIds]);
            await this.refreshMenuEntries([...descriptorIds]);

            kernel.uiManager.refreshMenu();
            kernel.uiManager.hideProgress();
            kernel.uiManager.setScanState({
                status: "idle"
            });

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

            const legacyModuleId = scannerId.replace(/_Scanner$/, "_Viewer");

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

            for (const descriptorId of descriptorIds) {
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

                    const ScannerClass = manager.get(component.id);

                    if (
                        !ScannerClass ||
                        typeof ScannerClass.prototype?.scan !== "function"
                    ) {
                        continue;
                    }

                    const scopes = await manager.getModuleScopes(
                        component.id,
                        ScannerClass
                    );

                    for (const scopeInfo of scopes) {
                        const ttl = await manager.getEffectiveTTL(
                            component.id,
                            ScannerClass
                        );

                        const cached = await this.getCachedScannerResult(
                            component.id,
                            scopeInfo.scope,
                            ttl,
                            manager
                        );

                        const viewerClass = manager.get(
                            component.id.replace(/_Scanner$/, "_Viewer")
                        );
                        const providerId = viewerClass?.providerId ||
                            component.id.replace(/_Scanner$/, "_Provider");
                        const provider = manager.getProvider(providerId);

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
                            scannerId: component.id,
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
                            id: component.id,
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
                try {
                    this.scanPaused = false;
                    this.scanStatus = "preparing";

                    this.kernel.uiManager.setScanState({
                        status: "running"
                    });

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
                    this.kernel.siteIntelligenceService?.resumeScanning?.();

                    this.kernel.uiManager.setScanState({
                        status: "running"
                    });

                    return await this.processScannerQueue();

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

                    const ViewerClass = manager.get(component.id);
                    const scannerId = component.id.replace(/_Viewer$/, "_Scanner");
                    const ScannerClass = manager.get(scannerId);

                    if (
                        !ViewerClass ||
                        ViewerClass.showInMenu === false ||
                        typeof ViewerClass.providerId !== "string" ||
                        !ScannerClass ||
                        typeof ScannerClass.prototype?.scan !== "function"
                    ) continue;

                    const scopes = await manager.getModuleScopes(scannerId, ScannerClass);

                    // TEMPORARY DIAGNOSTIC: keep Git Repository Inspector
                    // visible even when no successful scanner result exists.
                    // This isolates menu rendering from scan/result eligibility.
                    if (component.id === "GitRepositoryInspector_Viewer") {
                        const scopeInfo = scopes[0] || {
                            scope: location.origin + "/",
                            context: {}
                        };
                        const cacheKey = scannerId + "::" + scopeInfo.scope;
                        const freshResult = this.freshScannerResults.get(cacheKey) || null;
                        const cached = freshResult ? null : await this.getCachedScannerResult(
                            scannerId,
                            scopeInfo.scope,
                            await manager.getEffectiveTTL(scannerId, ScannerClass),
                            manager,
                            { allowExpired: true }
                        );
                        const context = {
                            ...scopeInfo.context,
                            url: location.href,
                            currentUrl: location.href,
                            origin: location.origin,
                            scope: scopeInfo.scope,
                            directoryUrl: scopeInfo.scope,
                            result: freshResult || cached?.data || null
                        };
                        const metadata = typeof ViewerClass.getMetadata === "function"
                            ? ViewerClass.getMetadata()
                            : {
                                id: component.id,
                                title: ViewerClass.title || component.id,
                                description: ViewerClass.description || "",
                                icon: ViewerClass.icon || null
                            };
                        entries.push({
                            id: component.id,
                            getMetadata: () => metadata,
                            open: async () => {
                                const opened = await this.kernel.viewerHost.open(
                                    component.id,
                                    context
                                );
                                return opened.instance;
                            }
                        });
                        continue;
                    }

                    const ttl = await manager.getEffectiveTTL(scannerId, ScannerClass);

                    for (const scopeInfo of scopes) {
                        const cached = await this.getCachedScannerResult(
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
                        );

                        if (
                            !cached ||
                            cached.unavailable === true ||
                            !cached.data ||
                            typeof cached.data !== "object" ||
                            cached.data.available === false ||
                            !this.isCachedResultValid(
                                cached,
                                scannerId,
                                scopeInfo.scope,
                                ttl,
                                manager,
                                {
                                    // Menu visibility is based on whether a
                                    // successful result exists, not its rescan TTL.
                                    allowExpired: true
                                }
                            )
                        ) continue;

                        const context = {
                            ...scopeInfo.context,
                            url: location.href,
                            currentUrl: location.href,
                            origin: location.origin,
                            scope: scopeInfo.scope,
                            directoryUrl: scopeInfo.scope,
                            result: cached.data
                        };

                        const metadata = typeof ViewerClass.getMetadata === "function"
                            ? ViewerClass.getMetadata()
                            : {
                                id: component.id,
                                title: ViewerClass.title || component.id,
                                description: ViewerClass.description || "",
                                icon: ViewerClass.icon || null
                            };

                        entries.push({
                            id: component.id,
                            getMetadata: () => metadata,
                            open: async () => {
                                const opened = await this.kernel.viewerHost.open(
                                    component.id,
                                    context
                                );
                                return opened.instance;
                            }
                        });
                    }
                }
            }

            // Persistent modules may expose a conditional menu entry without
            // participating in the scanner/viewer descriptor workflow.
            for (const instance of manager.getActiveInstances()) {
                const ModuleClass = instance?.constructor;
                if (
                    ModuleClass?.menuVisibility !== "dynamic" ||
                    typeof instance.shouldShowInMenu !== "function" ||
                    !instance.shouldShowInMenu() ||
                    typeof instance.getMetadata !== "function"
                ) continue;

                const metadata = instance.getMetadata();
                entries.push({
                    id: ModuleClass.id || metadata.id,
                    getMetadata: () => metadata,
                    open: async () => instance
                });
            }

            this.menuEntries = entries;
            return entries;
        }

        async initializeViewerForScanner() {
            // Scanner completion only changes menu eligibility. The Viewer
            // is instantiated lazily when the user clicks its menu entry.
            await this.refreshMenuEntries();
            this.kernel.uiManager.refreshMenu();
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
                this.activeScannerId = item.id;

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

                    if (scanResult && scanResult.available === true) {
                        const scope = item.context.scope ||
                            item.context.directoryUrl ||
                            scanResult.directoryUrl;
                        if (scope) {
                            this.freshScannerResults.set(
                                item.id + "::" + scope,
                                scanResult
                            );
                        }
                    }

                    if (!this.scanPaused) {
                        await this.initializeViewerForScanner(item);
                    }
                } catch (error) {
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

            this.kernel.siteIntelligenceService?.pauseScanning?.();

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
            await this.stopScan();

            this.scanStatus = "refreshing";
            this.scanPaused = true;

            this.kernel.uiManager.setScanState({
                status: "refreshing"
            });
            this.kernel.uiManager.showProgress(
                "Clearing all stored data for this website..."
            );

            // Clear first. Starting modules before this point can restore
            // stale module results and sensitive findings into memory.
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
            this.kernel.siteIntelligenceService?.resumeScanning?.();

            return this.playScan();
        }

        async clearWebsiteCache() {
            const kernel = this.kernel;
            const manager = kernel.moduleManager;
            const service = kernel.siteIntelligenceService;
            const storage = kernel.Framework.Storage;
            const origin = location.origin;
            const cleared = new Set();

            const clearModuleScope = async (moduleId, scope) => {
                const normalizedScope = manager.normalizeScope(scope);
                const moduleKey = [
                    "module-result",
                    moduleId,
                    encodeURIComponent(normalizedScope)
                ].join(":");
                const scanKey = manager.createScanMetadataKey(
                    moduleId,
                    normalizedScope
                );
                const scanRecord = await manager.getScanRecord(
                    moduleId,
                    normalizedScope
                );

                if (scanRecord?.resultGuid) {
                    await storage.deleteResult(scanRecord.resultGuid);
                }
                if (scanRecord?.executionGuid) {
                    await storage.deleteExecution(scanRecord.executionGuid);
                }

                await storage.deleteMetadata(moduleKey);
                await storage.deleteMetadata(scanKey);
                cleared.add(moduleId + "::" + normalizedScope);
            };

            // Remove temporary response bodies and the central resource index.
            if (service?.scanner) {
                await service.scanner.clearTemporaryCache(origin);
            }
            if (service?.repository) {
                await service.repository.clear();
            }
            if (service?.structure) {
                await service.structure.refresh();
            }

            // Clear every scanner scope declared by the loaded descriptors,
            // not only the entries left in the previous run queue.
            for (const descriptorId of kernel.allowedModuleIds || []) {
                const descriptor = manager.getDescriptor(descriptorId);
                if (!descriptor) continue;

                for (const component of descriptor.components || []) {
                    if (component.type !== "module") continue;
                    const ModuleClass = manager.get(component.id);
                    if (!ModuleClass) continue;

                    let scopes = [];
                    try {
                        scopes = await manager.getModuleScopes(
                            component.id,
                            ModuleClass
                        );
                    } catch (error) {
                        console.warn(
                            "[Anonymous Inspector] Could not resolve refresh scopes:",
                            component.id,
                            error
                        );
                    }

                    const legacyId = component.id.replace(
                        /_Scanner$/,
                        "_Viewer"
                    );

                    for (const item of scopes) {
                        await clearModuleScope(component.id, item.scope);
                        if (legacyId !== component.id) {
                            await clearModuleScope(legacyId, item.scope);
                        }
                    }
                }
            }

            // Stop and dispose completed scanner instances too; some modules
            // retain their ResourceStore and findings in memory after a scan.
            for (const id of [...manager.scannerInstances.keys()]) {
                await manager.stopScanner(id);
            }

            // Clear WebStructureInspector's persistent and in-memory tree.
            const treeKey = "web-structure-tree:" + origin;
            await storage.deleteMetadata(treeKey);

            const webNamespace = globalThis.AnonymousInspectorWebStructure;
            const sharedStore = webNamespace?.stores?.get(origin);
            if (sharedStore) sharedStore.clear();

            // Delete the old encrypted findings before the active inspector
            // performs its fresh DOM scan and persists newly discovered values.
            await storage.deleteMetadata(
                "sensitive-findings:" + origin
            );

            for (const instance of manager.getActiveInstances()) {
                if (instance?.constructor?.id === "WebStructureInspector") {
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

            return {
                origin,
                moduleScopesCleared: cleared.size
            };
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
