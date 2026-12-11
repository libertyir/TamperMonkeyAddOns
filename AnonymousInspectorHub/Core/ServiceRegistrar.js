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

            app.registerService("storage",{initialize:async()=>{const cfg=await kernel.GM.getValue("aih_data_provider_config",{}),provider=cfg&&["webapi","websocket"].includes(cfg.provider)?cfg.provider:"gm";kernel.storageManager.selectAdapter(provider);kernel.storageAdapterName=provider;kernel.storageAdapter=kernel.storageManager.getAdapter(provider);await kernel.storageManager.initialize();},destroy:()=>kernel.storageManager.destroy()});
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
