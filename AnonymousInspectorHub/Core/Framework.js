
(function (root) {
    "use strict";

    class FrameworkFactory {
        constructor(options = {}) {
            this.version = options.version || "1.5.0";
            this.options = options;

            this.framework = null;
            this.BaseModule = this.createBaseModule();
            this.BaseProvider = this.createBaseProvider();
            this.BaseSettings = this.createBaseSettings();
        }

        // --------------------------------------------------
        // BASE MODULE
        // --------------------------------------------------

        createBaseModule() {
            return class BaseModule {
                constructor() {
                    this.available = false;
                    this.error = null;
                }

                static get scanPolicy() {
                    return {
                        scope: "origin-root",
                        defaultTTL: "7d"
                    };
                }

                static getMetadata() {
                    return {
                        id: this.id,
                        title: this.title,
                        description: this.description,
                        icon: this.icon
                    };
                }

                getMetadata() {
                    return this.constructor.getMetadata();
                }

                async init() {
                    throw new Error("Module must implement init()");
                }

                render() {
                    throw new Error("Module must implement render()");
                }

                getResult() {
                    return null;
                }

                destroy() { }
            };
        }

        createBaseProvider() {
            return class BaseProvider {
                async shouldScan(context = {}) {
                    if (context.force === true) {
                        return true;
                    }

                    const record = context.cachedRecord;
                    const { scannerId, scope, ttl, ttlMilliseconds } = context;

                    if (
                        !record ||
                        record.moduleId !== scannerId ||
                        record.scope !== scope ||
                        record.schemaVersion !== 1
                    ) {
                        return true;
                    }

                    if (
                        record.unavailable !== true &&
                        (
                            !record.data ||
                            typeof record.data !== "object" ||
                            record.data.directoryUrl !== scope
                        )
                    ) {
                        return true;
                    }

                    if (ttl === "always") {
                        return true;
                    }

                    if (ttl === "permanent") {
                        return false;
                    }

                    const createdAt = Date.parse(
                        record.createdAt ||
                        record.data?.scannedAt ||
                        ""
                    );

                    if (!Number.isFinite(createdAt)) {
                        return true;
                    }

                    return Date.now() >= createdAt + ttlMilliseconds;
                }
            };
        }

        // --------------------------------------------------
        // BASE SETTINGS
        // --------------------------------------------------

        createBaseSettings() {
            const factory = this;

            return class BaseSettings {
                constructor() {
                    this.available = true;
                    this.error = null;
                }

                static getMetadata() {
                    return {
                        id: this.id,
                        title: this.title,
                        description: this.description,
                        icon: this.icon
                    };
                }

                getMetadata() {
                    return this.constructor.getMetadata();
                }

                async init() {
                    this.available = true;
                }

                createElement(tag, attributes = {}, children = []) {
                    return factory.requireFramework().createElement(
                        tag,
                        attributes,
                        children
                    );
                }

                render() {
                    throw new Error(
                        "Settings module must implement render()"
                    );
                }

                destroy() { }
            };
        }

        // --------------------------------------------------
        // INTERNAL HELPERS
        // --------------------------------------------------

        requireFramework() {
            if (!this.framework) {
                throw new Error(
                    "Framework has not been initialized."
                );
            }

            return this.framework;
        }

        requireFunction(name) {
            const fn = this.options[name];

            if (typeof fn !== "function") {
                throw new Error(
                    "Framework service is unavailable: " + name
                );
            }

            return fn;
        }

        invoke(name, args) {
            return this.requireFunction(name)(...args);
        }

        // --------------------------------------------------
        // CRYPTO API
        // --------------------------------------------------

        createCryptoAPI() {
            const factory = this;

            return Object.freeze({
                getKey() {
                    return factory.invoke(
                        "getEncryptionKey",
                        []
                    );
                },

                getAlgorithm() {
                    return factory.invoke(
                        "getCryptoAlgorithm",
                        []
                    );
                },

                getStatus() {
                    return factory.invoke(
                        "getCryptoStatus",
                        []
                    );
                },

                encrypt(data) {
                    return factory.invoke(
                        "encrypt",
                        [data]
                    );
                },

                decrypt(payload) {
                    return factory.invoke(
                        "decrypt",
                        [payload]
                    );
                }
            });
        }

        // --------------------------------------------------
        // STORAGE API
        // --------------------------------------------------

        createStorageAPI() {
            const factory = this;

            return Object.freeze({
                // Generic operations

                get(store, key) {
                    return factory.invoke(
                        "storageGet",
                        [store, key]
                    );
                },

                put(store, key, value) {
                    return factory.invoke(
                        "storagePut",
                        [store, key, value]
                    );
                },

                delete(store, key) {
                    return factory.invoke(
                        "storageDelete",
                        [store, key]
                    );
                },

                getAll(store) {
                    return factory.invoke(
                        "storageGetAll",
                        [store]
                    );
                },

                clear(store) {
                    return factory.invoke(
                        "storageClear",
                        [store]
                    );
                },

                onChange(callback) {
                    return factory.invoke("storageOnChange", [callback]);
                },

                // Website operations

                getWebsite(guid) {
                    return factory.invoke(
                        "storageGetWebsite",
                        [guid]
                    );
                },

                saveWebsite(website) {
                    return factory.invoke(
                        "storageSaveWebsite",
                        [website]
                    );
                },

                upsertWebsite(website) {
                    return factory.invoke(
                        "storageUpsertWebsite",
                        [website]
                    );
                },

                deleteWebsite(guid) {
                    return factory.invoke(
                        "storageDeleteWebsite",
                        [guid]
                    );
                },

                getAllWebsites() {
                    return factory.invoke(
                        "storageGetAllWebsites",
                        []
                    );
                },

                // Result operations

                getResult(resultGuid) {
                    return factory.invoke(
                        "storageGetResult",
                        [resultGuid]
                    );
                },

                saveResult(result) {
                    return factory.invoke(
                        "storageSaveResult",
                        [result]
                    );
                },

                deleteResult(resultGuid) {
                    return factory.invoke(
                        "storageDeleteResult",
                        [resultGuid]
                    );
                },

                getAllResults() {
                    return factory.invoke(
                        "storageGetAllResults",
                        []
                    );
                },

                // Execution operations

                getExecution(guid) {
                    return factory.invoke(
                        "storageGetExecution",
                        [guid]
                    );
                },

                saveExecution(record) {
                    return factory.invoke(
                        "storageSaveExecution",
                        [record]
                    );
                },

                deleteExecution(guid) {
                    return factory.invoke(
                        "storageDeleteExecution",
                        [guid]
                    );
                },

                getAllExecutions() {
                    return factory.invoke(
                        "storageGetAllExecutions",
                        []
                    );
                },

                getExecutionsByModule(moduleId) {
                    return factory.invoke(
                        "storageGetExecutionsByModule",
                        [moduleId]
                    );
                },

                // Metadata operations

                getMetadata(key) {
                    return factory.invoke(
                        "storageGetMetadata",
                        [key]
                    );
                },

                saveMetadata(key, value) {
                    return factory.invoke(
                        "storageSaveMetadata",
                        [key, value]
                    );
                },

                deleteMetadata(key) {
                    return factory.invoke(
                        "storageDeleteMetadata",
                        [key]
                    );
                },

                // Import / Export

                exportAll() {
                    return factory.invoke(
                        "storageExportAll",
                        []
                    );
                },

                importAll(payload, options = {}) {
                    return factory.invoke(
                        "storageImportAll",
                        [payload, options]
                    );
                },

                // Status

                getStatus() {
                    return factory.invoke(
                        "storageGetStatus",
                        []
                    );
                }
            });
        }

        // --------------------------------------------------
        // SITE INTELLIGENCE API
        // --------------------------------------------------

        createSiteIntelligenceAPI() {
            const factory = this;

            return Object.freeze({

                // Resource discovery

                discover(url, options = {}) {
                    return factory.invoke(
                        "siteIntelligenceDiscover",
                        [url, options]
                    );
                },

                discoverMany(urls, options = {}) {
                    return factory.invoke(
                        "siteIntelligenceDiscoverMany",
                        [urls, options]
                    );
                },

                // Resource content observation
                publishContent(url, content, metadata = {}) {
                    return factory.invoke(
                        "siteIntelligencePublishContent",
                        [url, content, metadata]
                    );
                },

                // Resource scanning

                scan(url, options = {}) {
                    return factory.invoke(
                        "siteIntelligenceScan",
                        [url, options]
                    );
                },

                requestRaw(url, options = {}) {
                    return factory.invoke(
                        "siteIntelligenceRequestRaw",
                        [url, options]
                    );
                },

                async fetch(url, requestOptions = {}) {
                    const method = String(requestOptions.method || "GET").toUpperCase();
                    if (method !== "GET") {
                        throw new Error("Site Intelligence module requests must use GET.");
                    }
                    const scanOptions = {
                        needContent: true,
                        validateContent: true,
                        source: "Module",
                        force: true
                    };
                    if (Number.isFinite(requestOptions.maxContentSize)) {
                        scanOptions.maxContentSize = Math.min(
                            2 * 1024 * 1024,
                            Math.max(1024, Math.floor(requestOptions.maxContentSize))
                        );
                    }

                    const result = await factory.invoke(
                        "siteIntelligenceScan",
                        [url, scanOptions]
                    );

                    const semanticStatus =
                        result.semanticStatus ||
                        result.record?.semanticStatus ||
                        "unknown";

                    let moduleValidationFailed = false;
                    if (
                        semanticStatus === "normal" &&
                        typeof requestOptions.moduleValidator === "function"
                    ) {
                        try {
                            moduleValidationFailed =
                                await requestOptions.moduleValidator({
                                    url: result.url || String(url),
                                    finalUrl: result.responseClassification?.finalUrl || result.url || String(url),
                                    status: result.status,
                                    contentType: result.contentType || result.record?.contentType || "",
                                    content: result.content || ""
                                }) === false;
                        } catch {
                            moduleValidationFailed = true;
                        }
                    }

                    let responseStatus = result.status || 0;
                    if (["not-found", "soft-404"].includes(semanticStatus)) {
                        responseStatus = 404;
                    } else if ([
                        "forbidden",
                        "soft-403",
                        "authentication-required"
                    ].includes(semanticStatus)) {
                        responseStatus = 403;
                    } else if (semanticStatus === "soft-redirect" || semanticStatus === "redirect") {
                        responseStatus = 302;
                    } else if (semanticStatus === "invalid-content" || moduleValidationFailed) {
                        responseStatus = 422;
                    }

                    const headers = { ...(result.record?.headers || {}) };
                    if (result.record?.contentType && !headers["content-type"]) {
                        headers["content-type"] = result.record.contentType;
                    }
                    if (result.record?.contentLength !== null &&
                        result.record?.contentLength !== undefined &&
                        !headers["content-length"]) {
                        headers["content-length"] = String(result.record.contentLength);
                    }

                    const body = result.content || "";
                    const headerBag = {
                        get(name) { return headers[String(name).toLowerCase()] ?? null; },
                        entries() { return Object.entries(headers)[Symbol.iterator](); },
                        forEach(callback) {
                            Object.entries(headers).forEach(([key, value]) => callback(value, key));
                        }
                    };
                    const ok = responseStatus >= 200 && responseStatus < 300;
                    return {
                        ok,
                        status: responseStatus,
                        statusText: ({
                            403: "Forbidden",
                            404: "Not Found",
                            302: "Found",
                            422: "Unprocessable Content"
                        })[responseStatus] || "",
                        url: result.responseClassification?.finalUrl || result.url || String(url),
                        redirected: Boolean(result.responseClassification?.redirected),
                        type: "basic",
                        headers: headerBag,
                        async text() { return body; },
                        async json() { return JSON.parse(body); },
                        async arrayBuffer() { return new TextEncoder().encode(body).buffer; },
                        async blob() { return new Blob([body], { type: headers["content-type"] || "" }); },
                        clone() { return this; }
                    };
                },

                scanMany(urls, options = {}) {
                    return factory.invoke(
                        "siteIntelligenceScanMany",
                        [urls, options]
                    );
                },

                scanForModule(moduleId, ModuleClass, url, options = {}) {
                    return factory.invoke(
                        "siteIntelligenceScanForModule",
                        [moduleId, ModuleClass, url, options]
                    );
                },

                // Direct Core resource repository access (single source of truth).

                getResourceReference(url) {
                    return factory.invoke("siteIntelligenceGetResourceReference", [url]);
                },

                getAllResourceReferences() {
                    return factory.invoke("siteIntelligenceGetAllResourceReferences", []);
                },

                upsertResource(url, updates = {}) {
                    return factory.invoke("siteIntelligenceUpsertResource", [url, updates]);
                },

                removeResource(url) {
                    return factory.invoke("siteIntelligenceRemoveResource", [url]);
                },

                // Resource access

                getResource(url) {
                    return factory.invoke(
                        "siteIntelligenceGetResource",
                        [url]
                    );
                },

                getAllResources() {
                    return factory.invoke(
                        "siteIntelligenceGetAllResources",
                        []
                    );
                },

                hasResource(url) {
                    return factory.invoke(
                        "siteIntelligenceHasResource",
                        [url]
                    );
                },

                isResourceFresh(url, ttl) {
                    return factory.invoke(
                        "siteIntelligenceIsResourceFresh",
                        [url, ttl]
                    );
                },

                // Site structure

                getStructure(options = {}) {
                    return factory.invoke(
                        "siteIntelligenceGetStructure",
                        [options]
                    );
                },

                getNode(path) {
                    return factory.invoke(
                        "siteIntelligenceGetNode",
                        [path]
                    );
                },

                getChildren(path) {
                    return factory.invoke(
                        "siteIntelligenceGetChildren",
                        [path]
                    );
                },

                getParent(path) {
                    return factory.invoke(
                        "siteIntelligenceGetParent",
                        [path]
                    );
                },

                getAncestors(path) {
                    return factory.invoke(
                        "siteIntelligenceGetAncestors",
                        [path]
                    );
                },

                // Resource filtering

                getResourcesByStatus(status) {
                    return factory.invoke(
                        "siteIntelligenceGetResourcesByStatus",
                        [status]
                    );
                },

                getResourcesBySource(source) {
                    return factory.invoke(
                        "siteIntelligenceGetResourcesBySource",
                        [source]
                    );
                },

                // Statistics and status

                getStatistics() {
                    return factory.invoke(
                        "siteIntelligenceGetStatistics",
                        []
                    );
                },

                getStatus() {
                    return factory.invoke(
                        "siteIntelligenceGetStatus",
                        []
                    );
                },

                // Events

                on(event, callback) {
                    return factory.invoke(
                        "siteIntelligenceOn",
                        [event, callback]
                    );
                },

                off(event, callback) {
                    return factory.invoke(
                        "siteIntelligenceOff",
                        [event, callback]
                    );
                }
            });
        }

        // --------------------------------------------------
        // MODULE SCAN POLICY
        // --------------------------------------------------

        async getModuleScanPolicy(id, ModuleClass) {
            const validTTLs = [
                "always",
                "1h",
                "6h",
                "12h",
                "1d",
                "3d",
                "7d",
                "30d",
                "90d",
                "permanent"
            ];

            const declared =
                ModuleClass &&
                ModuleClass.scanPolicy &&
                typeof ModuleClass.scanPolicy === "object"
                    ? ModuleClass.scanPolicy
                    : {};

            const scope = [
                "origin-root",
                "directory"
            ].includes(declared.scope)
                ? declared.scope
                : "origin-root";

            const defaultTTL = validTTLs.includes(
                declared.defaultTTL
            )
                ? declared.defaultTTL
                : "7d";

            let settings = {};

            try {
                settings = await this.framework.Storage.getMetadata(
                    "module-settings:" + id
                ) || {};
            } catch (error) {
                console.error(
                    "[Anonymous Inspector] Module settings read failed:",
                    id,
                    error
                );
            }

            const ttl = Object.prototype.hasOwnProperty.call(
                settings,
                "ttl"
            ) && validTTLs.includes(settings.ttl)
                ? settings.ttl
                : defaultTTL;

            return {
                scope,
                defaultTTL,
                ttl
            };
        }

        // --------------------------------------------------
        // VIEWER API
        // --------------------------------------------------

        createViewerAPI() {
            const factory = this;

            return Object.freeze({
                getAll() {
                    return factory.invoke("viewerGetAll", []);
                },

                find(resource) {
                    return factory.invoke("viewerFind", [resource]);
                },

                get(id) {
                    return factory.invoke("viewerGet", [id]);
                },

                isAvailable(id) {
                    return factory.invoke("viewerIsAvailable", [id]);
                },

                open(id, context = {}) {
                    return factory.invoke("viewerOpen", [id, context]);
                },

                close() {
                    return factory.invoke("viewerClose", []);
                },

                getCurrent() {
                    return factory.invoke("viewerGetCurrent", []);
                }
            });
        }

        // --------------------------------------------------
        // FRAMEWORK CREATION
        // --------------------------------------------------

        create() {
            if (this.framework) {
                return this.framework;
            }

            const factory = this;

            const api = {
                version: this.version,

                GM: Object.freeze({
                    getValue(key, fallback) {
                        return factory.invoke("gmGetValue", [key, fallback]);
                    },
                    setValue(key, value) {
                        return factory.invoke("gmSetValue", [key, value]);
                    },
                    deleteValue(key) {
                        return factory.invoke("gmDeleteValue", [key]);
                    },
                    listValues() {
                        return factory.invoke("gmListValues", []);
                    }
                }),

                // Base classes
                BaseModule: this.BaseModule,
                BaseProvider: this.BaseProvider,
                BaseSettings: this.BaseSettings,

                // Module registration
                register(id, ModuleClass) {
                    return factory.invoke(
                        "registerModule",
                        [id, ModuleClass]
                    );
                },

                registerDescriptor(id, descriptor) {
                    return factory.invoke("registerModuleDescriptor", [id, descriptor]);
                },

                getAssetText(moduleId, componentId) {
                    return factory.invoke("getAssetText", [moduleId, componentId]);
                },

                getAssetTextById(assetId) {
                    return factory.invoke("getAssetTextById", [assetId]);
                },

                getAssetDataById(assetId) {
                    return factory.invoke("getAssetDataById", [assetId]);
                },

                getAssetVersionReport() {
                    return factory.invoke("getAssetVersionReport", []);
                },

                registerProvider(id, ProviderClass) {
                    return factory.invoke("registerModuleProvider", [id, ProviderClass]);
                },

                registerSettings(id, SettingsClass) {
                    return factory.invoke(
                        "registerSettings",
                        [id, SettingsClass]
                    );
                },

                // Network
                requestText(url) {
                    return factory.invoke(
                        "requestText",
                        [url]
                    );
                },

                requestArrayBuffer(url) {
                    return factory.invoke(
                        "requestArrayBuffer",
                        [url]
                    );
                },

                // Utilities
                createElement(tag, attributes = {}, children = []) {
                    return factory.invoke(
                        "createElement",
                        [tag, attributes, children]
                    );
                },

                getCurrentDirectory() {
                    return factory.invoke(
                        "getCurrentDirectory",
                        []
                    );
                },

                copy(text) {
                    return factory.invoke(
                        "copy",
                        [text]
                    );
                },

                open(url) {
                    return factory.invoke(
                        "open",
                        [url]
                    );
                },

                // General configuration
                getConfig() {
                    return factory.invoke(
                        "getConfig",
                        []
                    );
                },

                setConfig(updates) {
                    return factory.invoke(
                        "setConfig",
                        [updates]
                    );
                },

                // Site configuration
                getSitesConfig() {
                    return factory.invoke(
                        "getSitesConfig",
                        []
                    );
                },

                setSitesConfig(sites) {
                    return factory.invoke(
                        "setSitesConfig",
                        [sites]
                    );
                },

                // Configured modules
                getConfiguredModules() {
                    return factory.invoke(
                        "getConfiguredModules",
                        []
                    );
                },

                setModuleEnabled(id, enabled) {
                    return factory.invoke(
                        "setModuleEnabled",
                        [id, enabled]
                    );
                },

                setAllModulesEnabled(enabled) {
                    return factory.invoke(
                        "setAllModulesEnabled",
                        [enabled]
                    );
                },

                getModuleTTL(id) {
                    return factory.invoke(
                        "getModuleTTL",
                        [id]
                    );
                },

                setModuleTTL(id, ttl) {
                    return factory.invoke(
                        "setModuleTTL",
                        [id, ttl]
                    );
                },

                getModuleScanPolicy(id, ModuleClass) {
                    return factory.getModuleScanPolicy(
                        id,
                        ModuleClass
                    );
                },

                // Settings UI
                openSettings() {
                    return factory.invoke(
                        "openSettings",
                        []
                    );
                },

                closeSettings() {
                    return factory.invoke(
                        "closeSettings",
                        []
                    );
                },

                // Encryption services
                Crypto: factory.createCryptoAPI(),

                // Storage services
                Storage: factory.createStorageAPI(),

                // One-way client-to-server backup
                CloudSync: Object.freeze({
                    getStatus() { return factory.invoke("cloudSyncGetStatus", []); },
                    configure(config) { return factory.invoke("cloudSyncConfigure", [config]); },
                    testConnection() { return factory.invoke("cloudSyncTestConnection", []); },
                    syncNow() { return factory.invoke("cloudSyncRun", []); }
                }),

                // Site Intelligence service
                SiteIntelligence:
                    factory.createSiteIntelligenceAPI(),

                // Viewer and module component infrastructure
                Viewers: factory.createViewerAPI(),
                Scanners: Object.freeze({
                    start(id, context = {}, ownerModuleId = null) {
                        return factory.invoke("scannerStart", [id, context, ownerModuleId]);
                    },
                    stop(id, ownerModuleId = null) {
                        return factory.invoke("scannerStop", [id, ownerModuleId]);
                    },
                    getStatus(id, ownerModuleId = null) {
                        return factory.invoke("scannerGetStatus", [id, ownerModuleId]);
                    }
                }),
                Providers: Object.freeze({
                    get(id, ownerModuleId = null) {
                        return factory.invoke("providerGet", [id, ownerModuleId]);
                    }
                })
            };

            this.framework = Object.freeze(api);

            return this.framework;
        }
    }

    // --------------------------------------------------
    // GLOBAL EXPORT
    // --------------------------------------------------

    root.AnonymousInspectorFrameworkFactory = FrameworkFactory;

})(globalThis);
