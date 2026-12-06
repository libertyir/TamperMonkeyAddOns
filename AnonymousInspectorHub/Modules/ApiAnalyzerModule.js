(function (Framework) {
    "use strict";

    class ApiAnalyzerModule extends Framework.BaseModule {
        static id = "ApiAnalyzerModule";
        static title = "API Analyzer";
        static description = "Monitor and inspect same-site API and network exchanges, including subdomains";
        static icon = "🔌";
        static alwaysInitialize = true;
        static menuVisibility = "dynamic";

        static async hasCachedMenuData() {
            try {
                const saved = await Framework.Storage.getMetadata(
                    "api-analyzer-network:" + location.origin
                );
                return Array.isArray(saved?.endpoints) && saved.endpoints.length > 0;
            } catch {
                return false;
            }
        }

        constructor() {
            super();
            this.available = false;
            this.monitor = null;
            this.search = "";
            this.kindFilter = "all";
            this.onMenuRefresh = () => window.dispatchEvent(new Event("aih:menu-refresh"));
            this.onRecord = () => {
                const wasAvailable = this.available;
                this.available = true;
                // Throttle UI work under high-frequency API/WebSocket traffic.
                if (!this.refreshTimer) {
                    this.refreshTimer = setTimeout(() => {
                        this.refreshTimer = null;
                        this.refreshView();
                    }, 300);
                }
                if (!wasAvailable) this.onMenuRefresh();
            };
        }

        async init() {
            this.available = false;
            const Monitor = globalThis.AnonymousInspectorAPIAnalyzer?.NetworkMonitor;
            if (typeof Monitor !== "function") {
                throw new Error("API Analyzer NetworkMonitor was not registered.");
            }

            this.monitor = new Monitor(Framework, this.onRecord);
            await this.monitor.initialize();
            this.available = true;
            this.refreshView();
            if (this.monitor.getEndpoints().length) this.onMenuRefresh();
        }

        shouldShowInMenu() {
            return Boolean(this.monitor && this.monitor.getEndpoints().length);
        }

        getMetadata() {
            return {
                id: ApiAnalyzerModule.id,
                title: ApiAnalyzerModule.title,
                description: ApiAnalyzerModule.description,
                icon: ApiAnalyzerModule.icon
            };
        }

        render() {
            if (!this.viewer) {
                this.viewer = new globalThis.AnonymousInspectorAPIAnalyzer.Viewer(this.monitor);
            }
            return this.viewer.render();
        }

        refreshView() {
            this.viewer?.refreshView();
        }

        async resetForRefresh() {
            if (this.monitor) await this.monitor.clear();
            this.refreshView();
        }

        destroy() {
            clearTimeout(this.refreshTimer);
            this.refreshTimer = null;
            this.monitor?.destroy();
            this.monitor = null;
            this.viewer?.destroy?.();
            this.viewer = null;
            this.rootElement = null;
            this.available = false;
        }
    }

    Framework.register(ApiAnalyzerModule.id, ApiAnalyzerModule);
    Framework.registerDescriptor(ApiAnalyzerModule.id, {
        components: [
            { id: "APIAnalyzer.NetworkMonitor", type: "module" },
            { id: "APIAnalyzer_Viewer", type: "module" },
            { id: "APIAnalyzer_Provider", type: "provider" }
        ]
    });
})(Framework);
