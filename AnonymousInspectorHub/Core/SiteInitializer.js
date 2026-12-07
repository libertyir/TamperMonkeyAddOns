(function (root) {
    "use strict";

    class SiteInitializer {
        constructor(kernel) {
            if (!kernel) {
                throw new Error("SiteInitializer requires a Kernel instance.");
            }
            this.kernel = kernel;
        }

        // Startup resolves module policy only. It must not read or write
        // website records until the user explicitly starts module execution.
        async initialize(hostname = window.location.hostname) {
            const kernel = this.kernel;

            if (!kernel.siteManager) {
                throw new Error("SiteManager is not initialized.");
            }

            const disabled = new Set(
                await kernel.kernelConfig.getDisabledModules()
            );
            const enabledIds = kernel.configuredModuleIds.filter(
                id => !disabled.has(id)
            );
            const allowedModules = kernel.siteManager.getAllowedModules(
                enabledIds,
                hostname
            );

            return { website: null, hostname, allowedModules };
        }

        async ensureWebsite(hostname = window.location.hostname) {
            const kernel = this.kernel;

            if (kernel.websiteGuid) return { guid: kernel.websiteGuid };
            if (!kernel.storageManager) {
                throw new Error("StorageManager is not initialized.");
            }

            const website = await kernel.storageManager.upsertWebsite({
                domain: hostname
            });
            if (!website) {
                throw new Error("Failed to register current website: " + hostname);
            }

            kernel.websiteGuid = website.guid;
            if (kernel.moduleManager) {
                kernel.moduleManager.websiteGuid = website.guid;
            }
            return website;
        }
    }

    root.AnonymousInspectorSiteInitializer = SiteInitializer;
})(globalThis);
