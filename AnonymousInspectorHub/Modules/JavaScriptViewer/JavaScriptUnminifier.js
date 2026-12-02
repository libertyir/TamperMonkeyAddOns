(function (root, Framework) {
    "use strict";

    const VERSION = "1.0.0";
    const KEY_PREFIX = "aih_js_unminified:v1:";

    async function sha256(value) {
        const bytes = new TextEncoder().encode(String(value));
        const digest = await crypto.subtle.digest("SHA-256", bytes);
        return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, "0")).join("");
    }

    function tokenize(source) {
        const tokens = [];
        let i = 0, previous = "";
        const canStartRegex = () => !previous || /^(?:\(|\[|\{|,|;|:|=|==|===|!|\?|\?|\?\?|&&|\|\||\+|-|\*|%|&|\||\^|~|return|throw|case|delete|void|typeof|instanceof|in|of|yield|await|=>)$/.test(previous);
        while (i < source.length) {
            const c = source[i];
            if (/\s/.test(c)) {
                let hasLineBreak = false;
                while (/\s/.test(source[i] || "")) {
                    if (source[i] === "\n" || source[i] === "\r") hasLineBreak = true;
                    i++;
                }
                if (hasLineBreak) tokens.push({ type: "linebreak", value: "\\n" });
                continue;
            }
            const start = i;
            let type = "punct";
            if (source.startsWith("//", i)) {
                i += 2; while (i < source.length && source[i] !== "\n") i++;
                type = "comment";
            } else if (source.startsWith("/*", i)) {
                i += 2; while (i < source.length && !source.startsWith("*/", i)) i++;
                i = Math.min(source.length, i + 2); type = "comment";
            } else if (c === "'" || c === '"' || c === "`") {
                const quote = c; i++;
                while (i < source.length) {
                    if (source[i] === "\\") { i += 2; continue; }
                    if (source[i++] === quote) break;
                }
                type = quote === "`" ? "template" : "string";
            } else if (c === "/" && canStartRegex() && !source.startsWith("/=", i)) {
                i++; let inClass = false;
                while (i < source.length) {
                    if (source[i] === "\\") { i += 2; continue; }
                    if (source[i] === "[") inClass = true;
                    else if (source[i] === "]") inClass = false;
                    else if (source[i] === "/" && !inClass) { i++; break; }
                    else if (source[i] === "\n") break;
                    i++;
                }
                while (/[a-z]/i.test(source[i] || "")) i++;
                type = "regex";
            } else if (/[A-Za-z_$]/.test(c)) {
                i++; while (/[\w$]/.test(source[i] || "")) i++;
                type = "word";
            } else if (/[0-9]/.test(c)) {
                i++; while (/[$\w.]/.test(source[i] || "")) i++;
                type = "number";
            } else {
                const operators = [">>>=", "**=", "===", "!==", ">>>", "...", "=>", "==", "!=", "<=", ">=", "++", "--", "&&", "||", "??", "?.", "+=", "-=", "*=", "/=", "%=", "**", "<<", ">>", "&=", "|=", "^="];
                const op = operators.find(x => source.startsWith(x, i));
                i += op ? op.length : 1;
            }
            const value = source.slice(start, i);
            tokens.push({ type, value });
            previous = value;
        }
        return tokens;
    }

    function format(source, indentSize = 4) {
        const tokens = tokenize(source);
        const out = [];
        let indent = 0, parens = 0, brackets = 0, lineStart = true, previous = null;
        const pad = () => " ".repeat(indent * indentSize);
        const trim = () => { while (out.length && out[out.length - 1] === " ") out.pop(); };
        const write = value => {
            if (lineStart && value !== "\n") { out.push(pad()); lineStart = false; }
            out.push(value);
        };
        const space = () => {
            if (!lineStart && out[out.length - 1] !== " " && out[out.length - 1] !== "\n") out.push(" ");
        };
        const newline = () => {
            trim();
            if (out.length && out[out.length - 1] !== "\n") out.push("\n");
            lineStart = true;
        };
        const wordLike = t => t && ["word", "number", "string", "template", "regex"].includes(t.type);
        for (let n = 0; n < tokens.length; n++) {
            const t = tokens[n], v = t.value, next = tokens[n + 1];
            if (t.type === "linebreak") {
                const prior = previous;
                const following = tokens.slice(n + 1).find(item => item.type !== "linebreak" && item.type !== "comment");
                const continuation = !prior || !following ||
                    parens > 0 || brackets > 0 ||
                    /^(?:=|\+|-|\*|\/|%|==|===|!==|!=|<|>|<=|>=|\|\||&&|\?\?|\?|=>|\+=|-=|\*=|\/=|\*\*|in|of|instanceof|\.|\?\.|,|:|;|\)|\]|\})$/.test(prior.value) ||
                    /^(?:\.|\?\.|,|;|\)|\]|\(|\+|-|\*|\/|%|&&|\|\||\?\?|\?|:|=>)$/.test(following.value);
                if (!continuation) newline();
                continue;
            }
            if (t.type === "comment") {
                if (v.startsWith("//")) { space(); write(v); newline(); }
                else { space(); write(v); space(); }
            } else if (v === "{") {
                if (previous && previous.value !== "(" && previous.value !== "[" && previous.value !== "." && previous.value !== "?.") space();
                write("{"); indent++;
                if (next && next.value !== "}") newline();
            } else if (v === "}") {
                indent = Math.max(0, indent - 1);
                if (previous && previous.value !== "{") newline();
                write("}");
                if (next && ![";", ",", ")", "]", ".", "?.", "(", "}"].includes(next.value)) newline();
            } else if (v === "(") {
                if (previous && previous.type === "word" && /^(if|for|while|switch|catch|with)$/.test(previous.value)) space();
                write(v); parens++;
            } else if (v === ")") { trim(); write(v); parens = Math.max(0, parens - 1); }
            else if (v === "[") { if (previous && wordLike(previous)) {} write(v); brackets++; }
            else if (v === "]") { trim(); write(v); brackets = Math.max(0, brackets - 1); }
            else if (v === ";") { write(v); if (parens === 0) newline(); else space(); }
            else if (v === ",") { write(v); space(); }
            else if (v === ". " || v === "." || v === "?.") { trim(); write(v); }
            else if (v === ":") { write(v); space(); }
            else if (/^(=|\+|-|\*|\/|%|==|===|!==|!=|<|>|<=|>=|\|\||&&|\?\?|\?|=>|\+=|-=|\*=|\/=|\*\*|in|of|instanceof|\||&|\^)$/.test(v)) {
                space(); write(v); space();
            } else if (v === "++" || v === "--") { write(v); }
            else {
                if (previous && (wordLike(previous) && wordLike(t) ||
                    (previous.value === ")" && wordLike(t)) ||
                    (previous.value === "}" && wordLike(t)))) space();
                write(v);
            }
            previous = t;
        }
        trim();
        return out.join("").replace(/\n{3,}/g, "\n\n").trim() + "\n";
    }

    function isMinified(source) {
        const lines = source.split(/\r?\n/);
        const longest = lines.reduce((m, line) => Math.max(m, line.length), 0);
        const compact = source.length > 500 && (longest > 500 || (source.match(/\n/g) || []).length < source.length / 1200);
        return compact;
    }

    class JavaScriptUnminifier {
        static get version() { return VERSION; }
        static async createKey(url) {
            return KEY_PREFIX + await sha256(new URL(url, location.href).href) + ":unminified.js";
        }
        static async getOrCreate(url, source, sourceHash) {
            const key = await this.createKey(url);
            const cached = await Framework.GM.getValue(key, null);
            if (cached && cached.sourceHash === sourceHash && cached.formatterVersion === VERSION && typeof cached.code === "string") {
                return { code: cached.code, cached: true, key };
            }
            const code = format(source);
            await Framework.GM.setValue(key, {
                url: new URL(url, location.href).href,
                artifactName: (new URL(url, location.href).pathname.split("/").pop() || "script.js") + ".unminified.js",
                sourceHash,
                formatterVersion: VERSION,
                createdAt: new Date().toISOString(),
                code
            });
            return { code, cached: false, key };
        }
        static isMinified(source) { return isMinified(source); }
    }

    class JavaScriptUnminifierModule extends Framework.BaseModule {
        static id = "JavaScriptUnminifier";
        async init() { this.available = true; }
        render() { return null; }
    }

    root.AnonymousInspectorJavaScriptUnminifier = JavaScriptUnminifier;
    Framework.register(JavaScriptUnminifierModule.id, JavaScriptUnminifierModule);
})(globalThis, Framework);
