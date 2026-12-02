(function (Framework) {
    "use strict";
    const extensions = new Set([
        "txt", "text", "log", "md", "rst", "css", "scss", "less",
        "ts", "tsx", "json", "jsonc", "xml", "html", "htm", "xhtml",
        "svg", "yaml", "yml", "toml", "ini", "conf", "csv", "sql",
        "sh", "py", "rb", "php", "java", "c", "h", "cpp", "cs",
        "go", "rs", "vue", "svelte"
    ]);
    class PlainTextViewerProvider extends Framework.BaseProvider {
        matchesResource(resource) {
            if (!resource || typeof resource !== "object" || resource.type === "directory") return false;
            try {
                const url = new URL(resource.url || resource.path || resource.name || "", location.href);
                if (url.origin !== location.origin) return false;
                const fileName = url.pathname.split("/").pop() || "";
                const match = fileName.match(/\.([a-z0-9]{1,12})$/i);
                const extension = match ? match[1].toLowerCase() : "";
                const contentType = String(resource.contentType || "");
                if (/\.(?:js|mjs|cjs|jsx)$/i.test(fileName) || /(?:javascript|ecmascript)/i.test(contentType)) return false;
                return extensions.has(extension) || /^(text\/|application\/(json|xml))/i.test(contentType);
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
    Framework.registerProvider("PlainTextViewer_Provider", PlainTextViewerProvider);
})(Framework);
