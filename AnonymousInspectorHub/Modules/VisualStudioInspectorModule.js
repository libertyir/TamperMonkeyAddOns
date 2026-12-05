(function (Framework) {
    "use strict";

    class VisualStudioInspectorModule extends Framework.BaseModule {
        static id = "VisualStudioInspectorModule";
        static title = "Visual Studio Workspace Inspector";
        static description = "Inspect exposed .vs workspace data and explore related project source";
        static icon = "▦";

        async init() {
            this.available = true;
        }

        render() { return null; }
    }

    Framework.register(VisualStudioInspectorModule.id, VisualStudioInspectorModule);

    Framework.registerDescriptor(VisualStudioInspectorModule.id, {
        components: [
            {
                id: "VisualStudioInspector_Scanner",
                type: "module"
            },
            {
                id: "VisualStudioInspector_Viewer",
                type: "module"
            },
            {
                id: "VisualStudioInspector_Provider",
                type: "provider"
            }
        ]
    });
})(Framework);
