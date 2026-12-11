(function(Framework){
    "use strict";
    const ns = globalThis.AnonymousInspectorSensitiveData = globalThis.AnonymousInspectorSensitiveData || {};
    ns.detectors = ns.detectors || new Map();
    const URL_PATTERN = /(?:git\+https?:\/\/[^\s"'<>]+|ssh:\/\/git@[^\s"'<>]+|git@(?:github\.com|gitlab\.com|bitbucket\.org):[^\s"'<>]+|https?:\/\/(?:github\.com|gitlab\.com|bitbucket\.org)\/[^\s"'<>]+|https?:\/\/[^\s"'<>]+?\.git)(?:\?[^\s"'<>]*)?/gi;
    const CONFIG_CONTEXT = /(?:["']?(?:url|git_url|clone_url|repository|remote|submodule|git|origin|homepage)["']?\s*[:=]\s*(?:["']?[^ \n]{0,180})?)$/i;
    function normalize(value) {
        return String(value || "").replace(/[),;}\]]+$/g, "").replace(/[."' \t]+$/g, "");
    }
    class Detector {
        detect(content, emit, context = {}) {
            if (typeof content !== "string" || !content) return;
            let match;
            URL_PATTERN.lastIndex = 0;
            while ((match = URL_PATTERN.exec(content))) {
                const value = normalize(match[0]);
                if (!value || value.length < 12 || value.length > 2048) continue;
                const before = content.slice(Math.max(0, match.index - 180), match.index);
                const after = content.slice(match.index + match[0].length, match.index + match[0].length + 80);
                const lineContext = before.slice(Math.max(0, before.lastIndexOf("\n") + 1)) + after;
                let sourcePath = location.pathname;
                try { sourcePath = new URL(context.url || location.href, location.href).pathname; } catch {}
                const configFile = /\.(?:gitmodules|ya?ml|json|toml|ini|cfg|conf)(?:$|[?#])/i.test(sourcePath);
                if (!CONFIG_CONTEXT.test(before) && !configFile && !/\b(?:repository|remote|submodule|git)\b/i.test(lineContext)) continue;
                if (/^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(value)) continue;
                emit("GitUrl", "Git Repositories", "medium", value, match.index, match[0].length);
            }
        }
    }
    ns.detectors.set("git-url", new Detector());
    Framework.registerProvider("SensitiveData_GitUrl", Detector);
})(Framework);
