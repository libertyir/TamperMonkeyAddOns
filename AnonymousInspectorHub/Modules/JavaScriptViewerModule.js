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
        { id: "FileViewerHash", type: "module", path: "FileViewerHash.js" },
        { id: "JavaScriptUnminifier", type: "module", path: "JavaScriptViewer/JavaScriptUnminifier.js" },
        { id: "JavaScriptViewer", type: "module", path: "JavaScriptViewer/JavaScriptViewer.js" },
        { id: "JavaScriptViewer_Provider", type: "provider", path: "JavaScriptViewer/JavaScriptViewer_Provider.js" }
    ] });
})(Framework);
