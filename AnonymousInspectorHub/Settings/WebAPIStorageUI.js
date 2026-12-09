class WebAPIStorageUI extends Framework.BaseSettings {
    static get id() { return "WebAPIStorageUI"; }
    static get title() { return "Data Provider"; }
    static get description() { return "Choose GM, WebAPI or persistent WebSocket storage"; }
    static get icon() { return "⇄"; }
    constructor() { super(); this.available = true; this.config = { provider: "gm", endpoint: "", token: "" }; this.running = false; }
    async init() {
        const saved = await Framework.GM.getValue("aih_data_provider_config", {});
        if (saved && typeof saved === "object") this.config = {
            provider: ["webapi", "websocket"].includes(saved.provider) ? saved.provider : "gm",
            endpoint: typeof saved.endpoint === "string" && saved.endpoint.trim() ? saved.endpoint.trim() : "http://127.0.0.1:8787/api/v1",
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
    async testWebSocket(config) {
        const Adapter = globalThis.AnonymousInspectorWebSocketStorageAdapter;
        if (typeof Adapter !== "function") throw new Error("WebSocket adapter is unavailable.");
        const adapter = new Adapter({ gm: Framework.GM });
        try { await adapter.initialize(config); return await adapter.testConnection(); }
        finally { await adapter.destroy(); }
    }
    async runWebSocketBenchmark(config, options) {
        const Adapter = globalThis.AnonymousInspectorWebSocketStorageAdapter;
        if (typeof Adapter !== "function") throw new Error("WebSocket adapter is unavailable.");
        const adapter = new Adapter({ gm: Framework.GM });
        try { await adapter.initialize(config); return await adapter.runBenchmark(options); }
        finally { await adapter.destroy(); }
    }
    render() {
        const container = this.element("div", { style: "max-width:760px;" });
        const provider = this.element("select", { style: "min-width:260px;padding:9px;border:1px solid #555;border-radius:4px;background:#222;color:#fff;" });
        provider.append(this.element("option", { value: "gm", textContent: "GM Storage (Default)" }),
            this.element("option", { value: "webapi", textContent: "WebAPI (HTTP)" }),
            this.element("option", { value: "websocket", textContent: "WebSocket (Persistent connection)" }));
        provider.value = this.config.provider;
        const endpoint = this.input(this.config.endpoint || "http://127.0.0.1:8787/api/v1"); endpoint.placeholder = "http://127.0.0.1:8787/api/v1";
        const token = this.input("", "password"); token.placeholder = this.config.token ? "Saved Bearer token (leave blank to keep)" : "Enter Bearer token";
        const iterations = this.input("5", "number", "100px"); iterations.min = "1"; iterations.max = "30";
        const concurrency = this.input("2", "number", "100px"); concurrency.min = "1"; concurrency.max = "16";
        const output = this.element("pre", { textContent: "Ready. Benchmark records are temporary and cleaned up automatically.",
            style: "white-space:pre-wrap;overflow-wrap:anywhere;padding:12px;margin-top:16px;border:1px solid #444;border-radius:5px;color:#bbb;font-size:12px;line-height:1.6;max-height:520px;overflow:auto;" });
        const getConfig = async () => {
            // Always read the persisted value: the settings panel can be rendered again
            // without reusing the instance that originally ran init().
            const saved = await Framework.GM.getValue("aih_data_provider_config", {});
            const stored = saved && typeof saved === "object" ? saved : {};
            const config = {
                provider: provider.value,
                endpoint: endpoint.value.trim() || (typeof stored.endpoint === "string" && stored.endpoint.trim()) || this.config.endpoint || "http://127.0.0.1:8787/api/v1",
                token: token.value.trim() || (typeof stored.token === "string" && stored.token) || this.config.token || ""
            };
            this.config = { ...config };
            return config;
        };
        const saveConfig = async () => {
            const config = await getConfig();
            if (config.provider !== "gm" && !config.endpoint) throw new Error("Agent endpoint is missing.");
            if (config.provider !== "gm" && !config.token) throw new Error("Bearer token is missing. Enter it once and save; the saved token will be reused.");
            await Framework.GM.setValue("aih_data_provider_config", config);
            const persisted = await Framework.GM.getValue("aih_data_provider_config", null);
            if (!persisted || persisted.provider !== config.provider || persisted.endpoint !== config.endpoint || persisted.token !== config.token) {
                throw new Error("Provider settings could not be verified in GM storage.");
            }
            this.config = config;
            token.value = "";
            token.placeholder = config.token ? "Saved Bearer token (leave blank to keep)" : "Enter Bearer token";
            return config;
        };
        const save = this.button("Save Provider", async () => {
            try { const config = await saveConfig(); output.textContent = "Saved in GM. Reload the page to activate " + config.provider.toUpperCase() + ". Existing data is not moved, copied or deleted."; }
            catch (error) { output.textContent = "Unable to save: " + error.message; }
        });
        const testHTTP = this.button("Test WebAPI", async () => {
            try { const config = await getConfig(); if (!config.endpoint) throw new Error("Agent endpoint is missing."); if (!config.token) throw new Error("Bearer token is missing from the input and saved GM settings."); const result = await Framework.Data.testWebAPI(config); output.textContent = "WebAPI connection successful.\n" + JSON.stringify(result, null, 2); }
            catch (error) { output.textContent = "WebAPI connection failed: " + error.message; }
        });
        const testWS = this.button("Test WebSocket", async () => {
            try { const config = await getConfig(); if (!config.endpoint) throw new Error("Agent endpoint is missing."); if (!config.token) throw new Error("Bearer token is missing from the input and saved GM settings."); const result = await this.testWebSocket(config); output.textContent = "WebSocket authenticated successfully.\n" + JSON.stringify(result, null, 2); }
            catch (error) { output.textContent = "WebSocket connection failed: " + error.message; }
        });
        const stressHTTP = this.button("Run WebAPI Stress Test", async () => {
            if (this.running) return; this.running = true; stressHTTP.disabled = true;
            output.textContent = "Running WebAPI benchmark…";
            try { const config = await getConfig(); if (!config.endpoint) throw new Error("Agent endpoint is missing."); if (!config.token) throw new Error("Bearer token is missing from the input and saved GM settings."); const result = await Framework.Data.testWebAPI(config, { benchmark: true, iterations: Number(iterations.value), concurrency: Number(concurrency.value) }); output.textContent = JSON.stringify(result, null, 2); }
            catch (error) { output.textContent = "WebAPI benchmark failed: " + error.message; }
            finally { this.running = false; stressHTTP.disabled = false; }
        });
        const stressWS = this.button("Run WebSocket Stress Test", async () => {
            if (this.running) return; this.running = true; stressWS.disabled = true;
            output.textContent = "Running WebSocket benchmark…";
            try { const config = await getConfig(); if (!config.endpoint) throw new Error("Agent endpoint is missing."); if (!config.token) throw new Error("Bearer token is missing from the input and saved GM settings."); const result = await this.runWebSocketBenchmark(config, { iterations: Number(iterations.value), concurrency: Number(concurrency.value) }); output.textContent = JSON.stringify(result, null, 2); }
            catch (error) { output.textContent = "WebSocket benchmark failed: " + error.message; }
            finally { this.running = false; stressWS.disabled = false; }
        });
        container.append(
            this.element("div", { textContent: "GM always stores base settings, module preferences, site rules, encryption key, provider credentials and AssetManager cache. The selected provider stores only operational analysis and scan data. No synchronization, migration or automatic fallback is performed.",
                style: "padding:10px;border:1px solid #444;border-radius:5px;color:#ccc;font-size:12px;line-height:1.6;" }),
            this.field("Operational Data Provider", "GM remains the default. WebAPI and WebSocket are independent alternatives.", provider),
            this.field("Agent Endpoint", "Use the same HTTP base URL for both remote adapters. WebSocket derives ws:// or wss:// and connects to /ws.", endpoint),
            this.field("Bearer Token", "Required for WebAPI and WebSocket. Stored only in GM.", token), save, testHTTP, testWS,
            this.field("Stress Test Rounds", "Iterations per worker (1–30).", iterations),
            this.field("Concurrency", "Parallel workers (1–16).", concurrency),
            stressHTTP, stressWS, output
        );
        return container;
    }
}
Framework.registerSettings("WebAPIStorageUI", WebAPIStorageUI);
