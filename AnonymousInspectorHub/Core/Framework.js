
(function (root) {
    "use strict";

    const diagnosticState = root.__AIH_DIAGNOSTIC_STATE__ || (root.__AIH_DIAGNOSTIC_STATE__ = { level: "info", entries: [], debugEntries: [], maxEntries: 4000, maxDebugEntries: 250 });
    diagnosticState.entries = Array.isArray(diagnosticState.entries) ? diagnosticState.entries.filter(item => item?.level !== "debug") : [];
    diagnosticState.debugEntries = Array.isArray(diagnosticState.debugEntries) ? diagnosticState.debugEntries : [];
    diagnosticState.maxEntries = Number.isFinite(diagnosticState.maxEntries) ? diagnosticState.maxEntries : 4000;
    diagnosticState.maxDebugEntries = Number.isFinite(diagnosticState.maxDebugEntries) ? diagnosticState.maxDebugEntries : 250;
    const diagnosticLevels = { off: 0, error: 1, warn: 2, info: 3, debug: 4 };
    diagnosticState.level = diagnosticLevels[diagnosticState.level] === undefined ? "info" : diagnosticState.level;
    const redactDiagnostic = value => {
        if (typeof value === "string") return value.replace(/(authorization\s*[:=]\s*bearer\s+)[^\s,;]+/gi, "$1[REDACTED]").replace(/(password|passwd|token|secret|api[_-]?key)(\s*[:=]\s*)[^\s,;]+/gi, "$1$2[REDACTED]").replace(/https?:\/\/[^\s/@:]+:[^\s/@]+@/gi, "https://[REDACTED]@").replace(/([?&](?:access_token|token|api[_-]?key|password|secret|authorization|session|code)=)[^&#\s]*/gi, "$1[REDACTED]").slice(0, 2000);
        if (Array.isArray(value)) return value.slice(0, 30).map(redactDiagnostic);
        if (value && typeof value === "object") { const safe = {}; for (const [key, item] of Object.entries(value).slice(0, 40)) safe[key] = /token|password|secret|authorization|api.?key/i.test(key) ? "[REDACTED]" : redactDiagnostic(item); return safe; }
        return value;
    };
    const diagnostics = root.AnonymousInspectorDiagnostics || (root.AnonymousInspectorDiagnostics = {
        setLevel(level) { if (!Object.prototype.hasOwnProperty.call(diagnosticLevels, level)) throw new Error("Invalid diagnostic level: " + level); if (diagnosticState.level !== level && (level === "debug" || diagnosticState.level === "debug")) diagnosticState.debugEntries.length = 0; diagnosticState.level = level; return level; },
        getLevel() { return diagnosticState.level; },
        setEnabled(value) { return this.setLevel(value === true ? "debug" : "off"); },
        isEnabled() { return diagnosticState.level !== "off"; },
        log(level, scope, eventName, details = {}) {
            const severity = Object.prototype.hasOwnProperty.call(diagnosticLevels, level) ? level : "info";
            if (severity === "off" || diagnosticLevels[severity] > diagnosticLevels[diagnosticState.level]) return null;
            const entry = Object.freeze({ timestamp: new Date().toISOString(), level: severity, scope: String(scope || "core").slice(0, 80), event: String(eventName || "event").slice(0, 120), details: redactDiagnostic(details) });
            const target = severity === "debug" ? diagnosticState.debugEntries : diagnosticState.entries;
            target.push(entry);
            const limit = severity === "debug" ? diagnosticState.maxDebugEntries : diagnosticState.maxEntries;
            if (target.length > limit) target.splice(0, target.length - limit);
            try { root.dispatchEvent(new CustomEvent("aih:diagnostic", { detail: entry })); } catch (_) {}
            const method = severity === "error" ? "error" : severity === "warn" ? "warn" : severity === "info" ? "info" : "debug";
            if (typeof console !== "undefined" && typeof console[method] === "function") console[method]("[AIH][" + entry.scope + "] " + entry.event, entry.details);
            return entry;
        },
        snapshot(filter = {}) {
            const source = filter.level === "debug"
                ? diagnosticState.debugEntries
                : filter.includeDebug === true
                    ? [...diagnosticState.entries, ...diagnosticState.debugEntries]
                    : diagnosticState.entries;
            return source.filter(item => (!filter.scope || item.scope === filter.scope) && (!filter.level || item.level === filter.level)).slice();
        },
        clear() { diagnosticState.entries.length = 0; diagnosticState.debugEntries.length = 0; }
    });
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

                log(level, eventName, details = {}) { return diagnostics.log(level, this.constructor.id || this.constructor.name, eventName, details); }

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

                batch(operations) {
                    return factory.invoke("storageBatch", [operations]);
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
                    return factory.invoke("storageGetStatus", []);
                },
                getGMUsage(){return factory.invoke("storageGetGMUsage",[]);}
            });
        }

        // --------------------------------------------------
        // SITE INTELLIGENCE API
        // --------------------------------------------------

        createSiteIntelligenceAPI() {
            const factory = this;
            return Object.freeze({
                register(url, options = {}) {
                    return factory.invoke("siteIntelligenceRegisterResource", [url, options]);
                },
                registerMany(resources, options = {}) {
                    return factory.invoke("siteIntelligenceRegisterResources", [resources, options]);
                },
                // Compatibility names describe registration only; they never fetch or scan.
                discover(url, options = {}) { return this.register(url, options); },
                discoverMany(resources, options = {}) { return this.registerMany(resources, options); },
                upsertResource(url, updates = {}) {
                    return factory.invoke("siteIntelligenceUpsertResource", [url, updates]);
                },
                removeResource(url) {
                    return factory.invoke("siteIntelligenceRemoveResource", [url]);
                },
                getResource(url) {
                    return factory.invoke("siteIntelligenceGetResource", [url]);
                },
                getAllResources() {
                    return factory.invoke("siteIntelligenceGetAllResources", []);
                },
                hasResource(url) {
                    return factory.invoke("siteIntelligenceHasResource", [url]);
                },
                isResourceFresh(url, ttl) {
                    return factory.invoke("siteIntelligenceIsResourceFresh", [url, ttl]);
                },
                getResourceReference(url) {
                    return factory.invoke("siteIntelligenceGetResourceReference", [url]);
                },
                getAllResourceReferences() {
                    return factory.invoke("siteIntelligenceGetAllResourceReferences", []);
                },
                getResourcesByStatus(status) {
                    return factory.invoke("siteIntelligenceGetResourcesByStatus", [status]);
                },
                getResourcesBySource(source) {
                    return factory.invoke("siteIntelligenceGetResourcesBySource", [source]);
                },
                getStatistics() {
                    return factory.invoke("siteIntelligenceGetStatistics", []);
                },
                getStatus() {
                    return factory.invoke("siteIntelligenceGetStatus", []);
                },
                on(event, callback) {
                    return factory.invoke("siteIntelligenceOn", [event, callback]);
                },
                off(event, callback) {
                    return factory.invoke("siteIntelligenceOff", [event, callback]);
                }
            });
        }

        createResourceScannerAPI() {
            const factory = this;
            return Object.freeze({
                scan(url, options = {}) {
                    return factory.invoke("resourceScannerScan", [url, options]);
                },
                scanMany(urls, options = {}) {
                    return factory.invoke("resourceScannerScanMany", [urls, options]);
                },
                fetch(url, options = {}) {
                    return factory.invoke("resourceScannerFetch", [url, options]);
                },
                requestRaw(url, options = {}) {
                    return factory.invoke("resourceScannerRequestRaw", [url, options]);
                },
                publishContent(url, content, metadata = {}) {
                    return factory.invoke("resourceScannerPublishContent", [url, content, metadata]);
                },
                withActive(callback) {
                    return factory.invoke("resourceScannerWithActive", [callback]);
                },
                pause() { return factory.invoke("resourceScannerPause", []); },
                resume() { return factory.invoke("resourceScannerResume", []); },
                getStatus() { return factory.invoke("resourceScannerGetStatus", []); },
                on(event, callback) {
                    return factory.invoke("resourceScannerOn", [event, callback]);
                },
                off(event, callback) {
                    return factory.invoke("resourceScannerOff", [event, callback]);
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
                settings = await this.framework.GM.getValue("aih_module_settings:"+id,{})||{};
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

            const factory=this;
            const createDataCollection=name=>Object.freeze({get:key=>factory.invoke("dataGet",[name,key]),save:(record,key)=>factory.invoke("dataSave",[name,record,key]),upsert:(record,key)=>factory.invoke("dataSave",[name,record,key]),delete:key=>factory.invoke("dataDelete",[name,key]),getAll:()=>factory.invoke("dataGetAll",[name]),query:(filters={})=>factory.invoke("dataQuery",[name,filters])});
            const api = {
                version: this.version,
                Diagnostics: Object.freeze({setEnabled:v=>diagnostics.setEnabled(v),setLevel:l=>diagnostics.setLevel(l),getLevel:()=>diagnostics.getLevel(),isEnabled:()=>diagnostics.isEnabled(),log:(l,s,e,d)=>diagnostics.log(l,s,e,d),snapshot:f=>diagnostics.snapshot(f),clear:()=>diagnostics.clear()}),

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

                Storage:factory.createStorageAPI(),
                Data:Object.freeze({Sites:createDataCollection("sites"),Resources:createDataCollection("resources"),Scans:createDataCollection("scans"),Findings:createDataCollection("findings"),SensitiveData:createDataCollection("sensitiveData"),SensitiveDataSources:createDataCollection("sensitiveDataSources"),Modules:createDataCollection("moduleData"),getStatus:()=>factory.invoke("dataGetStatus",[]),testWebAPI:(config,options={})=>factory.invoke("dataTestWebAPI",[config,options])}),

                // Site Intelligence owns only the central resource repository.
                SiteIntelligence: factory.createSiteIntelligenceAPI(),
                // Request execution and response analysis belong to module services.
                ResourceScanner: factory.createResourceScannerAPI(),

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
