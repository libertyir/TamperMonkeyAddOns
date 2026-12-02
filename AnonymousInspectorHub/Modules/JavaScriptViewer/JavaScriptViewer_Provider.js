(function (Framework) {
    "use strict";

    class JavaScriptViewerProvider extends Framework.BaseProvider {
        matchesResource(resource) {
            if (!resource || typeof resource !== "object" || resource.type === "directory") return false;
            try {
                const rawUrl = resource.url || resource.path || resource.name || "";
                const url = new URL(rawUrl, location.href);
                if (url.origin !== location.origin) return false;
                const fileName = url.pathname.split("/").pop() || "";
                return /\.(?:js|mjs|cjs|jsx)$/i.test(fileName) ||
                    /(?:javascript|ecmascript)/i.test(String(resource.contentType || ""));
            } catch { return false; }
        }
        async getResult(context = {}) {
            const raw = context.url || context.fileUrl;
            if (!raw) return null;
            try {
                const url = new URL(raw, location.href);
                if (url.origin !== location.origin) return null;
                return { url: url.href, fileUrl: url.href, directResource: true };
            } catch { return null; }
        }
    }
    Framework.registerProvider("JavaScriptViewer_Provider", JavaScriptViewerProvider);
})(Framework);
