(function (Framework) {
    "use strict";

    class WebStructureInspector_Viewer extends Framework.BaseModule {
        static id = "WebStructureInspector_Viewer";
        static title = "Web Structure Inspector";
        static description = "View observed website resources and explicitly run directory, sensitive-search, or Grabber operations.";
        static icon = "📁";
        static providerId = "WebStructureInspector_Provider";static resourceScope="origin-root-directory";
        static alwaysVisible = true;
        static showInMenu = true;

        constructor(...args) {
            super(...args);
            this.business = null;
        }

        static getMetadata() {
            return {
                id: WebStructureInspector_Viewer.id,
                title: WebStructureInspector_Viewer.title,
                description: WebStructureInspector_Viewer.description,
                icon: WebStructureInspector_Viewer.icon
            };
        }

        async init() {
            const namespace = globalThis.AnonymousInspectorWebStructure;
            const business = namespace?.business;

            if (
                !business?.available ||
                !namespace?.watcher?.available ||
                !namespace?.scanner?.available ||
                !business.uiManager
            ) {
                throw new Error("Web Structure Business, Watcher, or Scanner is unavailable.");
            }

            this.business = business;
            this.available = true;
            return true;
        }

        getMetadata() {
            return WebStructureInspector_Viewer.getMetadata();
        }

        render() {
            if (!this.business?.uiManager) {
                const element = Framework.createElement("div", {});
                element.textContent = "Web Structure Inspector is not initialized.";
                return element;
            }

            return this.business.uiManager.render();
        }

        async destroy() {
            this.business = null;
            this.available = false;
        }
    }

    Framework.register(
        WebStructureInspector_Viewer.id,
        WebStructureInspector_Viewer
    );
})(Framework);
