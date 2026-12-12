(function (Framework) {
    "use strict";

    class JavaScriptViewer extends Framework.BaseModule {
        static id = "JavaScriptViewer";
        
        static resourceScope = "provider";static title = "JavaScript Viewer";
        static description = "View original and unminified JavaScript without modifying the source";
        static icon = "JS";
        static showInMenu = false;
        static providerId = "JavaScriptViewer_Provider";

        async init(context = {}) {
            this.url = context.url || context.fileUrl || context.result?.url;
            if (!this.url) throw new Error("JavaScript file URL is missing.");
            const { buffer } = await globalThis.AnonymousInspectorFileViewerHash.read(this.url);
            if (buffer.byteLength > 4 * 1024 * 1024) throw new Error("JavaScript preview is limited to 4 MB.");
            this.original = new TextDecoder("utf-8").decode(buffer);
            this.hash = await globalThis.AnonymousInspectorFileViewerHash.digest(buffer);
            this.sourceHash = this.hash.sha256;
            this.minified = globalThis.AnonymousInspectorJavaScriptUnminifier.isMinified(this.original);
            this.mode = this.minified ? "unminified" : "original";
            this.formatted = null;
            this.available = true;
            if (this.mode === "unminified") await this.ensureFormatted();
        }

        async ensureFormatted() {
            if (this.formatted) return this.formatted;
            this.formatted = await globalThis.AnonymousInspectorJavaScriptUnminifier.getOrCreate(
                this.url, this.original, this.sourceHash
            );
            return this.formatted;
        }

        async setMode(mode) {
            if (mode !== "original" && mode !== "unminified") return;
            if (mode === "unminified") await this.ensureFormatted();
            this.mode = mode;
            if (this.root) this.updateCode();
        }

        updateCode() {
            if (!this.codeElement) return;
            this.codeElement.textContent = this.mode === "original"
                ? this.original : (this.formatted?.code || "");
            this.modeLabel.textContent = this.mode === "original" ? "Original source" : "Unminified view";
            this.statusLabel.textContent = this.mode === "unminified"
                ? (this.formatted?.cached ? "Loaded from GM Storage" : "Generated and saved to GM Storage")
                : "Original response · read-only";
            this.originalButton.disabled = this.mode === "original";
            this.formattedButton.disabled = this.mode === "unminified";
        }

        render() {
            const root = Framework.createElement("section", { className: "jsv-root" });
            const style = Framework.createElement("style");
            style.textContent = ".jsv-root{color:#ddd;font:13px monospace}.jsv-toolbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0}.jsv-toolbar button{background:#252a32;color:#eee;border:1px solid #59616d;border-radius:5px;padding:7px 12px;cursor:pointer}.jsv-toolbar button:disabled{opacity:.55}.jsv-meta{color:#9ba6b5;font-size:12px}.jsv-code{white-space:pre;overflow:auto;max-height:70vh;padding:14px;background:#101318;border:1px solid #333;border-radius:5px;tab-size:4;line-height:1.45}.jsv-title{overflow-wrap:anywhere;color:#b9c8d8}";
            const title = Framework.createElement("div", { className: "jsv-title" });
            title.textContent = this.url;
            const toolbar = Framework.createElement("div", { className: "jsv-toolbar" });
            this.originalButton = Framework.createElement("button", { type: "button", textContent: "Original" });
            this.formattedButton = Framework.createElement("button", { type: "button", textContent: "Unminified" });
            this.originalButton.addEventListener("click", () => this.setMode("original"));
            this.formattedButton.addEventListener("click", () => this.setMode("unminified").catch(console.error));
            const copy = Framework.createElement("button", { type: "button", textContent: "Copy current view" });
            copy.addEventListener("click", async () => {
                await Framework.copy(this.mode === "original" ? this.original : this.formatted?.code || "");
                copy.textContent = "Copied";
            });
            toolbar.append(this.originalButton, this.formattedButton, copy);
            this.modeLabel = Framework.createElement("span", { className: "jsv-meta" });
            this.statusLabel = Framework.createElement("span", { className: "jsv-meta" });
            const meta = Framework.createElement("div", { className: "jsv-toolbar" });
            meta.append(this.modeLabel, this.statusLabel);
            const hashes = Framework.createElement("div", { className: "jsv-meta" });
            hashes.textContent = "SHA-256: " + this.hash.sha256;
            const pre = Framework.createElement("pre", { className: "jsv-code" });
            this.codeElement = Framework.createElement("code");
            pre.appendChild(this.codeElement);
            root.append(style, title, toolbar, meta, hashes, pre);
            this.root = root;
            this.updateCode();
            return root;
        }

        destroy() {
            this.original = null;
            this.formatted = null;
            this.codeElement = null;
            this.root = null;
        }
    }

    Framework.register(JavaScriptViewer.id, JavaScriptViewer);
})(Framework);
