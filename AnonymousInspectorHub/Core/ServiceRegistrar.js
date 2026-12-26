(function (root) {
    "use strict";

    class ServiceRegistrar {
        constructor(kernel) {
            if (!kernel) {
                throw new Error(
                    "ServiceRegistrar requires a Kernel instance."
                );
            }
            this.kernel = kernel;
        }

        register() {
            const kernel = this.kernel;
            const app = kernel.application;

            if (!app) {
                throw new Error("Application has not been created.");
            }

            const requiredServices = [
                "storageManager",
                "cryptoManager",
                "siteManager",
                "moduleManager",
                "uiManager",
                "settingsManager"
            ];

            for (const name of requiredServices) {
                if (!kernel[name]) {
                    throw new Error(
                        "Cannot register services: " + name + " is missing."
                    );
                }
            }

            app.registerService("storage", {
                initialize: async () => {
                    const cfg = await kernel.GM.getValue("aih_data_provider_config", {});
                    const provider = cfg && ["webapi", "websocket"].includes(cfg.provider)
                        ? cfg.provider
                        : "gm";

                    kernel.storageManager.selectAdapter(provider);
                    kernel.storageAdapterName = provider;
                    kernel.storageAdapter = kernel.storageManager.getAdapter(provider);

                    try {
                        await kernel.storageManager.initialize();
                    } catch (error) {
                        // An optional remote provider must never prevent the
                        // application shell and inspection modules from starting.
                        // Fall back to persistent GM storage for this session only.
                        // Do not change the saved provider preference or migrate data.
                        try {
                            await kernel.storageAdapter?.destroy?.();
                        } catch (destroyError) {
                            console.warn("[Anonymous Inspector] Failed to close unavailable storage provider:", destroyError);
                        }

                        if (provider === "gm") {
                            throw error;
                        }

                        console.warn(
                            "[Anonymous Inspector] Storage provider '" + provider +
                            "' is unavailable. Continuing with GM Storage for this session. " +
                            "Data written during fallback will remain in GM Storage and will not be synchronized automatically.",
                            error
                        );

                        kernel.storageManager.selectAdapter("gm");
                        kernel.storageAdapterName = "gm";
                        kernel.storageAdapter = kernel.storageManager.getAdapter("gm");
                        await kernel.storageManager.initialize();

                        try {
                            root.dispatchEvent(new CustomEvent("aih:storage-fallback", {
                                detail: {
                                    requestedProvider: provider,
                                    activeProvider: "gm",
                                    error: String(error?.message || error)
                                }
                            }));
                        } catch (_) {}
                    }
                },
                destroy: () => kernel.storageManager.destroy()
            });
            app.registerService("crypto",kernel.cryptoManager);
            app.registerService("sites",kernel.siteManager);

            // Modules are destroyed before their dependent services.
            app.registerService("modules", {
                destroy: () => kernel.moduleManager.destroyAll()
            });

            app.registerService("ui", {
                initialize: async context => {
                    await kernel.uiManager.initialize(context);
                    if (typeof kernel.onUIReady === "function") {
                        kernel.onUIReady();
                    }
                },
                destroy: () => kernel.uiManager.destroy()
            });

            app.registerService("settings", {
                initialize: () => kernel.settingsManager.loadAll(),
                destroy: () => kernel.settingsManager.destroyAll()
            });

            return app;
        }
    }

    root.AnonymousInspectorServiceRegistrar = ServiceRegistrar;
})(globalThis);
