(function (Framework) {
    "use strict";

    class WebStructureInspector_Watcher extends Framework.BaseModule {
        static id = "WebStructureInspector_Watcher";
        static title = "Web Structure Watcher";
        static description = "Passively observes the current page and Site Intelligence resource events.";
        static icon = "👁️";
        static autoInitialize = true;
        static initializeOnStartup = true;
        static alwaysInitialize = true;
        static keepAliveAfterScan = true;
        static passiveOnly = true;
        static showInMenu = false;

        constructor(...args) {
            super(...args);
            this.business = null;
        }

        async init() {
            const namespace = globalThis.AnonymousInspectorWebStructure;
            const business = namespace?.business;

            if (!business?.available || typeof business.startWatching !== "function") {
                throw new Error("Web Structure Business is unavailable.");
            }

            this.business = business;
            namespace.watcher = this;

            await business.startWatching();

            this.available = true;
            return true;
        }

        async destroy() {
            if (this.business?.stopWatching) {
                await this.business.stopWatching();
            }

            const namespace = globalThis.AnonymousInspectorWebStructure;
            if (namespace?.watcher === this) namespace.watcher = null;

            this.business = null;
            this.available = false;
        }
    }

    Framework.register(
        WebStructureInspector_Watcher.id,
        WebStructureInspector_Watcher
    );
})(Framework);
