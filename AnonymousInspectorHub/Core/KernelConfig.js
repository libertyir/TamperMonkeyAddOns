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
                        : defaults.showInitializationSummary,

                logLevel:
                    ["debug", "info", "warning", "error"].includes(config.logLevel)
                        ? config.logLevel
                        : defaults.logLevel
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

            this.installConsoleLogLevel(this.kernel.config.logLevel);
            return this.getConfig();
        }

        getConfig() {
            return { ...this.kernel.config };
        }

        installConsoleLogLevel(level = "warning") {
            const consoleRef = root.console;
            if (!consoleRef) return;

            const levels = { debug: 0, info: 1, warning: 2, error: 3 };
            const selectedLevel = levels[level] === undefined ? 2 : levels[level];
            const methods = {
                debug: "debug",
                log: "info",
                info: "info",
                warn: "warning",
                error: "error"
            };

            if (!consoleRef.__aihOriginalMethods) {
                const originals = {};
                for (const method of Object.keys(methods)) {
                    const original = consoleRef[method];
                    if (typeof original === "function") {
                        originals[method] = original.bind(consoleRef);
                    }
                }
                Object.defineProperty(consoleRef, "__aihOriginalMethods", {
                    value: originals,
                    configurable: false,
                    enumerable: false
                });
            }

            const originals = consoleRef.__aihOriginalMethods;
            for (const [method, severity] of Object.entries(methods)) {
                if (typeof originals[method] !== "function") continue;

                const descriptor = Object.getOwnPropertyDescriptor(
                    consoleRef,
                    method
                );
                if (
                    descriptor &&
                    descriptor.configurable === false &&
                    descriptor.writable === false
                ) {
                    continue;
                }

                const filteredMethod = (...args) => {
                    if (levels[severity] < selectedLevel) return;
                    originals[method](
                        "[" + new Date().toISOString() + "]",
                        "[" + severity.toUpperCase() + "]",
                        ...args
                    );
                };

                try {
                    Object.defineProperty(consoleRef, method, {
                        value: filteredMethod,
                        configurable: true,
                        writable: true
                    });
                } catch {
                    // Some browsers expose immutable console methods.
                    // Keep the native method rather than failing settings save.
                }
            }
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
            this.installConsoleLogLevel(normalized.logLevel);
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
            return this.setModulesEnabled([id], enabled);
        }

        async setAllModulesEnabled(enabled) {
            if (typeof enabled !== "boolean") {
                throw new Error("Module enabled state must be a boolean.");
            }

            return this.setModulesEnabled(
                this.kernel.configuredModuleIds,
                enabled
            );
        }

        async setModulesEnabled(moduleIds, enabled) {
            if (!Array.isArray(moduleIds) || typeof enabled !== "boolean") {
                throw new Error("Invalid bulk module update.");
            }

            const targets = [...new Set(moduleIds)];
            const invalidIds = targets.filter(id =>
                typeof id !== "string" ||
                !this.kernel.configuredModuleIds.includes(id)
            );
            if (invalidIds.length) {
                throw new Error("Module is not configured: " + invalidIds.join(", "));
            }

            const operation = this.moduleSettingsQueue.then(async () => {
                const disabled = await this.getDisabledModules();
                const targetSet = new Set(targets);
                const updated = enabled
                    ? disabled.filter(id => !targetSet.has(id))
                    : [...new Set([...disabled, ...targets])];

                const key = this.kernel.modulesConfigKey;
                await this.kernel.GM.setValue(key, updated);

                const persisted = await this.kernel.GM.getValue(key, null);
                if (
                    !Array.isArray(persisted) ||
                    persisted.length !== updated.length ||
                    updated.some(id => !persisted.includes(id))
                ) {
                    throw new Error(
                        "Module settings were not persisted. Expected: " +
                        JSON.stringify(updated) +
                        "; storage returned: " + JSON.stringify(persisted)
                    );
                }

                const verified = await this.getDisabledModules();
                if (
                    verified.length !== updated.length ||
                    updated.some(id => !verified.includes(id))
                ) {
                    throw new Error(
                        "Module settings verification failed. Expected: " +
                        JSON.stringify(updated) +
                        "; read back: " + JSON.stringify(verified)
                    );
                }

                const kernel = this.kernel;
                const manager = kernel.moduleManager;
                const runner = kernel.moduleRunner;

                if (kernel.modulesStartPromise) {
                    await kernel.modulesStartPromise.catch(() => undefined);
                }

                const disabledSet = new Set(updated);
                const enabledIds = kernel.configuredModuleIds.filter(
                    moduleId => !disabledSet.has(moduleId)
                );
                const allowed = kernel.siteManager?.getAllowedModules
                    ? kernel.siteManager.getAllowedModules(
                        enabledIds,
                        window.location.hostname
                    )
                    : enabledIds;

                kernel.allowedModuleIds = [...allowed];
                manager?.setAllowedModuleIds?.(allowed);

                const newlyDisabled = targets.filter(id => !enabled);
                if (newlyDisabled.length) {
                    const disabledTargets = new Set(newlyDisabled);

                    if (runner) {
                        runner.scannerQueue = (runner.scannerQueue || []).filter(item => {
                            const owner = manager?.getComponentOwner?.(item.id) ||
                                String(item.id).split("::", 1)[0];
                            return !disabledTargets.has(owner);
                        });
                        runner.menuEntries = (runner.menuEntries || []).filter(entry => {
                            const owner = manager?.getComponentOwner?.(entry.id) ||
                                String(entry.id).split("::", 1)[0];
                            return !disabledTargets.has(owner);
                        });
                        runner.activeDescriptorIds = (
                            runner.activeDescriptorIds || []
                        ).filter(id => !disabledTargets.has(id));
                    }

                    if (manager) {
                        const scannerIds = [...manager.scannerInstances.keys()]
                            .filter(scannerId => {
                                const owner = manager.getComponentOwner?.(scannerId) ||
                                    String(scannerId).split("::", 1)[0];
                                return disabledTargets.has(owner);
                            });

                        for (const scannerId of scannerIds) {
                            await manager.stopScanner(scannerId);
                        }

                        for (const moduleId of newlyDisabled) {
                            await manager.destroy(moduleId);
                        }
                    }
                }

                kernel.modulesStarted = false;
                kernel.moduleRunResult = null;

                if (runner) {
                    await runner.refreshMenuEntries(allowed);
                }

                kernel.uiManager?.refreshMenu?.({ refreshSettingsPanel: false });
                return enabled;
            });

            this.moduleSettingsQueue = operation.catch(() => undefined);
            return operation;
        }
    }

    root.AnonymousInspectorKernelConfig = KernelConfig;
})(globalThis);
