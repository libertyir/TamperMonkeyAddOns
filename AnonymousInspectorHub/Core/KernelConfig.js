(function (root) {
    "use strict";

    class KernelConfig {
        constructor(kernel) {
            if (!kernel) {
                throw new Error("KernelConfig requires a kernel instance.");
            }
            this.kernel = kernel;
            this.moduleSettingsQueue = Promise.resolve();
        }

        normalizeConfig(config = {}) {
            const defaults = this.kernel.defaultConfig;
            return {
                maxConcurrentModules:
                    Number.isInteger(config.maxConcurrentModules) &&
                    config.maxConcurrentModules >= 1 &&
                    config.maxConcurrentModules <= 10
                        ? config.maxConcurrentModules
                        : defaults.maxConcurrentModules,

                requestTimeout:
                    Number.isInteger(config.requestTimeout) &&
                    config.requestTimeout >= 5000 &&
                    config.requestTimeout <= 120000
                        ? config.requestTimeout
                        : defaults.requestTimeout,

                showInitializationSummary:
                    typeof config.showInitializationSummary === "boolean"
                        ? config.showInitializationSummary
                        : defaults.showInitializationSummary
            };
        }

        loadConfig() {
            const saved = this.kernel.GM.getValue(
                this.kernel.configKey,
                null
            );

            this.kernel.config =
                saved &&
                typeof saved === "object" &&
                !Array.isArray(saved)
                    ? this.normalizeConfig(saved)
                    : { ...this.kernel.defaultConfig };

            return this.getConfig();
        }

        getConfig() {
            return { ...this.kernel.config };
        }

        setConfig(updates) {
            if (
                !updates ||
                typeof updates !== "object" ||
                Array.isArray(updates)
            ) {
                throw new Error("Configuration updates must be an object.");
            }

            const allowedKeys = Object.keys(this.kernel.defaultConfig);
            const unknownKeys = Object.keys(updates).filter(
                key => !allowedKeys.includes(key)
            );

            if (unknownKeys.length) {
                throw new Error(
                    "Unknown configuration keys: " + unknownKeys.join(", ")
                );
            }

            const normalized = this.normalizeConfig({
                ...this.kernel.config,
                ...updates
            });

            for (const key of Object.keys(updates)) {
                if (normalized[key] !== updates[key]) {
                    throw new Error("Invalid configuration value: " + key);
                }
            }

            this.kernel.GM.setValue(this.kernel.configKey, normalized);
            this.kernel.config = normalized;
            return this.getConfig();
        }

        async getDisabledModules() {
            const key = this.kernel.modulesConfigKey;
            const saved = await this.kernel.GM.getValue(key, []);

            if (saved === null || saved === undefined) {
                return [];
            }

            let values = saved;

            // Support older installations that stored the JSON representation.
            if (typeof values === "string") {
                try {
                    values = JSON.parse(values);
                } catch {
                    throw new Error(
                        "Invalid disabled-module storage at '" + key +
                        "': expected an array, received an unreadable string."
                    );
                }
            }

            if (!Array.isArray(values)) {
                throw new Error(
                    "Invalid disabled-module storage at '" + key +
                    "': expected an array, received " +
                    (values === null ? "null" : typeof values) + "."
                );
            }

            const invalidIds = values.filter(id =>
                typeof id !== "string" ||
                !/^[a-zA-Z0-9_-]+$/.test(id)
            );

            if (invalidIds.length) {
                throw new Error(
                    "Invalid module ID(s) in '" + key + "': " +
                    invalidIds.map(id => String(id)).join(", ")
                );
            }

            return [...new Set(values)];
        }

        async getConfiguredModules() {
            const disabled = new Set(await this.getDisabledModules());

            return this.kernel.configuredModuleIds.map(id => ({
                id,
                enabled: !disabled.has(id)
            }));
        }

        async setModuleEnabled(id, enabled) {
            if (!this.kernel.configuredModuleIds.includes(id)) {
                throw new Error("Module is not configured: " + id);
            }

            if (typeof enabled !== "boolean") {
                throw new Error("Module enabled state must be a boolean.");
            }

            // Serialize updates so rapid toggles cannot overwrite one another
            // with a stale snapshot of the disabled-module list.
            const operation = this.moduleSettingsQueue.then(async () => {
                const disabled = await this.getDisabledModules();
                const updated = enabled
                    ? disabled.filter(moduleId => moduleId !== id)
                    : [...new Set([...disabled, id])];

                const key = this.kernel.modulesConfigKey;

                await this.kernel.GM.setValue(key, updated);

                // Do not report success until the value is confirmed through
                // the same GM storage API used by startup.
                const persisted = await this.kernel.GM.getValue(key, null);

                if (
                    !Array.isArray(persisted) ||
                    persisted.length !== updated.length ||
                    updated.some(id => !persisted.includes(id))
                ) {
                    throw new Error(
                        "Module setting was not persisted. " +
                        "Expected disabled modules: " +
                        JSON.stringify(updated) +
                        "; storage returned: " +
                        JSON.stringify(persisted)
                    );
                }

                const verified = await this.getDisabledModules();

                if (
                    verified.length !== updated.length ||
                    updated.some(id => !verified.includes(id))
                ) {
                    throw new Error(
                        "Module setting verification failed. " +
                        "Expected: " + JSON.stringify(updated) +
                        "; read back: " + JSON.stringify(verified)
                    );
                }

                const kernel = this.kernel;
                const manager = kernel.moduleManager;
                const runner = kernel.moduleRunner;

                // Finish any in-flight module startup before changing the
                // runtime allow-list or destroying module-owned instances.
                if (kernel.modulesStartPromise) {
                    await kernel.modulesStartPromise.catch(() => undefined);
                }

                const disabledSet = new Set(updated);
                const enabledIds = kernel.configuredModuleIds.filter(
                    moduleId => !disabledSet.has(moduleId)
                );

                // Re-evaluate the site's policy from the complete configured
                // list. Filtering the already-filtered allow-list would make
                // a disabled module impossible to re-enable in this session.
                const allowed = kernel.siteManager?.getAllowedModules
                    ? kernel.siteManager.getAllowedModules(
                        enabledIds,
                        window.location.hostname
                    )
                    : (kernel.allowedModuleIds || []).filter(
                        moduleId => enabledIds.includes(moduleId)
                    );

                kernel.allowedModuleIds = [...allowed];
                manager?.setAllowedModuleIds?.(allowed);

                if (!enabled) {
                    if (runner) {
                        runner.scannerQueue = (runner.scannerQueue || []).filter(item => {
                            const owner = manager?.getComponentOwner?.(item.id) ||
                                String(item.id).split("::", 1)[0];
                            return owner !== id;
                        });

                        runner.menuEntries = (runner.menuEntries || []).filter(entry =>
                            entry.id !== id && !String(entry.id).startsWith(id + "::")
                        );

                        runner.activeDescriptorIds = (
                            runner.activeDescriptorIds || []
                        ).filter(moduleId => moduleId !== id);
                    }

                    if (manager) {
                        const scannerIds = [...manager.scannerInstances.keys()]
                            .filter(scannerId => {
                                const owner = manager.getComponentOwner?.(scannerId) ||
                                    String(scannerId).split("::", 1)[0];
                                return owner === id;
                            });

                        for (const scannerId of scannerIds) {
                            await manager.stopScanner(scannerId);
                        }

                        await manager.destroy(id);
                    }
                }

                // Both directions invalidate the current module-run snapshot.
                // Enabling only grants permission; actual loading/execution
                // remains deferred until the next explicit Play action.
                kernel.modulesStarted = false;
                kernel.moduleRunResult = null;

                if (runner) {
                    await runner.refreshMenuEntries(allowed);
                }

                // Refresh the visible menu immediately for both Enable and
                // Disable; do not rely on a later menu open/close cycle.
                kernel.uiManager?.refreshMenu?.({ refreshSettingsPanel: false });

                return enabled;
            });

            this.moduleSettingsQueue = operation.catch(() => undefined);
            return operation;
        }
    }

    root.AnonymousInspectorKernelConfig = KernelConfig;
})(globalThis);
