(function (root) {
    "use strict";

    class ModuleManager {
        constructor(options = {}) {
            this.assetManager = options.assetManager || null;
            this.Framework = options.Framework;
            this.BaseModule = options.BaseModule;

            this.gm = options.gm || {};

            this.modules = new Map();
            this.activeInstances = new Map();
            this.descriptors = new Map();
            this.componentOwners = new Map();
            this.allowedModuleIds = new Set();
            this.currentRegistrationOwner = null;
            this.providers = new Map();
            this.providerInstances = new Map();
            this.scannerInstances = new Map();

            this.loadingPromises = new Map();
            this.initializingPromises = new Map();

            this.websiteGuid = null;

            this.defaultTTL = "7d";

            this.onError = options.onError || (
                (id, error) => {
                    console.error(
                        "[Anonymous Inspector] Module error:",
                        id,
                        error
                    );
                }
            );
        }

        // --------------------------------------------------
        // VALIDATION
        // --------------------------------------------------

        validateId(id) {
            if (
                typeof id !== "string" ||
                !/^[a-zA-Z0-9_-]+(?:::[a-zA-Z0-9_.-]+)?$/.test(id)
            ) {
                throw new Error("Invalid module ID.");
            }
        }

        validateModuleClass(ModuleClass) {
            if (typeof ModuleClass !== "function") {
                throw new Error("Invalid module class.");
            }

            if (
                !this.BaseModule ||
                !(ModuleClass.prototype instanceof this.BaseModule)
            ) {
                throw new Error(
                    "Module must extend BaseModule."
                );
            }
        }

        // --------------------------------------------------
        // MODULE REGISTRATION
        // --------------------------------------------------

        getComponentRuntimeId(moduleId, componentId) {
            return String(moduleId) + "::" + String(componentId);
        }

        getComponentOwner(runtimeId) {
            return this.componentOwners.get(String(runtimeId || "")) || null;
        }

        instrumentModuleClass(id, ModuleClass) {
            const prototype = ModuleClass.prototype;
            if (!prototype || prototype.__aihDiagnosticsInstrumented) return ModuleClass;
            const methodPattern = /^(init|scan|scan[A-Z_]|run[A-Z_]|collect|analy[sz]|detect|probe|fetch|load|build|persist|save|restore|notify|publish|process|parse|validate|render|refresh|open|close|start|stop|clear|reset|getResult|destroy)/i;
            for (const methodName of Object.getOwnPropertyNames(prototype)) {
                if (methodName === "constructor" || !methodPattern.test(methodName)) continue;
                const descriptor = Object.getOwnPropertyDescriptor(prototype, methodName);
                if (!descriptor || typeof descriptor.value !== "function" || descriptor.writable !== true) continue;
                const original = descriptor.value;
                if (original.__aihDiagnosticWrapper) continue;
                const wrapped = function(...args) {
                    const logger = root.AnonymousInspectorDiagnostics;
                    const moduleId = this.constructor.id || id;
                    const detailed = methodName !== "scan" && methodName !== "init" && methodName !== "destroy";
                    const level = detailed ? "debug" : "info";
                    const started = (root.performance?.now?.() ?? Date.now());
                    const argSummary = args.map(value => value === null ? "null" : Array.isArray(value) ? { type: "array", length: value.length } : typeof value === "object" ? { type: "object", keys: Object.keys(value).slice(0, 12) } : typeof value);
                    const summarize = value => value === null || value === undefined ? value : Array.isArray(value) ? { type: "array", length: value.length } : typeof value === "object" ? { type: "object", keys: Object.keys(value).slice(0, 20), available: value.available, count: value.count, findings: Array.isArray(value.findings) ? value.findings.length : undefined, results: Array.isArray(value.results) ? value.results.length : undefined } : typeof value === "string" ? { type: "string", length: value.length } : value;
                    logger?.log(level, moduleId, methodName + ":started", { args: argSummary });
                    const finish = (status, value) => logger?.log(status === "failed" ? "error" : level, moduleId, methodName + ":" + status, { durationMs: Number(((root.performance?.now?.() ?? Date.now()) - started).toFixed(2)), result: status === "failed" ? undefined : summarize(value), error: status === "failed" ? (value?.message || String(value)) : undefined });
                    try {
                        const result = original.apply(this, args);
                        if (result && typeof result.then === "function") return result.then(value => { finish("completed", value); return value; }, error => { finish("failed", error); throw error; });
                        finish("completed", result);
                        return result;
                    } catch (error) { finish("failed", error); throw error; }
                };
                Object.defineProperty(wrapped, "__aihDiagnosticWrapper", { value: true });
                Object.defineProperty(prototype, methodName, { ...descriptor, value: wrapped });
            }
            Object.defineProperty(prototype, "__aihDiagnosticsInstrumented", { value: true, configurable: true });
            return ModuleClass;
        }

        register(id, ModuleClass) {
            this.validateId(id);
            this.validateModuleClass(ModuleClass);
            this.instrumentModuleClass(id, ModuleClass);
            const ownerId = this.currentRegistrationOwner;
            const key = ownerId && ownerId !== id
                ? this.getComponentRuntimeId(ownerId, id)
                : id;
            this.modules.set(key, ModuleClass);
            return ModuleClass;
        }

        has(id) {
            return this.modules.has(id);
        }

        get(id) {
            return this.modules.get(id) || null;
        }

        getRegisteredIds() {
            return [...this.modules.keys()];
        }

        isDescriptor(id) {
            return this.descriptors.has(id);
        }

        getDescriptor(id) {
            return this.descriptors.get(id) || null;
        }

        registerDescriptor(id, descriptor = {}) {
            this.validateId(id);
            if (!descriptor || !Array.isArray(descriptor.components)) {
                throw new Error("Invalid module descriptor: " + id);
            }
            const components = descriptor.components.map(component => {
                if (!component || typeof component.id !== "string" ||
                    !["module", "provider"].includes(component.type)) {
                    throw new Error("Invalid descriptor component: " + id);
                }
                this.validateId(component.id);
                const runtimeId = this.getComponentRuntimeId(id, component.id);
                if (this.componentOwners.has(runtimeId)) {
                    throw new Error("Duplicate component registration: " + runtimeId);
                }
                this.componentOwners.set(runtimeId, id);
                return Object.freeze({
                    id: component.id,
                    runtimeId,
                    type: component.type,
                    dependencies: component.dependencies || {}
                });
            });
            this.descriptors.set(id, Object.freeze({
                id,
                dependencies: Object.freeze(descriptor.dependencies || {}),
                components: Object.freeze(components)
            }));
            return this.descriptors.get(id);
        }

        registerProvider(id, ProviderClass) {
            this.validateId(id);
            if (typeof ProviderClass !== "function") {
                throw new Error("Invalid provider class: " + id);
            }
            const ownerId = this.currentRegistrationOwner;
            const key = ownerId && ownerId !== id
                ? this.getComponentRuntimeId(ownerId, id)
                : id;
            this.providers.set(key, ProviderClass);
            this.providerInstances.delete(key);
            return ProviderClass;
        }

        getProvider(id, ownerModuleId = null) {
            const key = ownerModuleId
                ? this.getComponentRuntimeId(ownerModuleId, id)
                : id;
            const ProviderClass = this.providers.get(key);
            if (!ProviderClass) return null;
            if (!this.providerInstances.has(key)) {
                this.providerInstances.set(key, new ProviderClass());
            }
            return this.providerInstances.get(key);
        }

        async initializeFromProvider(id, context = {}) {
            const ModuleClass = await this.load(id);

            if (ModuleClass.autoInitialize === true) {
                return this.initialize(id, context);
            }

            const providerId = ModuleClass.providerId;

            if (
                typeof providerId !== "string" ||
                !providerId.trim()
            ) {
                return null;
            }

            const provider = this.getProvider(providerId, this.getComponentOwner(id));

            if (
                !provider ||
                typeof provider.getResult !== "function"
            ) {
                return null;
            }

            const result = await provider.getResult(context);

            if (!result || typeof result !== "object") {
                return null;
            }

            const scope = this.normalizeScope(
                context.scope ||
                context.directoryUrl ||
                result.directoryUrl ||
                this.createDefaultScope(
                    this.getScanPolicy(ModuleClass)
                )
            );

            const instanceKey = this.createInstanceKey(id, scope);
            const existing = this.activeInstances.get(instanceKey);

            if (existing) {
                await this.destroyInstance(existing);
                this.activeInstances.delete(instanceKey);
            }

            const instance = new ModuleClass();
            instance.scanScope = scope;

            await instance.init({
                ...context,
                scope,
                directoryUrl: scope,
                result
            });

            if (!instance.available) {
                await this.destroyInstance(instance);
                return null;
            }

            this.activeInstances.set(instanceKey, instance);

            return instance;
        }

        setAllowedModuleIds(moduleIds = []) {
            this.allowedModuleIds = new Set(moduleIds);
        }

        getAssetText(moduleId, componentId) {
            if (!this.assetManager) throw new Error("AssetManager is unavailable.");
            if (!this.allowedModuleIds.has(moduleId)) {
                throw new Error("Asset owner module is not enabled: " + moduleId);
            }

            // Callers may provide a source filename for convenience, but the
            // manifest identity is always the extensionless component ID.
            const normalizedComponentId = String(componentId || "").trim().replace(/\.js$/i, "");
            if (!normalizedComponentId) {
                throw new Error("Component ID is required for module asset lookup: " + moduleId);
            }

            const assetId = this.assetManager.getComponentAssetId(moduleId, normalizedComponentId);
            if (!assetId) {
                throw new Error("Unknown component asset: " + moduleId + "::" + normalizedComponentId);
            }
            const source = this.assetManager.getTextById(assetId);
            if (typeof source !== "string") throw new Error("Component asset is not cached: " + assetId);
            return source;
        }

        async loadDescriptorComponents(id) {
            const descriptor = this.descriptors.get(id);
            if (!descriptor) return;
            if (!this.assetManager) throw new Error("ModuleManager requires AssetManager.");

            for (const dependency of descriptor.dependencies?.components || []) {
                const ownerId = dependency.moduleId;
                const componentId = dependency.componentId;
                const dependencyRuntimeId = this.getComponentRuntimeId(ownerId, componentId);
                if (this.modules.has(dependencyRuntimeId) || this.providers.has(dependencyRuntimeId)) continue;
                if (!this.allowedModuleIds.has(ownerId)) {
                    throw new Error("Runtime dependency owner is not enabled: " + ownerId);
                }
                await this.load(ownerId);
                if (!this.modules.has(dependencyRuntimeId) && !this.providers.has(dependencyRuntimeId)) {
                    throw new Error("Runtime dependency is not registered in memory: " + dependencyRuntimeId);
                }
            }

            for (const component of descriptor.components) {
                if (component.type === "module" && this.modules.has(component.runtimeId)) continue;
                if (component.type === "provider" && this.providers.has(component.runtimeId)) continue;
                const assetId = this.assetManager.getComponentAssetId(id, component.id);
                if (!assetId) throw new Error("Component asset is not declared in AssetManifest: " + id + "::" + component.id);
                const source = this.assetManager.getTextById(assetId);
                if (typeof source !== "string" || !source.trim()) {
                    throw new Error("Component asset is not cached: " + assetId);
                }
                this.executeSource(source, "asset://" + assetId, id);
            root.AnonymousInspectorDiagnostics?.log("info", "ModuleManager", "module-loaded", { moduleId: id, assetId });
                const registered = component.type === "module"
                    ? this.modules.has(component.runtimeId)
                    : this.providers.has(component.runtimeId);
                if (!registered) throw new Error("Module component did not register: " + component.runtimeId);
            }
        }

        async startScanner(id, context = {}) {
            const scanStartedAt = Date.now();
            root.AnonymousInspectorDiagnostics?.log("info", "ModuleManager", "scanner-started", { moduleId: id, scope: context.scope || context.directoryUrl || null, forced: context.force === true });
            const ModuleClass = await this.load(id);
            if (typeof ModuleClass.prototype.scan !== "function") {
                throw new Error("Scanner does not implement scan(): " + id);
            }
            const ownerId = this.getComponentOwner(id);
            const localId = String(id).includes("::") ? String(id).split("::").pop() : String(id);
            const providerId = ModuleClass.providerId || localId.replace(/_Scanner$/, "_Provider");

            if (context.force !== true) {
                const provider = this.getProvider(providerId, ownerId);
                if (!provider || typeof provider.shouldScan !== "function") {
                    throw new Error("Scanner provider is missing its scan gate: " + providerId);
                }
                const scope = this.normalizeScope(
                    context.scope || context.directoryUrl ||
                    this.createDefaultScope(this.getScanPolicy(ModuleClass))
                );
                const ttl = await this.getEffectiveTTL(id, ModuleClass);
                const key = ["module-result", id, encodeURIComponent(scope)].join(":");
                const cachedRecord = await this.Framework.Storage.getMetadata(key);
                const shouldScan = await provider.shouldScan({
                    scannerId: id,
                    scope,
                    ttl,
                    ttlMilliseconds: this.getTTLMilliseconds(ttl),
                    cachedRecord,
                    force: false
                });
                if (!shouldScan) {
                    root.AnonymousInspectorDiagnostics?.log("info", "ModuleManager", "scanner-cache-hit", { moduleId: id, scope, ttl });
                    if (ownerId && localId !== id && cachedRecord) {
                        const providerKey = [
                            "module-result",
                            localId,
                            encodeURIComponent(scope)
                        ].join(":");
                        await this.Framework.Storage.saveMetadata(providerKey, {
                            ...cachedRecord,
                            moduleId: localId
                        });
                    }
                    return cachedRecord.data || null;
                }
            }

            const previous = this.scannerInstances.get(id);
            if (previous && previous.status === "running") throw new Error("Scanner is already running: " + id);
            if (previous) {
                if (typeof previous.instance.destroy === "function") await previous.instance.destroy();
                this.scannerInstances.delete(id);
            }
            const instance = new ModuleClass();
            const state = {
                id, instance, status: "running",
                startedAt: new Date().toISOString(),
                completedAt: null, error: null
            };
            this.scannerInstances.set(id, state);
            try {
                const result = await instance.scan(context);
                if (state.status === "stopped") { root.AnonymousInspectorDiagnostics?.log("warn", "ModuleManager", "scanner-stopped", { moduleId: id, durationMs: Date.now() - scanStartedAt }); return null; }
                state.status = "completed";
                state.completedAt = new Date().toISOString();
                const scope = this.normalizeScope(
                    context.scope || context.directoryUrl || result?.directoryUrl ||
                    this.createDefaultScope(this.getScanPolicy(ModuleClass))
                );
                if (this.Framework && this.Framework.Storage) {
                    const key = ["module-result", id, encodeURIComponent(scope)].join(":");
                    const data = result && typeof result === "object"
                        ? { ...result, directoryUrl: result.directoryUrl || scope }
                        : null;
                    const resultRecord = {
                        moduleId: id, scope, schemaVersion: 1,
                        createdAt: state.completedAt, data,
                        unavailable: !data || data.available === false
                    };
                    await this.Framework.Storage.saveMetadata(key, resultRecord);

                    // Providers still address scanner results by their local
                    // component ID. Keep that compatibility key alongside the
                    // owner-qualified runtime key used by ModuleRunner.
                    if (ownerId && localId !== id) {
                        const providerKey = [
                            "module-result",
                            localId,
                            encodeURIComponent(scope)
                        ].join(":");
                        await this.Framework.Storage.saveMetadata(providerKey, {
                            ...resultRecord,
                            moduleId: localId
                        });
                    }
                }
                root.AnonymousInspectorDiagnostics?.log("info", "ModuleManager", "scanner-completed", { moduleId: id, durationMs: Date.now() - scanStartedAt, available: result?.available !== false, resultKeys: result && typeof result === "object" ? Object.keys(result).slice(0, 24) : [] });
                return result;
            } catch (error) {
                if (state.status === "stopped") return null;
                state.status = "failed";
                state.error = error.message || String(error);
                state.completedAt = new Date().toISOString();
                root.AnonymousInspectorDiagnostics?.log("error", "ModuleManager", "scanner-failed", { moduleId: id, durationMs: Date.now() - scanStartedAt, message: state.error });
                throw error;
            } finally {
                // Scanner results are persisted before this point. Release the
                // scanner instance and all transient buffers/parsed objects now,
                // rather than retaining every completed scanner until Stop.
                // Long-lived monitoring scanners can explicitly opt out.
                if (
                    ModuleClass.keepAliveAfterScan !== true &&
                    instance.keepAliveAfterScan !== true &&
                    this.scannerInstances.get(id) === state
                ) {
                    this.scannerInstances.delete(id);
                    root.AnonymousInspectorDiagnostics?.log("debug", "ModuleManager", "scanner-instance-released", { moduleId: id });
                    await this.destroyInstance(instance);
                }
            }
        }

        async stopScanner(id) {
            const state = this.scannerInstances.get(id);

            if (!state) {
                return false;
            }

            state.status = "stopped";
            state.completedAt = new Date().toISOString();

            if (typeof state.instance.stop === "function") {
                await state.instance.stop();
            }

            if (typeof state.instance.destroy === "function") {
                await state.instance.destroy();
            }

            if (this.scannerInstances.get(id) === state) {
                this.scannerInstances.delete(id);
            }

            return true;
        }

        getScannerStatus(id) {
            const state = this.scannerInstances.get(id);
            if (!state) return null;
            return {
                id: state.id,
                status: state.status,
                startedAt: state.startedAt,
                completedAt: state.completedAt,
                error: state.error
            };
        }

        // --------------------------------------------------
        // SCAN POLICY
        // --------------------------------------------------

        normalizeTTL(value, fallback = this.defaultTTL) {
            const valid = new Set([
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
            ]);

            return valid.has(value)
                ? value
                : fallback;
        }

        getTTLMilliseconds(ttl) {
            const durations = {
                "1h": 60 * 60 * 1000,
                "6h": 6 * 60 * 60 * 1000,
                "12h": 12 * 60 * 60 * 1000,
                "1d": 24 * 60 * 60 * 1000,
                "3d": 3 * 24 * 60 * 60 * 1000,
                "7d": 7 * 24 * 60 * 60 * 1000,
                "30d": 30 * 24 * 60 * 60 * 1000,
                "90d": 90 * 24 * 60 * 60 * 1000
            };

            if (ttl === "permanent") {
                return Infinity;
            }

            if (ttl === "always") {
                return 0;
            }

            return durations[ttl] ?? durations[this.defaultTTL];
        }

        getScanPolicy(ModuleClass) {
            const declared = ModuleClass.scanPolicy || {};

            const scope = [
                "origin-root",
                "directory"
            ].includes(declared.scope)
                ? declared.scope
                : "origin-root";

            return {
                scope,
                defaultTTL: this.normalizeTTL(
                    declared.defaultTTL,
                    this.defaultTTL
                )
            };
        }

        async getModuleSettings(id) {
            try {
                return await this.Framework.GM.getValue("aih_module_settings:"+id,{})||{};
            } catch (error) {
                console.error(
                    "[Anonymous Inspector] Module settings read failed:",
                    id,
                    error
                );

                return {};
            }
        }

        async setModuleTTL(id, ttl) {
            this.validateId(id);

            if (
                ttl !== null &&
                ![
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
                ].includes(ttl)
            ) {
                throw new Error("Invalid module TTL.");
            }

            const key = "aih_module_settings:" + id;
            const current =
                await this.getModuleSettings(id);

            const updated = {
                ...current,
                ttl,
                moduleId: id,
                updatedAt: new Date().toISOString()
            };

            await this.Framework.GM.setValue(key,updated);

            return updated;
        }

        async getEffectiveTTL(id, ModuleClass) {
            const policy =
                await this.Framework.getModuleScanPolicy(
                    id,
                    ModuleClass
                );

            const validTTLs = [
                "always", "1h", "6h", "12h", "1d",
                "3d", "7d", "30d", "90d", "permanent"
            ];

            // A configured descriptor owns its scanner/viewer components.
            // ModulesUI stores TTL on that descriptor ID, while the scanner
            // queue asks for the component ID. Inherit the owner's TTL when
            // no component-specific override exists.
            const componentSettings = await this.getModuleSettings(id);
            if (
                Object.prototype.hasOwnProperty.call(componentSettings, "ttl") &&
                validTTLs.includes(componentSettings.ttl)
            ) {
                return componentSettings.ttl;
            }

            for (const [descriptorId, descriptor] of this.descriptors.entries()) {
                if (
                    descriptorId === id ||
                    !Array.isArray(descriptor?.components) ||
                    !descriptor.components.some(component => component.runtimeId === id)
                ) {
                    continue;
                }

                const ownerSettings = await this.getModuleSettings(descriptorId);
                if (
                    Object.prototype.hasOwnProperty.call(ownerSettings, "ttl") &&
                    validTTLs.includes(ownerSettings.ttl)
                ) {
                    return ownerSettings.ttl;
                }
            }

            return this.normalizeTTL(
                policy.ttl,
                this.getScanPolicy(ModuleClass).defaultTTL
            );
        }

        // --------------------------------------------------
        // SCOPE RESOLUTION
        // --------------------------------------------------

        normalizeScope(scope) {
            const url = new URL(
                scope,
                root.location.href
            );

            url.search = "";
            url.hash = "";

            if (!url.pathname.endsWith("/")) {
                url.pathname += "/";
            }

            return url.href;
        }

        createDefaultScope(policy) {
            const origin = root.location.origin;

            if (policy.scope === "directory") {
                return this.normalizeScope(
                    new URL(".", root.location.href).href
                );
            }

            return this.normalizeScope(
                new URL("/", origin).href
            );
        }

        async getModuleScopes(id, ModuleClass) {
            const policy = this.getScanPolicy(ModuleClass);

            const context = {
                moduleId: id,
                websiteGuid: this.websiteGuid,
                origin: root.location.origin,
                currentUrl: root.location.href,
                currentDirectory: new URL(
                    ".",
                    root.location.href
                ).href,
                defaultScope: this.createDefaultScope(policy)
            };

            if (
                typeof ModuleClass.getScanScopes !== "function"
            ) {
                return [{
                    scope: context.defaultScope,
                    context
                }];
            }

            const declaredScopes =
                await ModuleClass.getScanScopes(context);

            if (!Array.isArray(declaredScopes)) {
                throw new Error(
                    "getScanScopes() must return an array."
                );
            }

            const unique = new Map();

            for (const item of declaredScopes) {
                const rawScope =
                    typeof item === "string"
                        ? item
                        : item && item.scope;

                if (typeof rawScope !== "string") {
                    continue;
                }

                const scope = this.normalizeScope(rawScope);

                unique.set(scope, {
                    scope,
                    context: {
                        ...context,
                        ...(typeof item === "object" ? item : {}),
                        scope
                    }
                });
            }

            return [...unique.values()];
        }

        createInstanceKey(id, scope) {
            return id + "::" + scope;
        }

        createScanMetadataKey(id, scope) {
            return [
                "scan",
                this.websiteGuid,
                id,
                encodeURIComponent(scope)
            ].join(":");
        }

        // --------------------------------------------------
        // SCAN CACHE
        // --------------------------------------------------

        async getScanRecord(id, scope) {
            try {
                const key = this.createScanMetadataKey(
                    id,
                    scope
                );

                return await this.Framework.Storage.getMetadata(
                    key
                );
            } catch (error) {
                console.error(
                    "[Anonymous Inspector] Scan cache read failed:",
                    id,
                    error
                );

                return null;
            }
        }

        isScanRecordValid(record, ttl) {
            if (!record) {
                return false;
            }

            if (ttl === "always") {
                return false;
            }

            if (record.status === "success") {
                if (!record.resultGuid) {
                    return false;
                }
            } else if (
                record.status === "unavailable"
            ) {
                if (record.resultGuid) {
                    return false;
                }
            } else {
                return false;
            }

            if (ttl === "permanent") {
                return true;
            }

            const duration = this.getTTLMilliseconds(ttl);
            const timestamp = Date.parse(record.completedAt);

            if (!Number.isFinite(timestamp)) {
                return false;
            }

            return Date.now() < timestamp + duration;
        }

        async saveScanRecord(id, scope, status, details = {}) {
            try {
                const key = this.createScanMetadataKey(
                    id,
                    scope
                );

                const completedAt = new Date().toISOString();

                const record = {
                    moduleId: id,
                    websiteGuid: this.websiteGuid,
                    scope,
                    status,
                    attemptedAt: details.startedAt || completedAt,
                    completedAt,
                    resultGuid: details.resultGuid || null,
                    executionGuid: details.executionGuid || null
                };

                await this.Framework.Storage.saveMetadata(
                    key,
                    record
                );

                return record;

            } catch (error) {
                console.error(
                    "[Anonymous Inspector] Scan cache save failed:",
                    id,
                    error
                );

                return null;
            }
        }

        async restoreCachedInstance(
            id,
            ModuleClass,
            scopeInfo,
            record
        ) {
            if (!record.resultGuid) {
                return null;
            }

            if (
                typeof ModuleClass.prototype.restoreResult !==
                "function"
            ) {
                return null;
            }

            let instance = null;

            try {
                const result =
                    await this.Framework.Storage.getResult(
                        record.resultGuid
                    );

                if (!result || result.data === undefined) {
                    return null;
                }

                instance = new ModuleClass();
                instance.scanScope = scopeInfo.scope;

                const restored = await instance.restoreResult(
                    result.data,
                    scopeInfo.context
                );

                if (restored === false) {
                    await this.destroyInstance(instance);
                    return null;
                }

                if (!instance.available) {
                    instance.available = true;
                }

                this.activeInstances.set(
                    this.createInstanceKey(id, scopeInfo.scope),
                    instance
                );

                return instance;

            } catch (error) {
                if (instance) {
                    await this.destroyInstance(instance);
                }

                console.error(
                    "[Anonymous Inspector] Cached result restore failed:",
                    id,
                    error
                );

                return null;
            }
        }

        // --------------------------------------------------
        // EXECUTION HISTORY
        // --------------------------------------------------

        createExecutionGuid() {
            if (
                root.crypto &&
                typeof root.crypto.randomUUID === "function"
            ) {
                return root.crypto.randomUUID();
            }

            return (
                Date.now().toString(36) +
                "-" +
                Math.random().toString(36).slice(2) +
                "-" +
                Math.random().toString(36).slice(2)
            );
        }

        async saveExecution(record) {
            try {
                if (
                    !this.Framework ||
                    !this.Framework.Storage
                ) {
                    throw new Error(
                        "Framework Storage is unavailable."
                    );
                }

                await this.Framework.Storage.saveExecution(record);

                return record;

            } catch (error) {
                console.error(
                    "[Anonymous Inspector] Execution history save failed:",
                    error
                );

                return null;
            }
        }

        async recordExecution(id, status, details = {}) {
            const completedTimestamp = Date.now();
            const completedAt = new Date(
                completedTimestamp
            ).toISOString();

            const startedTimestamp =
                details.startedTimestamp || completedTimestamp;

            const record = {
                guid: this.createExecutionGuid(),
                websiteGuid: this.websiteGuid,
                moduleId: id,
                scope: details.scope || null,
                status,
                startedAt: details.startedAt || completedAt,
                completedAt,
                duration: Math.max(
                    0,
                    completedTimestamp - startedTimestamp
                ),
                error: details.error
                    ? {
                        name: details.error.name || "Error",
                        message: details.error.message || String(details.error)
                    }
                    : null,
                resultGuid: details.resultGuid || null
            };

            await this.saveExecution(record);

            return record;
        }

        // --------------------------------------------------
        // MODULE RESULT PERSISTENCE
        // --------------------------------------------------

        createResultGuid() {
            return this.createExecutionGuid();
        }

        async saveModuleResult(id, instance, execution, scope) {
            try {
                if (
                    !this.Framework ||
                    !this.Framework.Storage
                ) {
                    throw new Error(
                        "Framework Storage is unavailable."
                    );
                }

                if (!this.websiteGuid) {
                    throw new Error(
                        "Website has not been registered."
                    );
                }

                if (
                    !instance ||
                    typeof instance.getResult !== "function"
                ) {
                    return null;
                }

                const data = await instance.getResult();

                if (
                    data === null ||
                    data === undefined
                ) {
                    return null;
                }

                const resultGuid = this.createResultGuid();

                const result = {
                    resultGuid,
                    websiteGuid: this.websiteGuid,
                    moduleId: id,
                    scope,
                    executionGuid: execution.guid,
                    createdAt: new Date().toISOString(),
                    data
                };

                await this.Framework.Storage.saveResult(result);

                return resultGuid;

            } catch (error) {
                console.error(
                    "[Anonymous Inspector] Module result save failed:",
                    id,
                    error
                );

                return null;
            }
        }

        async saveModuleMetadata(id, updates = {}) {
            try {
                const key = "module:" + id;

                const current =
                    await this.Framework.Storage.getMetadata(key) || {};

                await this.Framework.Storage.saveMetadata(
                    key,
                    {
                        ...current,
                        ...updates,
                        moduleId: id,
                        updatedAt: new Date().toISOString()
                    }
                );

            } catch (error) {
                console.error(
                    "[Anonymous Inspector] Module metadata save failed:",
                    error
                );
            }
        }

        // --------------------------------------------------
        // SOURCE EXECUTION
        // --------------------------------------------------

        executeSource(source, url, ownerModuleId = null) {
            if (typeof source !== "string") {
                throw new Error("Invalid module source.");
            }

            if (!this.Framework) {
                throw new Error(
                    "Framework is unavailable."
                );
            }

            const gmGetValue =
                typeof this.gm.getValue === "function"
                    ? this.gm.getValue
                    : undefined;

            const gmSetValue =
                typeof this.gm.setValue === "function"
                    ? this.gm.setValue
                    : undefined;

            const gmDeleteValue =
                typeof this.gm.deleteValue === "function"
                    ? this.gm.deleteValue
                    : typeof gmSetValue === "function"
                        ? key => gmSetValue(key, null)
                        : undefined;

            const gmXmlHttpRequest =
                typeof this.gm.xmlHttpRequest === "function"
                    ? this.gm.xmlHttpRequest
                    : undefined;

            const gmSetClipboard =
                typeof this.gm.setClipboard === "function"
                    ? this.gm.setClipboard
                    : undefined;

            const execute = new Function(
                "Framework",
                "GM_getValue",
                "GM_setValue",
                "GM_deleteValue",
                "GM_xmlhttpRequest",
                "GM_setClipboard",
                source + "\n//# sourceURL=" + url
            );

            const previousOwner = this.currentRegistrationOwner;
            this.currentRegistrationOwner = ownerModuleId;
            try {
                execute(
                    this.Framework,
                    gmGetValue,
                    gmSetValue,
                    gmDeleteValue,
                    gmXmlHttpRequest,
                    gmSetClipboard
                );
            } finally {
                this.currentRegistrationOwner = previousOwner;
            }
        }

        // --------------------------------------------------
        // MODULE LOADING
        // --------------------------------------------------

        async load(id) {
            this.validateId(id);
            root.AnonymousInspectorDiagnostics?.log("debug", "ModuleManager", "load-request", { moduleId: id });
            if (this.modules.has(id)) return this.modules.get(id);
            if (this.providers.has(id)) return this.providers.get(id);
            if (this.loadingPromises.has(id)) return this.loadingPromises.get(id);

            if (String(id).includes("::")) {
                const ownerId = this.getComponentOwner(id) || String(id).split("::", 1)[0];
                if (!this.allowedModuleIds.has(ownerId)) {
                    throw new Error("Component owner is not enabled: " + ownerId);
                }
                const promise = (async () => {
                    await this.load(ownerId);
                    const componentClass = this.modules.get(id) || this.providers.get(id);
                    if (!componentClass) throw new Error("Component did not register: " + id);
                    return componentClass;
                })();
                this.loadingPromises.set(id, promise);
                try { return await promise; }
                finally { this.loadingPromises.delete(id); }
            }

            const promise = this.loadSource(id);
            this.loadingPromises.set(id, promise);
            try { return await promise; }
            finally { this.loadingPromises.delete(id); }
        }

        async loadSource(id) {
            if (!this.assetManager) throw new Error("ModuleManager requires AssetManager.");
            const assetId = this.assetManager.getModuleEntryAssetId(id);
            if (!assetId) throw new Error("Module entry is not declared in AssetManifest: " + id);
            const source = this.assetManager.getTextById(assetId);
            if (typeof source !== "string" || !source.trim()) {
                throw new Error("Module entry asset is not cached: " + assetId);
            }
            this.executeSource(source, "asset://" + assetId, id);
            if (!this.modules.has(id)) throw new Error("Module did not register: " + id);
            await this.loadDescriptorComponents(id);
            return this.modules.get(id);
        }

        // --------------------------------------------------
        // WEBSITE CONTEXT
        // --------------------------------------------------

        async ensureWebsiteRegistered() {
            if (this.websiteGuid) return this.websiteGuid;

            const storage = this.Framework?.Storage;
            if (!storage || typeof storage.upsertWebsite !== "function") {
                throw new Error("Framework website storage is unavailable.");
            }

            const hostname = root.location?.hostname;
            if (!hostname) {
                throw new Error("Current website hostname is unavailable.");
            }

            const website = await storage.upsertWebsite({ domain: hostname });
            if (!website?.guid) {
                throw new Error("Failed to register current website: " + hostname);
            }

            this.websiteGuid = website.guid;
            return website.guid;
        }

        // --------------------------------------------------
        // MODULE INITIALIZATION
        // --------------------------------------------------

        async initialize(id) {
            this.validateId(id);

            const ModuleClass = await this.load(id);
            await this.ensureWebsiteRegistered();

            const scopes = await this.getModuleScopes(
                id,
                ModuleClass
            );

            const instances = [];

            for (const scopeInfo of scopes) {
                const instance = await this.initializeScope(
                    id,
                    ModuleClass,
                    scopeInfo
                );

                if (instance) {
                    instances.push(instance);
                }
            }

            return instances[0] || null;
        }

        async initializeScope(id, ModuleClass, scopeInfo) {
            const scope = scopeInfo.scope;
            const instanceKey = this.createInstanceKey(
                id,
                scope
            );

            const activeInstance =
                this.activeInstances.get(instanceKey);

            if (activeInstance) {
                // Passive observers are long-lived services, not cached scan results.
                if (ModuleClass.passiveOnly === true) {
                    return activeInstance;
                }

                const ttl = await this.getEffectiveTTL(
                    id,
                    ModuleClass
                );

                const cachedRecord = await this.getScanRecord(
                    id,
                    scope
                );

                if (this.isScanRecordValid(cachedRecord, ttl)) {
                    return activeInstance;
                }

                this.activeInstances.delete(instanceKey);

                await this.destroyInstance(activeInstance);
            }

            if (this.initializingPromises.has(instanceKey)) {
                return this.initializingPromises.get(instanceKey);
            }

            const promise = this.initializeInstance(
                id,
                ModuleClass,
                scopeInfo
            );

            this.initializingPromises.set(
                instanceKey,
                promise
            );

            try {
                return await promise;
            } finally {
                this.initializingPromises.delete(instanceKey);
            }
        }

        async initializeInstance(id, ModuleClass, scopeInfo) {
            const scope = scopeInfo.scope;
            const instanceKey = this.createInstanceKey(
                id,
                scope
            );

            // Passive-only components are initialized as live observers. Their
            // durable data belongs to their Provider, never to ModuleManager's scan cache.
            const passiveOnly = ModuleClass.passiveOnly === true;
            const ttl = passiveOnly
                ? null
                : await this.getEffectiveTTL(id, ModuleClass);

            const cachedRecord = passiveOnly
                ? null
                : await this.getScanRecord(id, scope);

            if (!passiveOnly && this.isScanRecordValid(cachedRecord, ttl)) {
                const restored = await this.restoreCachedInstance(
                    id,
                    ModuleClass,
                    scopeInfo,
                    cachedRecord
                );

                if (restored) {
                    return restored;
                }

                if (
                    cachedRecord.status === "unavailable" &&
                    !cachedRecord.resultGuid
                ) {
                    return null;
                }
            }

            let instance = null;

            const startedTimestamp = Date.now();
            const startedAt = new Date(
                startedTimestamp
            ).toISOString();

            try {
                instance = new ModuleClass();
                instance.scanScope = scopeInfo.scope;

                if (
                    !instance ||
                    typeof instance.init !== "function"
                ) {
                    throw new Error(
                        "Invalid module instance: " + id
                    );
                }

                await instance.init(scopeInfo.context);

                if (instance.available) {
                    this.activeInstances.set(
                        instanceKey,
                        instance
                    );

                    // Passive observers have no scan execution/result lifecycle.
                    if (passiveOnly) {
                        return instance;
                    }

                    const execution = await this.recordExecution(
                        id,
                        "success",
                        {
                            startedAt,
                            startedTimestamp,
                            scope
                        }
                    );

                    let resultGuid = null;

                    if (execution) {
                        resultGuid = await this.saveModuleResult(
                            id,
                            instance,
                            execution,
                            scope
                        );

                        execution.resultGuid = resultGuid;

                        if (resultGuid) {
                            await this.saveExecution(execution);
                        }

                        await this.saveModuleMetadata(id, {
                            lastExecutionGuid: execution.guid,
                            lastResultGuid: resultGuid,
                            lastExecutionStatus: "success",
                            lastExecutedAt: execution.completedAt
                        });

                        const canRestore =
                            resultGuid &&
                            typeof ModuleClass.prototype.restoreResult ===
                                "function";

                        if (canRestore) {
                            await this.saveScanRecord(
                                id,
                                scope,
                                "success",
                                {
                                    resultGuid,
                                    executionGuid: execution.guid,
                                    startedAt
                                }
                            );
                        }
                    }

                    return instance;
                }

                await this.destroyInstance(instance);

                const execution = await this.recordExecution(
                    id,
                    "unavailable",
                    {
                        startedAt,
                        startedTimestamp,
                        scope
                    }
                );

                if (execution) {
                    await this.saveModuleMetadata(id, {
                        lastExecutionGuid: execution.guid,
                        lastExecutionStatus: "unavailable",
                        lastExecutedAt: execution.completedAt
                    });

                    await this.saveScanRecord(
                        id,
                        scope,
                        "unavailable",
                        {
                            executionGuid: execution.guid,
                            startedAt
                        }
                    );
                }

                return null;

            } catch (error) {
                if (instance) {
                    await this.destroyInstance(instance);
                }

                const execution = await this.recordExecution(
                    id,
                    "failed",
                    {
                        startedAt,
                        startedTimestamp,
                        scope,
                        error
                    }
                );

                if (execution) {
                    await this.saveModuleMetadata(id, {
                        lastExecutionGuid: execution.guid,
                        lastExecutionStatus: "failed",
                        lastExecutedAt: execution.completedAt
                    });
                }

                root.AnonymousInspectorDiagnostics?.log("error", "ModuleManager", "module-initialization-failed", { moduleId: id, message: error?.message });
                this.onError(id, error);

                return null;
            }
        }

        // --------------------------------------------------
        // BATCH INITIALIZATION
        // --------------------------------------------------

        async initializeMany(ids, options = {}) {
            if (!Array.isArray(ids)) {
                throw new Error(
                    "Module IDs must be an array."
                );
            }

            const uniqueIds = [...new Set(ids)];

            const concurrency = Number.isInteger(
                options.concurrency
            )
                ? Math.max(1, Math.min(10, options.concurrency))
                : 4;

            const results = new Array(uniqueIds.length).fill(null);

            let nextIndex = 0;
            let completed = 0;
            let failed = 0;

            const onProgress =
                typeof options.onProgress === "function"
                    ? options.onProgress
                    : null;

            const notifyProgress = (details = {}) => {
                if (!onProgress) return;

                try {
                    onProgress({
                        total: uniqueIds.length,
                        completed,
                        failed,
                        loaded: completed - failed,
                        ...details
                    });
                } catch (error) {
                    console.error(
                        "[Anonymous Inspector] Progress callback failed:",
                        error
                    );
                }
            };

            const worker = async () => {
                while (true) {
                    const index = nextIndex++;

                    if (index >= uniqueIds.length) {
                        return;
                    }

                    const id = uniqueIds[index];

                    notifyProgress({
                        id,
                        phase: "started"
                    });

                    let instance = null;

                    try {
                        instance = await this.initialize(id);
                        results[index] = instance;

                        if (!instance) {
                            failed++;
                        }

                    } catch (error) {
                        failed++;

                        console.error(
                            "[Anonymous Inspector] Module initialization failed:",
                            id,
                            error
                        );
                    }

                    completed++;

                    notifyProgress({
                        id,
                        phase: "completed",
                        instance
                    });
                }
            };

            const workerCount = Math.min(
                concurrency,
                uniqueIds.length
            );

            await Promise.all(
                Array.from(
                    { length: workerCount },
                    () => worker()
                )
            );

            return {
                results,
                total: uniqueIds.length,
                completed,
                failed,
                loaded: completed - failed
            };
        }

        // --------------------------------------------------
        // INSTANCE MANAGEMENT
        // --------------------------------------------------

        getActive(id, scope = null) {
            if (scope !== null) {
                return this.activeInstances.get(
                    this.createInstanceKey(id, scope)
                ) || null;
            }

            for (const [key, instance] of this.activeInstances) {
                if (key.startsWith(id + "::")) {
                    return instance;
                }
            }

            return null;
        }

        getActiveIds() {
            return [
                ...new Set(
                    [...this.activeInstances.keys()].map(
                        key => key.slice(0, key.indexOf("::"))
                    )
                )
            ];
        }

        getActiveInstances() {
            return [...this.activeInstances.values()];
        }

        isActive(id, scope = null) {
            if (scope !== null) {
                return this.activeInstances.has(
                    this.createInstanceKey(id, scope)
                );
            }

            return this.getActive(id) !== null;
        }

        // --------------------------------------------------
        // DESTRUCTION
        // --------------------------------------------------

        async destroyInstance(instance) {
            if (
                !instance ||
                typeof instance.destroy !== "function"
            ) {
                return;
            }

            try {
                await instance.destroy();
            } catch (error) {
                console.error(
                    "[Anonymous Inspector] Module destroy failed:",
                    error
                );
            }
        }

        async destroy(id, scope = null) {
            if (scope !== null) {
                const key = this.createInstanceKey(id, scope);
                const instance = this.activeInstances.get(key);

                if (!instance) {
                    return false;
                }

                this.activeInstances.delete(key);

                await this.destroyInstance(instance);

                return true;
            }

            const entries = [
                ...this.activeInstances.entries()
            ].filter(([key]) => key.startsWith(id + "::"));

            if (!entries.length) {
                return false;
            }

            for (const [key, instance] of entries) {
                this.activeInstances.delete(key);
                await this.destroyInstance(instance);
            }

            return true;
        }

        async destroyAll() {
            const entries = [
                ...this.activeInstances.entries()
            ].reverse();

            this.activeInstances.clear();

            for (const [, instance] of entries) {
                await this.destroyInstance(instance);
            }
        }

        // --------------------------------------------------
        // STATUS
        // --------------------------------------------------

        getStatus() {
            return {
                registered: this.modules.size,
                active: this.activeInstances.size,
                registeredIds: this.getRegisteredIds(),
                activeIds: this.getActiveIds()
            };
        }
    }

    // --------------------------------------------------
    // GLOBAL EXPORT
    // --------------------------------------------------

    root.AnonymousInspectorModuleManager = ModuleManager;

})(globalThis);