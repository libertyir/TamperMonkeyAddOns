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

            const configuredIds = [...new Set(
                moduleIds.filter(id => typeof id === "string")
            )];

            const disabled = new Set(
                await kernel.kernelConfig.getDisabledModules()
            );

            // Exclude disabled modules before inspecting, loading, restoring,
            // or resolving any of their Viewer/Provider components.
            const ids = configuredIds.filter(id => !disabled.has(id));
            manager.setAllowedModuleIds?.(ids);

            this.activeDescriptorIds = [];
            this.scannerQueue = [];
            this.nextScannerIndex = 0;
            this.menuEntries = [];

            // Shell startup must not fetch or execute module source. Module
            // code is loaded only after an explicit Play action.
            if (options.loadOnly === true) {
                kernel.uiManager.refreshMenu();
                kernel.uiManager.hideProgress();
                kernel.uiManager.setScanState({ status: "idle" });

                return {
                    loaded: 0,
                    failed: 0,
                    failedLoads: [],
                    availableModules: [],
                    scanners: 0,
                    deferred: ids.length
                };
            }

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
            const enabledDescriptorIds = descriptorIds.filter(id =>
                (this.kernel.allowedModuleIds || []).includes(id)
            );

            for (const descriptorId of enabledDescriptorIds) {
                const descriptor = manager.getDescriptor(descriptorId);
                if (!descriptor) continue;

                for (const component of descriptor.components) {
                    if (component.type !== "module") continue;

                    const ModuleClass = manager.get(component.runtimeId);
                    if (!ModuleClass || ModuleClass.autoInitialize !== true) {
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

                    const ViewerClass = manager.get(component.runtimeId);
                    const scannerLocalId = component.id.replace(/_Viewer$/, "_Scanner");
                    const scannerId = manager.getComponentRuntimeId(descriptorId, scannerLocalId);
                    const ScannerClass = manager.get(scannerId);

                    if (
                        !ViewerClass ||
                        ViewerClass.showInMenu === false ||
                        typeof ViewerClass.providerId !== "string" ||
                        !ScannerClass ||
                        typeof ScannerClass.prototype?.scan !== "function"
                    ) continue;

                    const scopes = await manager.getModuleScopes(scannerId, ScannerClass);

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

                        // A Viewer is a module UI entry, not a reward for
                        // having a successful scan cache. Keep it discoverable
                        // before the first scan and when the previous scan failed.
                        const usableResult =
                            cached &&
                            cached.unavailable !== true &&
                            cached.data &&
                            typeof cached.data === "object" &&
                            cached.data.available !== false &&
                            this.isCachedResultValid(
                                cached,
                                scannerId,
                                scopeInfo.scope,
                                ttl,
                                manager,
                                { allowExpired: true }
                            )
                                ? cached.data
                                : null;

                        const context = {
                            ...scopeInfo.context,
                            url: location.href,
                            currentUrl: location.href,
                            origin: location.origin,
                            scope: scopeInfo.scope,
                            directoryUrl: scopeInfo.scope,
                            result: usableResult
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
                const ownerId = manager.getComponentOwner?.(item.id) ||
                    String(item.id).split("::", 1)[0];

                if (!(this.kernel.allowedModuleIds || []).includes(ownerId)) {
                    this.nextScannerIndex++;
                    continue;
                }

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

                    if (
                        !this.scanPaused &&
                        (this.kernel.allowedModuleIds || []).includes(ownerId)
                    ) {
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
                    const ModuleClass = manager.get(component.runtimeId);
                    if (!ModuleClass) continue;

                    let scopes = [];
                    try {
                        scopes = await manager.getModuleScopes(
                            component.runtimeId,
                            ModuleClass
                        );
                    } catch (error) {
                        console.warn(
                            "[Anonymous Inspector] Could not resolve refresh scopes:",
                            component.id,
                            error
                        );
                    }

                    const legacyId = manager.getComponentRuntimeId(
                        descriptorId,
                        component.id.replace(/_Scanner$/, "_Viewer")
                    );

                    for (const item of scopes) {
                        await clearModuleScope(component.runtimeId, item.scope);
                        if (legacyId !== component.runtimeId) {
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
