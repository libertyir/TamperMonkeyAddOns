(function (Framework) {
    "use strict";
    class JavaScriptViewerModule extends Framework.BaseModule {
        static id = "JavaScriptViewerModule";
        static title = "JavaScript Viewer";
        static description = "Original and unminified JavaScript source viewer";
        static icon = "JS";
        static showInMenu = false;
        async init() { this.available = true; }
        render() { return null; }
    }
    Framework.register(JavaScriptViewerModule.id, JavaScriptViewerModule);
    Framework.registerDescriptor(JavaScriptViewerModule.id, { dependencies: { components: [{ moduleId: "PlainTextViewerModule", componentId: "FileViewerHash" }] }, components: [
        
        { id: "JavaScriptUnminifier", type: "module" },
        { id: "JavaScriptViewer", type: "module" },
        { id: "JavaScriptViewer_Provider", type: "provider" }
    ] });
})(Framework);
