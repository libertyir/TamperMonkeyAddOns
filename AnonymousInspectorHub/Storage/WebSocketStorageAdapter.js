(function (root) {
    "use strict";
    const Base = root.AnonymousInspectorStorageAdapter;
    if (typeof Base !== "function") throw new Error("StorageAdapter must be loaded before WebSocketStorageAdapter.");
    const FAILURE_LIMIT = 3;
    const stores = ["websites", "results", "metadata", "executions", "sites", "resources", "scans", "findings", "moduleData", "sensitiveData", "sensitiveDataSources"];
    class WebSocketStorageAdapter extends Base {
        constructor(options = {}) {
            super({ name: "websocket" });
            const gm = options.gm || options;
            this.getGMValue = gm.getValue || null;
            this.configKey = options.configKey || "aih_data_provider_config";
            this.endpoint = "";
            this.token = "";
            this.socketUrl = "";
            this.socket = null;
            this.pending = new Map();
            this.sequence = 0;
            this.connectionPromise = null;
            this.reconnectTimer = null;
            this.heartbeatTimer = null;
            this.lastPongAt = 0;
            this.reconnectAttempts = 0;
            this.consecutiveFailures = 0;
            this.connectionState = "unknown";
            this.timeout = options.timeout || 20000;
            this.connectTimeout = options.connectTimeout || 5000;
        }
        async initialize(override = null) {
            if (this.initialized && !this.destroyed) return this;
            let config = override;
            if (!config) {
                if (!this.getGMValue) throw new Error("WebSocket adapter requires GM-resident connection settings.");
                config = await this.getGMValue(this.configKey, {});
            }
            const endpoint = typeof config?.endpoint === "string" ? config.endpoint.trim().replace(/\/+$/, "") : "";
            const token = typeof config?.token === "string" ? config.token.trim() : "";
            let parsed;
            try { parsed = new URL(endpoint); } catch { throw new Error("A valid Agent endpoint is required."); }
            if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("Agent endpoint must use HTTP or HTTPS.");
            if (!token) throw new Error("A Bearer token is required for WebSocket access.");
            if (typeof root.WebSocket !== "function") throw new Error("WebSocket is not supported in this browser.");
            this.endpoint = endpoint;
            this.token = token;
            parsed.protocol = parsed.protocol === "https:" ? "wss:" : "ws:";
            parsed.pathname = parsed.pathname.replace(/\/+$/, "") + "/ws";
            parsed.search = "";
            parsed.hash = "";
            this.socketUrl = parsed.toString();
            this.destroyed = false;
            this.initialized = true;
            await this.connect();
            return this;
        }
        emitState(state, error = null) {
            if (this.connectionState === state) return;
            this.connectionState = state;
            root.AnonymousInspectorDiagnostics?.log(state === "offline" ? "warn" : "info", "WebSocketStorageAdapter", "connection-state-changed", { state, failures: this.consecutiveFailures, error: error?.message || null });
            try { root.dispatchEvent(new CustomEvent("aih:storage-connection-state", { detail: { provider: "websocket", state, failures: this.consecutiveFailures, endpoint: this.endpoint, error: error ? String(error.message || error).slice(0, 240) : null } })); } catch (_) {}
        }
        nextId() { this.sequence = (this.sequence + 1) % Number.MAX_SAFE_INTEGER; return "ws-" + Date.now().toString(36) + "-" + this.sequence.toString(36); }
        connect() {
            if (!this.initialized || this.destroyed) return Promise.reject(new Error("WebSocket adapter is not active."));
            if (this.socket?.readyState === root.WebSocket.OPEN && this.connectionState === "online") return Promise.resolve();
            if (this.connectionPromise) return this.connectionPromise;
            if (this.reconnectTimer !== null) { root.clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
            this.emitState("connecting");
            this.connectionPromise = new Promise((resolve, reject) => {
                let settled = false;
                const finish = (error) => {
                    if (settled) return;
                    settled = true;
                    root.clearTimeout(authTimer);
                    if (error) reject(error); else resolve();
                };
                const authTimer = root.setTimeout(() => {
                    try { this.socket?.close(); } catch (_) {}
                    finish(new Error("WebSocket authentication timed out."));
                }, this.connectTimeout);
                let socket;
                try { socket = new root.WebSocket(this.socketUrl); }
                catch (error) { finish(error); return; }
                this.socket = socket;
                socket.onopen = () => {
                    try { socket.send(JSON.stringify({ type: "auth", token: this.token, protocol: 1 })); }
                    catch (error) { finish(error); }
                };
                socket.onmessage = event => {
                    let message;
                    try { message = JSON.parse(event.data); } catch { return; }
                    if (message.type === "auth") {
                        if (message.success !== true) { finish(new Error(message.error || "WebSocket authentication failed.")); try { socket.close(); } catch (_) {} return; }
                        this.reconnectAttempts = 0;
                        this.consecutiveFailures = 0;
                        this.lastPongAt = Date.now();
                        this.emitState("online");
                        this.startHeartbeat();
                        finish();
                        return;
                    }
                    this.handleMessage(message);
                };
                socket.onerror = () => {
                    // Browsers intentionally hide the underlying handshake/network
                    // error. Wait for onclose, which normally follows and provides
                    // the close code and reason needed to diagnose the endpoint.
                    this.lastTransportError = true;
                };
                socket.onclose = event => {
                    this.stopHeartbeat();
                    const reason = typeof event.reason === "string" && event.reason.trim()
                        ? " " + event.reason.trim()
                        : "";
                    const error = new Error(
                        "WebSocket connection failed for " + this.socketUrl +
                        " (close code " + event.code + ")." + reason +
                        (this.lastTransportError
                            ? " The browser reported a transport/handshake failure. Check that the Agent is running, the endpoint path ends in /api/v1, and the reverse proxy supports WebSocket Upgrade."
                            : "")
                    );
                    this.lastTransportError = false;
                    if (!settled) finish(error);
                    this.socket = null;
                    this.failPending(error);
                    if (this.initialized && !this.destroyed) {
                        this.consecutiveFailures++;
                        this.emitState(this.consecutiveFailures >= FAILURE_LIMIT ? "offline" : "disconnected", error);
                        this.scheduleReconnect();
                    }
                };
            }).finally(() => { this.connectionPromise = null; });
            return this.connectionPromise;
        }
        handleMessage(message) {
            if (message.type === "pong") { this.lastPongAt = Date.now(); return; }
            if (message.type !== "response" || typeof message.id !== "string") return;
            const pending = this.pending.get(message.id);
            if (!pending) return;
            this.pending.delete(message.id);
            root.clearTimeout(pending.timer);
            if (message.success === false) {
                const error = new Error(message.error || "WebSocket operation failed.");
                error.code = message.code || "operation_failed";
                pending.reject(error);
            } else pending.resolve(message.payload);
        }
        failPending(error) {
            for (const [id, pending] of this.pending) {
                root.clearTimeout(pending.timer);
                pending.reject(error);
                this.pending.delete(id);
            }
        }
        scheduleReconnect() {
            if (this.reconnectTimer !== null || !this.initialized || this.destroyed) return;
            const delay = Math.min(30000, 1000 * (2 ** Math.min(this.reconnectAttempts, 5)));
            this.reconnectAttempts++;
            root.AnonymousInspectorDiagnostics?.log("debug", "WebSocketStorageAdapter", "reconnect-scheduled", { delayMs: delay, attempt: this.reconnectAttempts });
            this.reconnectTimer = root.setTimeout(() => {
                this.reconnectTimer = null;
                this.connect().catch(error => root.AnonymousInspectorDiagnostics?.log("warn", "WebSocketStorageAdapter", "reconnect-failed", { message: error.message }));
            }, delay);
        }
        startHeartbeat() {
            this.stopHeartbeat();
            this.heartbeatTimer = root.setInterval(() => {
                if (!this.socket || this.socket.readyState !== root.WebSocket.OPEN) return;
                if (Date.now() - this.lastPongAt > 60000) { this.socket.close(4000, "Heartbeat timeout"); return; }
                try { this.socket.send(JSON.stringify({ type: "ping", id: this.nextId() })); }
                catch (_) { this.socket.close(); }
            }, 20000);
        }
        stopHeartbeat() { if (this.heartbeatTimer !== null) { root.clearInterval(this.heartbeatTimer); this.heartbeatTimer = null; } }
        async ensureConnected() {
            this.ensureInitialized();
            if (this.socket?.readyState === root.WebSocket.OPEN && this.connectionState === "online") return;
            await this.connect();
        }
        async send(operation, payload = {}, timeout = this.timeout) {
            await this.ensureConnected();
            const id = this.nextId();
            const started = root.performance?.now?.() ?? Date.now();
            const result = await new Promise((resolve, reject) => {
                const timer = root.setTimeout(() => { this.pending.delete(id); reject(new Error("WebSocket request timed out: " + operation)); }, timeout);
                this.pending.set(id, { resolve, reject, timer });
                try { this.socket.send(JSON.stringify({ type: "request", id, operation, payload })); }
                catch (error) { root.clearTimeout(timer); this.pending.delete(id); reject(error); }
            });
            this.consecutiveFailures = 0;
            root.AnonymousInspectorDiagnostics?.log("debug", "WebSocketStorageAdapter", "request-completed", { operation, durationMs: Number(((root.performance?.now?.() ?? Date.now()) - started).toFixed(2)) });
            return result;
        }
        validateStore(store) { if (!stores.includes(store)) throw new Error("Unknown WebSocket data collection: " + store); return store; }
        async testConnection() { return this.send("health"); }
        async get(store, key) { this.validateStore(store); this.validateKey(key); const result = await this.send("store.get", { store, key: String(key) }); return result?.found ? result.value : undefined; }
        async put(store, key, value) { this.validateStore(store); this.validateKey(key); if (value === undefined) throw new Error("Cannot store undefined values."); await this.send("store.put", { store, key: String(key), value }); return key; }
        async delete(store, key) { this.validateStore(store); this.validateKey(key); const result = await this.send("store.delete", { store, key: String(key) }); return result?.deleted === true; }
        async getAll(store) { this.validateStore(store); const result = await this.send("store.getAll", { store }); return Array.isArray(result?.items) ? result.items.map(item => item.value) : []; }
        async clear(store) { this.validateStore(store); const result = await this.send("store.clear", { store }); return result?.cleared === true; }
        async getDatabaseInfo() { return this.send("database.info"); }
        async batch(operations) {
            if (!Array.isArray(operations) || !operations.length || operations.length > 100) throw new Error("WebSocket batch must contain 1–100 operations.");
            const wireOperations = operations.map(item => {
                const map = { get: "store.get", put: "store.put", delete: "store.delete", getAll: "store.getAll", clear: "store.clear" };
                const operation = map[item.type];
                if (!operation) throw new Error("Unsupported WebSocket batch operation: " + item.type);
                const payload = { store: item.store };
                if (item.type !== "getAll" && item.type !== "clear") payload.key = String(item.key);
                if (item.type === "put") payload.value = item.value;
                return { operation, payload };
            });
            const response = await this.send("batch", { operations: wireOperations });
            return (response?.results || []).map(item => item.success
                ? { success: true, value: item.payload }
                : { success: false, error: item.error || "Batch operation failed." });
        }
        async runBenchmark(options = {}) {
            const iterations = Math.max(1, Math.min(30, Number(options.iterations) || 5));
            const concurrency = Math.max(1, Math.min(16, Number(options.concurrency) || 2));
            const selectedStores = [...new Set((options.stores || ["metadata", "resources", "scans", "findings", "moduleData"]).filter(x => stores.includes(x)))];
            const sizes = [...new Set((options.payloadSizes || [256, 1024, 10240, 102400]).map(Number).filter(x => Number.isInteger(x) && x >= 0 && x <= 102400))];
            if (!selectedStores.length || !sizes.length) throw new Error("Benchmark requires valid stores and payload sizes.");
            const samples = { put: [], get: [], delete: [] }, errors = [];
            const measure = async (kind, operation) => { const start = root.performance?.now?.() ?? Date.now(); const value = await operation(); samples[kind].push((root.performance?.now?.() ?? Date.now()) - start); return value; };
            const started = root.performance?.now?.() ?? Date.now();
            const worker = async id => { for (let i = 0; i < iterations; i++) {
                const store = selectedStores[(id + i - 1) % selectedStores.length], size = sizes[(id + i - 1) % sizes.length];
                const key = "__aih_ws_benchmark__:" + Date.now().toString(36) + ":" + id + ":" + i + ":" + Math.random().toString(36).slice(2);
                const value = { marker: "aih-websocket-benchmark", worker: id, index: i, payloadSize: size, payload: "x".repeat(size) };
                try { await measure("put", () => this.put(store, key, value)); const loaded = await measure("get", () => this.get(store, key)); if (loaded?.marker !== value.marker || loaded?.payloadSize !== size) throw new Error("Read-after-write verification failed."); }
                catch (error) { errors.push("Worker " + id + ", " + store + ": " + error.message); }
                finally { try { await measure("delete", () => this.delete(store, key)); } catch (error) { errors.push("Cleanup failed: " + error.message); } }
            } };
            await Promise.all(Array.from({ length: concurrency }, (_, index) => worker(index + 1)));
            const durationMs = Math.max(0.01, (root.performance?.now?.() ?? Date.now()) - started);
            const summarize = values => { const sorted = [...values].sort((a,b)=>a-b); if (!sorted.length) return { count: 0 }; const at = p => sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)]; return { count: sorted.length, avgMs: Number((sorted.reduce((a,b)=>a+b,0)/sorted.length).toFixed(2)), p50Ms: Number(at(.5).toFixed(2)), p95Ms: Number(at(.95).toFixed(2)), maxMs: Number(sorted[sorted.length-1].toFixed(2)) }; };
            const requestCount = Object.values(samples).reduce((total, list) => total + list.length, 0);
            return { configuration: { iterationsPerWorker: iterations, concurrency, stores: selectedStores, payloadSizes: sizes }, metrics: Object.fromEntries(Object.entries(samples).map(([key, value]) => [key, summarize(value)])), durationMs: Number(durationMs.toFixed(2)), throughput: { requestsPerSecond: Number((requestCount / (durationMs / 1000)).toFixed(2)), crudCyclesPerSecond: Number((iterations * concurrency / (durationMs / 1000)).toFixed(2)) }, errors };
        }
        async destroy() {
            this.initialized = false;
            this.destroyed = true;
            if (this.reconnectTimer !== null) root.clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
            this.stopHeartbeat();
            this.failPending(new Error("WebSocket adapter destroyed."));
            const socket = this.socket;
            this.socket = null;
            if (socket && socket.readyState < root.WebSocket.CLOSING) socket.close(1000, "Adapter shutdown");
            this.endpoint = ""; this.token = ""; this.socketUrl = ""; this.connectionState = "unknown";
        }
    }
    root.AnonymousInspectorWebSocketStorageAdapter = WebSocketStorageAdapter;
})(globalThis);
