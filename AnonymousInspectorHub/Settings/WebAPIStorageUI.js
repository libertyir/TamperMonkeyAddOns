class WebAPIStorageUI extends Framework.BaseSettings {
    static get id() { return "WebAPIStorageUI"; }
    static get title() { return "Data Provider"; }
    static get description() { return "Choose GM storage or an authenticated WebAPI endpoint"; }
    static get icon() { return "⇄"; }
    constructor() { super(); this.available = true; this.config = { provider: "gm", endpoint: "", token: "" }; this.running = false; }
    async init() {
        const saved = await Framework.GM.getValue("aih_data_provider_config", {});
        if (saved && typeof saved === "object") this.config = {
            provider: saved.provider === "webapi" ? "webapi" : "gm",
            endpoint: typeof saved.endpoint === "string" ? saved.endpoint : "",
            token: typeof saved.token === "string" ? saved.token : ""
        };
    }
    element(tag, attributes = {}) { return Framework.createElement(tag, attributes); }
    field(title, description, control) {
        const wrapper = this.element("div", { style: "padding:12px 0;border-bottom:1px solid #383838;" });
        wrapper.append(this.element("div", { textContent: title, style: "font-size:14px;font-weight:bold;margin-bottom:5px;" }),
            this.element("div", { textContent: description, style: "font-size:12px;color:#aaa;margin-bottom:9px;" }), control);
        return wrapper;
    }
    input(value, type = "text", width = "560px") {
        return this.element("input", { type, value: value || "", autocomplete: "off",
            style: "width:100%;max-width:" + width + ";box-sizing:border-box;padding:9px;border:1px solid #555;border-radius:4px;background:#222;color:#fff;" });
    }
    button(label, callback) {
        const button = this.element("button", { type: "button", textContent: label,
            style: "padding:8px 14px;margin:10px 8px 0 0;border:1px solid #555;border-radius:5px;background:#303030;color:#fff;cursor:pointer;" });
        button.addEventListener("click", callback); return button;
    }
    render() {
        const container = this.element("div", { style: "max-width:760px;" });
        const provider = this.element("select", { style: "min-width:220px;padding:9px;border:1px solid #555;border-radius:4px;background:#222;color:#fff;" });
        provider.append(this.element("option", { value: "gm", textContent: "GM Storage (Default)" }),
            this.element("option", { value: "webapi", textContent: "WebAPI (Local / LAN / Cloud)" }));
        provider.value = this.config.provider;
        const endpoint = this.input(this.config.endpoint); endpoint.placeholder = "http://127.0.0.1:8787/api/v1";
        const token = this.input("", "password"); token.placeholder = this.config.token ? "Saved Bearer token (leave blank to keep)" : "Enter Bearer token";
        const iterations = this.input("5", "number", "100px"); iterations.min = "1"; iterations.max = "30";
        const concurrency = this.input("2", "number", "100px"); concurrency.min = "1"; concurrency.max = "16";
        const output = this.element("pre", { textContent: "Ready. Temporary metadata records are created and removed during the benchmark.",
            style: "white-space:pre-wrap;overflow-wrap:anywhere;padding:12px;margin-top:16px;border:1px solid #444;border-radius:5px;color:#bbb;font-size:12px;line-height:1.6;max-height:520px;overflow:auto;" });
        const saveConfig = async () => {
            const config = { provider: provider.value === "webapi" ? "webapi" : "gm", endpoint: endpoint.value.trim(), token: token.value.trim() || this.config.token };
            if (config.provider === "webapi" && (!config.endpoint || !config.token)) throw new Error("WebAPI endpoint and Bearer token are required.");
            await Framework.GM.setValue("aih_data_provider_config", config); this.config = config; token.value = "";
            token.placeholder = config.token ? "Saved Bearer token (leave blank to keep)" : "Enter Bearer token"; return config;
        };
        const save = this.button("Save Provider", async () => {
            try { const config = await saveConfig(); output.textContent = "Saved in GM. Reload the page to activate " + config.provider.toUpperCase() + ". Existing data is not moved or deleted."; }
            catch (error) { output.textContent = "Unable to save: " + error.message; }
        });
        const test = this.button("Test Connection", async () => {
            try {
                const config = { endpoint: endpoint.value.trim(), token: token.value.trim() || this.config.token };
                if (!config.endpoint || !config.token) throw new Error("Endpoint and Bearer token are required.");
                const result = await Framework.Data.testWebAPI(config); output.textContent = "Connection successful.\n" + JSON.stringify(result, null, 2);
            } catch (error) { output.textContent = "Connection failed: " + error.message; }
        });
        const stress = this.button("Run API Stress Test", async () => {
            if (this.running) return; this.running = true; stress.disabled = true;
            output.textContent = "Running benchmark…\nTemporary test records will be cleaned up automatically.";
            try {
                const config = { endpoint: endpoint.value.trim(), token: token.value.trim() || this.config.token };
                if (!config.endpoint || !config.token) throw new Error("Endpoint and Bearer token are required.");
                const result = await Framework.Data.testWebAPI(config, { benchmark: true, iterations: Number(iterations.value), concurrency: Number(concurrency.value) });
                output.textContent = JSON.stringify(result, null, 2);
            } catch (error) { output.textContent = "Benchmark failed: " + error.message; }
            finally { this.running = false; stress.disabled = false; }
        });
        container.append(
            this.element("div", { textContent: "GM always stores base settings, module preferences, site rules, encryption key and AssetManager cache. WebAPI stores only operational analysis and scan data. Sync and automatic migration are disabled.",
                style: "padding:10px;border:1px solid #444;border-radius:5px;color:#ccc;font-size:12px;line-height:1.6;" }),
            this.field("Operational Data Provider", "GM is the default unless WebAPI is selected.", provider),
            this.field("WebAPI Endpoint", "Local Agent, LAN server or Cloud endpoint.", endpoint),
            this.field("Bearer Token", "Required for WebAPI. Stored only in GM.", token), save, test,
            this.field("Stress Test Rounds", "Iterations per worker (1–30).", iterations),
            this.field("Concurrency", "Parallel workers (1–16). Start with 1, then 2, 4 and 8.", concurrency),
            stress, output
        );
        return container;
    }
}
Framework.registerSettings("WebAPIStorageUI", WebAPIStorageUI);
