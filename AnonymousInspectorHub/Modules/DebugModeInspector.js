(function (Framework) {
    "use strict";

    class DebugModeInspector extends Framework.BaseModule {
        static id = "DebugModeInspector";
        static title = "Debug Mode Inspector";
        static description =
            "Always-on DOM and response watcher with a read-only persisted findings viewer.";
        static icon = "🔍";

        async init() {
            this.available = true;
            return true;
        }

        render() {
            return null;
        }
    }

    Framework.register(DebugModeInspector.id, DebugModeInspector);

    Framework.registerDescriptor(DebugModeInspector.id, {
        components: [
            { id: "DebugModeInspector_Scanner", type: "module" },
            { id: "DebugModeInspector_Watcher", type: "module" },
            { id: "DebugModeInspector_Viewer", type: "module" },
            { id: "DebugModeInspector_Provider", type: "provider" },
            { id: "DebugModeInspector_Business", type: "module" }
        ]
    });
})(Framework);
