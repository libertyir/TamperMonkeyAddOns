
(function (root) {
    "use strict";

    class ServiceFactory {
        constructor(kernel) {
            if (!kernel) {
                throw new Error(
                    "ServiceFactory requires a Kernel instance."
                );
            }

            this.kernel = kernel;
        }

        create() {
            const kernel = this.kernel;
            const GM = kernel.GM;

            let moduleManager;
            let settingsManager;
            let uiManager;

            const Application =
                root.AnonymousInspectorApplication;

            const FrameworkFactory =
                root.AnonymousInspectorFrameworkFactory;

            if (
                typeof Application !== "function" ||
                typeof FrameworkFactory !== "function"
            ) {
                throw new Error(
                    "Application or FrameworkFactory is unavailable."
                );
            }

            kernel.application = new Application({
                version: kernel.version
            });

            // --------------------------------------------------
            // STORAGE
            // --------------------------------------------------

            const GMAdapterClass = root.AnonymousInspectorGMStorageAdapter;
            const WebAPIAdapterClass = root.AnonymousInspectorWebAPIStorageAdapter;
            let WebSocketAdapterClass = root.AnonymousInspectorWebSocketStorageAdapter;

            if (typeof GMAdapterClass !== "function" || typeof WebAPIAdapterClass !== "function") {
                throw new Error("GM and WebAPI storage adapters are required.");
            }

            // Optional assets are cached by AssetManager but are not evaluated
            // automatically. Load the WebSocket adapter explicitly before use.
            if (typeof WebSocketAdapterClass !== "function") {
                const assetId = "Storage_WebSocketStorageAdapter";
                const source = kernel.assetManager?.getTextById(assetId);
                if (typeof source === "string" && source.trim()) {
                    try {
                        new Function(source + "\n//# sourceURL=asset://" + assetId)();
                        WebSocketAdapterClass = root.AnonymousInspectorWebSocketStorageAdapter;
                    } catch (error) {
                        root.AnonymousInspectorDiagnostics?.log(
                            "warn",
                            "ServiceFactory",
                            "websocket-adapter-load-failed",
                            { message: error?.message || String(error) }
                        );
                    }
                }
            }

            kernel.gmStorageAdapter = new GMAdapterClass({ gm: kernel.gm });
            kernel.webAPIStorageAdapter = new WebAPIAdapterClass({ gm: kernel.gm });
            kernel.storageAdapter = kernel.gmStorageAdapter;
            kernel.storageManager = new root.AnonymousInspectorStorageManager({ defaultAdapter: "gm" });
            kernel.storageManager.registerAdapter("gm", kernel.gmStorageAdapter);
            kernel.storageManager.registerAdapter("webapi", kernel.webAPIStorageAdapter);

            kernel.webSocketStorageAdapter = typeof WebSocketAdapterClass === "function"
                ? new WebSocketAdapterClass({ gm: kernel.gm, connectTimeout: 5000 })
                : null;
            if (kernel.webSocketStorageAdapter) {
                kernel.storageManager.registerAdapter("websocket", kernel.webSocketStorageAdapter);
            }
            if(typeof root.AnonymousInspectorDataManager!=="function")throw new Error("DataManager is unavailable.");
            kernel.dataManager=new root.AnonymousInspectorDataManager(kernel.storageManager);
            if(typeof root.AnonymousInspectorGMUsageMonitor!=="function")throw new Error("GMUsageMonitor is unavailable.");
            kernel.gmUsageMonitor=new root.AnonymousInspectorGMUsageMonitor({gm:kernel.gm});

            // --------------------------------------------------
            // CRYPTO
            // --------------------------------------------------

            kernel.cryptoManager =
                new root.AnonymousInspectorCryptoManager({gm:kernel.gm});

            // --------------------------------------------------
            // SITE MANAGER
            // --------------------------------------------------

            kernel.siteManager =
                new root.AnonymousInspectorSiteManager({gm:kernel.gm});

            // --------------------------------------------------
            // --------------------------------------------------
            // LAZY DATA REPOSITORY AND MODULE REQUEST ENGINE
            // --------------------------------------------------

            const loadAssetComponent = (assetId, globalName) => {
                if (typeof root[globalName] === "function") return root[globalName];
                const source = kernel.assetManager.getTextById(assetId);
                if (typeof source !== "string" || !source.trim()) {
                    throw new Error("Asset is not cached: " + assetId);
                }
                new Function(source + "\n//# sourceURL=asset://" + assetId)();
                if (typeof root[globalName] !== "function") {
                    throw new Error("Asset did not register component: " + globalName);
                }
                return root[globalName];
            };
            const loadCoreComponent = loadAssetComponent;

            kernel.siteIntelligenceServiceInstance = null;
            kernel.ensureSiteIntelligenceService = () => {
                if (kernel.siteIntelligenceServiceInstance) return kernel.siteIntelligenceServiceInstance;
                loadAssetComponent(
                    "Core_SiteIntelligence_ResourceRepository",
                    "AnonymousInspectorResourceRepository"
                );
                const ServiceClass = loadAssetComponent(
                    "Core_SiteIntelligence_SiteIntelligenceService",
                    "AnonymousInspectorSiteIntelligenceService"
                );
                kernel.siteIntelligenceServiceInstance = new ServiceClass({
                    storage: kernel.storageManager
                });
                return kernel.siteIntelligenceServiceInstance;
            };

            kernel.initializeSiteIntelligenceService = async () => {
                const service = kernel.ensureSiteIntelligenceService();
                await service.initialize();
                return service;
            };

            kernel.siteIntelligenceService = new Proxy({}, {
                get: (_target, property) => {
                    if (property === "getStatus") {
                        return () => kernel.siteIntelligenceServiceInstance
                            ? kernel.siteIntelligenceServiceInstance.getStatus()
                            : { initialized: false, destroyed: false, resources: 0 };
                    }
                    if (property === "getResourceReference") {
                        return url => {
                            const service = kernel.siteIntelligenceServiceInstance;
                            return service?.initialized ? service.getResourceReference(url) : null;
                        };
                    }
                    if (property === "getAllResourceReferences") {
                        return () => {
                            const service = kernel.siteIntelligenceServiceInstance;
                            return service?.initialized ? service.getAllResourceReferences() : [];
                        };
                    }
                    if (property === "on" || property === "off") {
                        return (...args) => kernel.ensureSiteIntelligenceService()[property](...args);
                    }
                    return (...args) =>
                        kernel.initializeSiteIntelligenceService().then(service => {
                            const method = service[property];
                            if (typeof method !== "function") {
                                throw new Error("Unknown SiteIntelligence repository method: " + String(property));
                            }
                            return method.apply(service, args);
                        });
                }
            });

            // The request engine belongs to the module layer. It is loaded
            // only when a running module explicitly performs a request.
            kernel.resourceScannerInstance = null;
            kernel.resourceScannerReady = null;
            kernel.ensureResourceScanner = async () => {
                if (kernel.resourceScannerInstance) return kernel.resourceScannerInstance;
                if (kernel.resourceScannerReady) return kernel.resourceScannerReady;
                kernel.resourceScannerReady = (async () => {
                    const service = await kernel.initializeSiteIntelligenceService();
                    const ScannerClass = loadAssetComponent(
                        "Modules_File_Modules_Shared_ResourceScanner",
                        "AnonymousInspectorModuleResourceScanner"
                    );
                    const scanner = new ScannerClass({
                        repository: service.repository,
                        gm: GM.api
                    });
                    scanner.initialize();
                    const DialogClass = loadAssetComponent(
                        "Modules_File_Modules_Shared_ResourceScannerDialog",
                        "AnonymousInspectorResourceScannerDialog"
                    );
                    kernel.resourceScannerDialog = new DialogClass();
                    kernel.resourceScannerDialog.initialize(scanner);
                    kernel.resourceScannerInstance = scanner;
                    return scanner;
                })();
                try {
                    return await kernel.resourceScannerReady;
                } finally {
                    kernel.resourceScannerReady = null;
                }
            };

            // Synchronization is intentionally deferred.

            // FRAMEWORK
            // --------------------------------------------------

            kernel.frameworkFactory = new FrameworkFactory({
                version: kernel.version,

                registerModule: (id, ModuleClass) =>
                    moduleManager.register(id, ModuleClass),

                registerModuleDescriptor: (id, descriptor) =>
                    moduleManager.registerDescriptor(id, descriptor),

                getAssetText: (moduleId, componentId) =>
                    moduleManager.getAssetText(moduleId, componentId),

                getAssetTextById: assetId => {
                    const metadata = kernel.assetManager.getAssetMetadata(assetId);
                    if (!metadata) throw new Error("Unknown Asset ID: " + assetId);
                    if (metadata.moduleId && !moduleManager.allowedModuleIds.has(metadata.moduleId)) {
                        throw new Error("Asset owner module is not enabled: " + metadata.moduleId);
                    }
                    if (!metadata.moduleId && metadata.role !== "external") {
                        throw new Error("Direct Asset ID access is restricted to declared external dependencies.");
                    }
                    const source = kernel.assetManager.getTextById(assetId);
                    if (typeof source !== "string") throw new Error("Asset is not cached: " + assetId);
                    return source;
                },

                getAssetDataById: assetId => {
                    const metadata = kernel.assetManager.getAssetMetadata(assetId);
                    if (!metadata) throw new Error("Unknown Asset ID: " + assetId);
                    if (metadata.moduleId && !moduleManager.allowedModuleIds.has(metadata.moduleId)) {
                        throw new Error("Asset owner module is not enabled: " + metadata.moduleId);
                    }
                    if (!metadata.moduleId && metadata.role !== "external") {
                        throw new Error("Direct Asset ID access is restricted to declared external dependencies.");
                    }
                    const data = kernel.assetManager.getDataById(assetId);
                    if (data === null) throw new Error("Asset is not cached: " + assetId);
                    return data;
                },

                getAssetVersionReport: () => kernel.assetManager.getVersionReport(),

                registerModuleProvider: (id, ProviderClass) =>
                    moduleManager.registerProvider(id, ProviderClass),

                scannerStart: (id, context, ownerModuleId) =>
                    moduleManager.startScanner(
                        ownerModuleId ? moduleManager.getComponentRuntimeId(ownerModuleId, id) : id,
                        context
                    ),

                scannerStop: (id, ownerModuleId) =>
                    moduleManager.stopScanner(ownerModuleId ? moduleManager.getComponentRuntimeId(ownerModuleId, id) : id),

                scannerGetStatus: (id, ownerModuleId) =>
                    moduleManager.getScannerStatus(ownerModuleId ? moduleManager.getComponentRuntimeId(ownerModuleId, id) : id),

                providerGet: (id, ownerModuleId) =>
                    moduleManager.getProvider(id, ownerModuleId),

                registerSettings: (id, SettingsClass) =>
                    settingsManager.register(id, SettingsClass),

                viewerGetAll: () => kernel.viewerRegistry.getAll(),
                viewerFind: resource => kernel.viewerRegistry.find(resource),
                viewerGet: id => kernel.viewerRegistry.get(id),
                viewerIsAvailable: id => kernel.viewerRegistry.isAvailable(id),
                viewerOpen: (id, context) => kernel.viewerHost.open(id, context),
                viewerClose: () => kernel.viewerHost.close(),
                viewerGetCurrent: () => kernel.viewerHost.getCurrent(),

                requestText: url =>
                    kernel.requestText(url),

                requestArrayBuffer: url =>
                    kernel.requestArrayBuffer(url),

                createElement: (tag, attributes, children) =>
                    kernel.createElement(
                        tag,
                        attributes,
                        children
                    ),

                getCurrentDirectory: () =>
                    kernel.getCurrentDirectory(),

                copy: value => kernel.copy(value),
                open: url => kernel.open(url),

                // TAMPERMONKEY STORAGE API

                gmGetValue: (key, fallback) => GM.getValue(key, fallback),
                gmSetValue: (key, value) => GM.setValue(key, value),
                gmDeleteValue: key => GM.deleteValue(key),
                gmListValues: () => GM.listValues(),

                // CRYPTO API

                getEncryptionKey: () =>
                    kernel.cryptoManager.getKey(),

                getCryptoAlgorithm: () =>
                    kernel.cryptoManager.getAlgorithm(),

                getCryptoStatus: () =>
                    kernel.cryptoManager.getStatus(),

                encrypt: data =>
                    kernel.cryptoManager.encrypt(data),

                decrypt: payload =>
                    kernel.cryptoManager.decrypt(payload),

                // STORAGE API

                storageGet: (store, key) =>
                    kernel.storageManager.get(store, key),

                storagePut: (store, key, value) =>
                    kernel.storageManager.put(
                        store,
                        key,
                        value
                    ),

                storageDelete: (store, key) =>
                    kernel.storageManager.delete(store, key),

                storageGetAll: store =>
                    kernel.storageManager.getAll(store),

                storageBatch: operations =>
                    kernel.storageManager.batch(operations),

                storageClear: store =>
                    kernel.storageManager.clear(store),

                storageOnChange: callback =>
                    kernel.storageManager.onChange(callback),

                // WEBSITE STORAGE

                storageGetWebsite: guid =>
                    kernel.storageManager.getWebsite(guid),

                storageSaveWebsite: website =>
                    kernel.storageManager.saveWebsite(website),

                storageUpsertWebsite: website =>
                    kernel.storageManager.upsertWebsite(website),

                storageDeleteWebsite: guid =>
                    kernel.storageManager.deleteWebsite(guid),

                storageGetAllWebsites: () =>
                    kernel.storageManager.getAllWebsites(),

                // RESULT STORAGE

                storageGetResult: guid =>
                    kernel.storageManager.getResult(guid),

                storageSaveResult: result =>
                    kernel.storageManager.saveResult(result),

                storageDeleteResult: guid =>
                    kernel.storageManager.deleteResult(guid),

                storageGetAllResults: () =>
                    kernel.storageManager.getAllResults(),

                // EXECUTION STORAGE

                storageGetExecution: guid =>
                    kernel.storageManager.getExecution(guid),

                storageSaveExecution: record =>
                    kernel.storageManager.saveExecution(record),

                storageDeleteExecution: guid =>
                    kernel.storageManager.deleteExecution(guid),

                storageGetAllExecutions: () =>
                    kernel.storageManager.getAllExecutions(),

                storageGetExecutionsByModule: moduleId =>
                    kernel.storageManager.getExecutionsByModule(
                        moduleId
                    ),

                // METADATA STORAGE

                storageGetMetadata: key =>
                    kernel.storageManager.getMetadata(key),

                storageSaveMetadata: (key, value) =>
                    kernel.storageManager.saveMetadata(
                        key,
                        value
                    ),

                storageDeleteMetadata: key =>
                    kernel.storageManager.deleteMetadata(key),

                // IMPORT / EXPORT

                storageExportAll: () =>
                    kernel.storageManager.exportAll(),

                storageImportAll: (payload, options) =>
                    kernel.storageManager.importAll(
                        payload,
                        options
                    ),

                storageGetStatus: () =>
                    kernel.storageManager.getStatus(),

                storageGetGMUsage:()=>kernel.gmUsageMonitor.measure(),
                dataGet:(c,k)=>kernel.dataManager.get(c,k),dataSave:(c,r,k)=>kernel.dataManager.save(c,r,k),
                dataDelete:(c,k)=>kernel.dataManager.delete(c,k),dataGetAll:c=>kernel.dataManager.getAll(c),
                dataQuery:(c,f)=>kernel.dataManager.query(c,f),dataGetStatus:()=>kernel.dataManager.getStatus(),
                dataTestWebAPI:async(config,options={})=>{const adapter=new root.AnonymousInspectorWebAPIStorageAdapter({gm:kernel.gm});try{await adapter.initialize(config);return options.benchmark?await adapter.runBenchmark(options):await adapter.testConnection();}finally{await adapter.destroy();}},

                // CONFIGURATION

                getConfig: () => kernel.getConfig(),

                setConfig: updates =>
                    kernel.setConfig(updates),

                getSitesConfig: () =>
                    kernel.siteManager.getAll(),

                setSitesConfig: sites =>
                    kernel.siteManager.setAll(sites),

                getConfiguredModules: () =>
                    kernel.getConfiguredModules(),

                setModuleEnabled: (id, enabled) =>
                    kernel.setModuleEnabled(id, enabled),

                setAllModulesEnabled: enabled =>
                    kernel.setAllModulesEnabled(enabled),

                getModuleTTL: async id => {
                    const ModuleClass = moduleManager.get(id);

                    if (!ModuleClass) {
                        return moduleManager.defaultTTL;
                    }

                    return moduleManager.getEffectiveTTL(
                        id,
                        ModuleClass
                    );
                },

                setModuleTTL: (id, ttl) =>
                    moduleManager.setModuleTTL(id, ttl),

                // SITE INTELLIGENCE: RESOURCE REPOSITORY ONLY

                siteIntelligenceRegisterResource: (url, options) =>
                    kernel.siteIntelligenceService.registerResource(url, options),
                siteIntelligenceRegisterResources: (resources, options) =>
                    kernel.siteIntelligenceService.registerResources(resources, options),
                siteIntelligenceUpsertResource: (url, updates) =>
                    kernel.siteIntelligenceService.upsertResource(url, updates),
                siteIntelligenceRemoveResource: url =>
                    kernel.siteIntelligenceService.removeResource(url),
                siteIntelligenceGetResource: url =>
                    kernel.siteIntelligenceService.getResource(url),
                siteIntelligenceGetAllResources: () =>
                    kernel.siteIntelligenceService.getAllResources(),
                siteIntelligenceHasResource: url =>
                    kernel.siteIntelligenceService.hasResource(url),
                siteIntelligenceIsResourceFresh: (url, ttl) =>
                    kernel.siteIntelligenceService.isResourceFresh(url, ttl),
                siteIntelligenceGetResourceReference: url =>
                    kernel.siteIntelligenceService.getResourceReference(url),
                siteIntelligenceGetAllResourceReferences: () =>
                    kernel.siteIntelligenceService.getAllResourceReferences(),
                siteIntelligenceGetResourcesByStatus: status =>
                    kernel.siteIntelligenceService.getResourcesByStatus(status),
                siteIntelligenceGetResourcesBySource: source =>
                    kernel.siteIntelligenceService.getResourcesBySource(source),
                siteIntelligenceGetStatistics: () =>
                    kernel.siteIntelligenceService.getStatistics(),
                siteIntelligenceGetStatus: () =>
                    kernel.siteIntelligenceService.getStatus(),
                siteIntelligenceOn: (event, callback) =>
                    kernel.siteIntelligenceService.on(event, callback),
                siteIntelligenceOff: (event, callback) =>
                    kernel.siteIntelligenceService.off(event, callback),

                // MODULE-LAYER RESOURCE REQUEST ENGINE

                resourceScannerScan: (url, options) =>
                    kernel.ensureResourceScanner().then(scanner => scanner.scan(url, options)),
                resourceScannerScanMany: (urls, options) =>
                    kernel.ensureResourceScanner().then(scanner => scanner.scanMany(urls, options)),
                resourceScannerFetch: (url, options) =>
                    kernel.ensureResourceScanner().then(scanner => scanner.fetch(url, options)),
                resourceScannerRequestRaw: (url, options) =>
                    kernel.ensureResourceScanner().then(scanner => scanner.requestRaw(url, options)),
                resourceScannerPublishContent: (url, content, metadata) =>
                    kernel.ensureResourceScanner().then(scanner => scanner.publishContent(url, content, metadata)),
                resourceScannerWithActive: callback =>
                    kernel.ensureResourceScanner().then(scanner => scanner.withActive(callback)),
                resourceScannerPause: () =>
                    kernel.resourceScannerInstance?.pause() || false,
                resourceScannerResume: () =>
                    kernel.resourceScannerInstance?.resume() || false,
                resourceScannerGetStatus: () =>
                    kernel.resourceScannerInstance?.getStatus() || {
                        initialized: false, paused: false, processing: false,
                        activeTasks: [], queuedTasks: [], recentTasks: []
                    },
                resourceScannerOn: (event, callback) =>
                    kernel.ensureResourceScanner().then(scanner => scanner.on(event, callback)),
                resourceScannerOff: (event, callback) =>
                    kernel.resourceScannerInstance?.off(event, callback) || false,

                // UI

                openSettings: () => {
                    if (uiManager) {
                        uiManager.openSettings();
                    }
                },

                closeSettings: () => {
                    if (uiManager) {
                        uiManager.closePanel();
                    }
                }
            });

            kernel.Framework =
                kernel.frameworkFactory.create();

            // Synchronization is intentionally deferred; no queue is initialized.

            // --------------------------------------------------
            // MODULE MANAGER
            // --------------------------------------------------

            moduleManager =
                new root.AnonymousInspectorModuleManager({
                    assetManager: kernel.assetManager,
                    Framework: kernel.Framework,
                    BaseModule: kernel.Framework.BaseModule,
                    gm: GM.api
                });

            // --------------------------------------------------
            // VIEWER INFRASTRUCTURE
            // --------------------------------------------------

            kernel.viewerRegistry =
                new root.AnonymousInspectorViewerRegistry({
                    moduleManager
                });

            kernel.viewerHost =
                new root.AnonymousInspectorViewerHost({
                    registry: kernel.viewerRegistry,
                    moduleManager
                });

            // --------------------------------------------------
            // SETTINGS MANAGER
            // --------------------------------------------------

            settingsManager =
                new root.AnonymousInspectorSettingsManager({
                    assetManager: kernel.assetManager,
                    Framework: kernel.Framework,
                    BaseSettings: kernel.Framework.BaseSettings,
                    gm: GM.api,

                    onRefresh: () => {
                        if (uiManager) {
                            uiManager.refreshMenu();
                        }
                    }
                });

            // --------------------------------------------------
            // UI MANAGER
            // --------------------------------------------------

            uiManager =
                new root.AnonymousInspectorUIManager({
                    version: kernel.version,

                    createElement: (tag, attributes, children) =>
                        kernel.createElement(
                            tag,
                            attributes,
                            children
                        ),

                    onOpenSettings: () =>
                        uiManager.openSettings(),

                    getModules: () => {
                        const active = moduleManager.getActiveInstances().filter(
                            instance => instance.constructor.showInMenu !== false
                        );
                        const lazyViewers = kernel.moduleRunner?.getMenuEntries?.() || [];
                        const seen = new Set(active.map(instance => instance.constructor.id));
                        return [
                            ...active,
                            ...lazyViewers.filter(entry => !seen.has(entry.id))
                        ];
                    },

                    onCloseModule: () => kernel.viewerHost?.close(),

                    getSettings: () =>
                        settingsManager.getActiveInstances(),

                    getSettingsStatus: () =>
                        settingsManager.getStatus(),

                    onPlayScan: () =>
                        kernel.moduleRunner.playScan(),

                    onStopScan: () =>
                        kernel.moduleRunner.stopScan(),

                    onRefreshScan: () =>
                        kernel.moduleRunner.refreshScan(),

                    getScanStatus: () =>
                        kernel.moduleRunner.getScanStatus()
                });

            kernel.moduleManager = moduleManager;
            kernel.settingsManager = settingsManager;
            kernel.uiManager = uiManager;

            // --------------------------------------------------
            // SERVICES
            // --------------------------------------------------

            kernel.services = {
                application: kernel.application,
                frameworkFactory: kernel.frameworkFactory,
                Framework: kernel.Framework,
                moduleManager,
                viewerRegistry: kernel.viewerRegistry,
                viewerHost: kernel.viewerHost,
                settingsManager,
                siteManager: kernel.siteManager,
                cryptoManager: kernel.cryptoManager,
                storageManager: kernel.storageManager,
                storageAdapter: kernel.storageAdapter,
                siteIntelligenceService:
                    kernel.siteIntelligenceService,
                uiManager
            };

            return kernel.services;
        }
    }

    root.AnonymousInspectorServiceFactory = ServiceFactory;

})(globalThis);
