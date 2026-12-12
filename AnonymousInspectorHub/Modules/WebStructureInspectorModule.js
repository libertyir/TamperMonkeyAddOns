(function (Framework) {
    "use strict";

    class WebStructureInspectorModule extends Framework.BaseModule {
        static id = "WebStructureInspectorModule";
        static title = "Web Structure Inspector";
        static description = "Persistent website resource and directory explorer";
        static icon = "📁";

        async init() {
            this.available = true;
            return true;
        }

        render() {
            return null;
        }
    }

    Framework.register(
        WebStructureInspectorModule.id,
        WebStructureInspectorModule
    );

    Framework.registerDescriptor(WebStructureInspectorModule.id, {
        components: [
            { id: "WebStructureInspector_Business", type: "module" },
            { id: "WebStructureInspector_Scanner", type: "module" },
            { id: "WebStructureInspector_Watcher", type: "module" },
            { id: "WebStructureInspector_Viewer", type: "module" },
            { id: "WebStructureInspector_Provider", type: "provider" }
        ]
    });
})(Framework);
