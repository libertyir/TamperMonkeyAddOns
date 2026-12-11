(function (root) {
    "use strict";

    const Base = root.AnonymousInspectorStorageAdapter;
    if (typeof Base !== "function") {
        throw new Error("StorageAdapter must be loaded before WebAPIStorageAdapter.");
    }

    const FAILURE_LIMIT = 3;
    const RECOVERY_LIMIT = 2;
    const HEALTH_CHECK_INTERVAL = 30000;

    class WebAPIStorageAdapter extends Base {
        constructor(options = {}) {
            super({ name: "webapi" });
            const gm = options.gm || options;
            this.getGMValue = gm.getValue || null;
            this.xmlHttpRequest = gm.xmlHttpRequest || null;
            this.configKey = options.configKey || "aih_data_provider_config";
            this.endpoint = "";
            this.token = "";
            this.timeout = options.timeout || 15000;
            this.storeNames = [
                "websites", "results", "metadata", "executions",
                "sites", "resources", "scans", "findings", "moduleData",
                "sensitiveData", "sensitiveDataSources"
            ];
            this.consecutiveFailures = 0;
            this.consecutiveSuccesses = 0;
            this.connectionState = "unknown";
            this.healthTimer = null;
            this.healthCheckRunning = false;
        }

        async initialize(override = null) {
            if (this.initialized && !this.destroyed) return this;

            let config = override;
            if (!config) {
                if (!this.getGMValue) {
                    throw new Error("WebAPI adapter requires GM-resident connection settings.");
                }
                config = await this.getGMValue(this.configKey, {});
            }

            const endpoint = typeof config?.endpoint === "string"
                ? config.endpoint.trim().replace(/\/+$/, "")
                : "";
            const token = typeof config?.token === "string" ? config.token.trim() : "";

            let parsed;
            try {
                parsed = new URL(endpoint);
            } catch {
                throw new Error("A valid WebAPI endpoint is required.");
            }

            if (!["http:", "https:"].includes(parsed.protocol)) {
                throw new Error("WebAPI endpoint must use HTTP or HTTPS.");
            }
            if (!token) throw new Error("A Bearer token is required for WebAPI access.");
            if (!this.xmlHttpRequest && typeof root.fetch !== "function") {
                throw new Error("Neither GM_xmlhttpRequest nor Fetch API is available.");
            }

            this.endpoint = endpoint;
            this.token = token;
            this.destroyed = false;
            this.initialized = true;
            this.consecutiveFailures = 0;
            this.connectionState = "checking";
            this.startHealthMonitor();
            return this;
        }

        startHealthMonitor() {
            this.stopHealthMonitor();
            this.checkConnection();
            this.healthTimer = root.setInterval(
                () => this.checkConnection(),
                HEALTH_CHECK_INTERVAL
            );
        }

        stopHealthMonitor() {
            if (this.healthTimer !== null) {
                root.clearInterval(this.healthTimer);
                this.healthTimer = null;
            }
        }

        emitConnectionState(state, error = null) {
            if (this.connectionState === state) return;
            this.connectionState = state;

            if (typeof root.dispatchEvent !== "function" ||
                typeof root.CustomEvent !== "function") return;

            root.dispatchEvent(new root.CustomEvent("aih:storage-connection-state", {
                detail: {
                    provider: "webapi",
                    state,
                    failures: this.consecutiveFailures,
                    threshold: FAILURE_LIMIT,
                    endpoint: this.endpoint,
                    error: error ? String(error.message || error).slice(0, 240) : null
                }
            }));
        }

        markRequestSuccess() {
            this.consecutiveFailures = 0;

            if (this.connectionState === "offline") {
                this.consecutiveSuccesses += 1;
                if (this.consecutiveSuccesses < RECOVERY_LIMIT) return;

                this.consecutiveSuccesses = 0;
                this.emitConnectionState("online");
                console.info("[AIH WebAPI] Connection restored.");
                return;
            }

            this.consecutiveSuccesses = 0;
            this.emitConnectionState("online");
        }

        markRequestFailure(error) {
            this.consecutiveSuccesses = 0;
            this.consecutiveFailures += 1;

            if (
                this.consecutiveFailures >= FAILURE_LIMIT &&
                this.connectionState !== "offline"
            ) {
                this.emitConnectionState("offline", error);
                console.warn(
                    "[AIH WebAPI] Connection unavailable after",
                    this.consecutiveFailures,
                    "consecutive failed requests."
                );
            }
        }

        isConnectionFailure(error) {
            // HTTP 5xx and transport/time-out failures indicate an unavailable API.
            // HTTP 4xx means the server responded (e.g. missing record or bad auth).
            return !Number.isFinite(error?.status) || error.status === 0 || error.status >= 500;
        }

        async checkConnection() {
            if (!this.initialized || this.destroyed || this.healthCheckRunning) return;
            this.healthCheckRunning = true;
            try {
                await this.request("/health", { healthCheck: true });
            } catch {
                // request() updates the shared consecutive-failure state.
            } finally {
                this.healthCheckRunning = false;
            }
        }

        validateStore(store) {
            if (typeof store !== "string" || !this.storeNames.includes(store)) {
                throw new Error("Unknown WebAPI data collection: " + store);
            }
            return store;
        }

        parse(status, text) {
            let payload = null;
            if (text) {
                try { payload = JSON.parse(text); }
                catch { payload = text; }
            }

            if (status < 200 || status >= 300) {
                const error = new Error(
                    payload?.message || payload?.error ||
                    ("WebAPI request failed with HTTP " + status)
                );
                error.status = status;
                throw error;
            }
            return payload;
        }

        async request(path, options = {}) {
            this.ensureInitialized();
            const method = options.method || "GET";
            const headers = { Accept: "application/json", Authorization: "Bearer " + this.token,
                ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}) };
            const body = options.body !== undefined ? JSON.stringify(options.body) : undefined;
            const startedAt = root.performance?.now?.() ?? Date.now();
            let serverTimeMs = null;
            try {
                let result;
                if (this.xmlHttpRequest) {
                    result = await new Promise((resolve, reject) => {
                        this.xmlHttpRequest({ method, url: this.endpoint + path, headers, data: body, timeout: this.timeout,
                            onload: response => {
                                const match = String(response.responseHeaders || "").match(/^x-process-time-ms: *([0-9.]+)/im);
                                if (match) serverTimeMs = Number(match[1]);
                                if (response.status === 204) { resolve(null); return; }
                                try { resolve(this.parse(response.status, response.responseText || "")); }
                                catch (error) { reject(error); }
                            },
                            onerror: () => reject(new Error("WebAPI network request failed.")),
                            ontimeout: () => reject(new Error("WebAPI request timed out.")),
                            onabort: () => reject(new Error("WebAPI request was aborted."))
                        });
                    });
                } else {
                    const controller = typeof AbortController === "function" ? new AbortController() : null;
                    const timeout = controller ? root.setTimeout(() => controller.abort(), this.timeout) : null;
                    try {
                        const response = await root.fetch(this.endpoint + path, { method, headers, body, signal: controller?.signal });
                        const headerValue = response.headers?.get?.("X-Process-Time-ms");
                        if (headerValue !== null && headerValue !== undefined) serverTimeMs = Number(headerValue);
                        result = response.status === 204 ? null : this.parse(response.status, await response.text());
                    } catch (error) {
                        if (error?.name === "AbortError") throw new Error("WebAPI request timed out.");
                        throw error;
                    } finally { if (timeout !== null) root.clearTimeout(timeout); }
                }
                const elapsedMs = (root.performance?.now?.() ?? Date.now()) - startedAt;
                const metrics = { method, path, clientMs: Number(elapsedMs.toFixed(2)),
                    serverMs: Number.isFinite(serverTimeMs) ? serverTimeMs : null,
                    overheadMs: Number.isFinite(serverTimeMs) ? Number(Math.max(0, elapsedMs - serverTimeMs).toFixed(2)) : null };
                this.markRequestSuccess();
                root.AnonymousInspectorDiagnostics?.log("debug", "WebAPIStorageAdapter", "request-completed", { method, path, clientMs: metrics.clientMs, serverMs: metrics.serverMs });
                return options.captureMetrics ? { payload: result, metrics } : result;
            } catch (error) {
                if (this.isConnectionFailure(error)) this.markRequestFailure(error);
                else this.markRequestSuccess();
                root.AnonymousInspectorDiagnostics?.log("error", "WebAPIStorageAdapter", "request-failed", { method, path, status: error?.status || null, message: error?.message });
                throw error;
            }
        }

        async runBenchmark(options = {}) {
            const iterations=Math.max(1,Math.min(30,Number(options.iterations)||5)), concurrency=Math.max(1,Math.min(16,Number(options.concurrency)||2));
            const stores=[...new Set((Array.isArray(options.stores)?options.stores:["metadata","resources","scans","findings","moduleData"]).filter(x=>this.storeNames.includes(x)))];
            const payloadSizes=[...new Set((Array.isArray(options.payloadSizes)?options.payloadSizes:[256,1024,10240,102400]).map(Number).filter(x=>Number.isInteger(x)&&x>=0&&x<=102400))];
            if(!stores.length||!payloadSizes.length) throw new Error("Benchmark requires supported stores and payload sizes (0–102400 bytes).");
            const samples={health:[],database:[],put:[],get:[],delete:[]},errors=[];
            const run=async(label,path,method="GET",body)=>{const r=await this.request(path,{method,...(body!==undefined?{body}:{}),captureMetrics:true});samples[label].push(r.metrics);return r.payload;};
            const summarize=list=>{if(!list.length)return{count:0};const v=list.map(x=>x.clientMs).sort((a,b)=>a-b),p=q=>v[Math.min(v.length-1,Math.ceil(v.length*q)-1)],avg=a=>a.length?Number((a.reduce((s,x)=>s+x,0)/a.length).toFixed(2)):null,s=list.map(x=>x.serverMs).filter(Number.isFinite),o=list.map(x=>x.overheadMs).filter(Number.isFinite);return{count:v.length,avgMs:avg(v),minMs:Number(v[0].toFixed(2)),p50Ms:Number(p(.5).toFixed(2)),p95Ms:Number(p(.95).toFixed(2)),maxMs:Number(v[v.length-1].toFixed(2)),avgServerMs:avg(s),avgOverheadMs:avg(o)};};
            const health=await run("health","/health"),before=await run("database","/database/info");let telemetryAvailable=true;
            try{await this.request("/database/telemetry/reset",{method:"POST"});}catch(e){telemetryAvailable=false;errors.push("SQL telemetry reset unavailable: "+e.message);}
            const started=root.performance?.now?.()??Date.now();
            const worker=async id=>{for(let i=0;i<iterations;i++){const store=stores[(id+i-1)%stores.length],size=payloadSizes[(id+i-1)%payloadSizes.length],key="__aih_benchmark__:"+Date.now().toString(36)+":"+id+":"+i+":"+Math.random().toString(36).slice(2,8),value={marker:"aih-benchmark-v2",worker:id,index:i,store,payloadSize:size,payload:"x".repeat(size)};try{await run("put","/stores/"+encodeURIComponent(store)+"/"+encodeURIComponent(key),"PUT",{value});const loaded=await run("get","/stores/"+encodeURIComponent(store)+"/"+encodeURIComponent(key));if(!loaded||loaded.value?.marker!==value.marker||loaded.value?.payloadSize!==size)throw new Error("Read-after-write verification failed.");}catch(e){errors.push("Worker "+id+", "+store+", "+size+"B, iteration "+(i+1)+": "+e.message);}finally{try{await run("delete","/stores/"+encodeURIComponent(store)+"/"+encodeURIComponent(key),"DELETE");}catch(e){errors.push("Cleanup failed for "+store+": "+e.message);}}}};
            await Promise.all(Array.from({length:concurrency},(_,i)=>worker(i+1)));const elapsed=Math.max(.01,(root.performance?.now?.()??Date.now())-started);let sqlTelemetry=null,after=null;
            if(telemetryAvailable){try{sqlTelemetry=await this.request("/database/telemetry");}catch(e){errors.push("SQL telemetry read failed: "+e.message);}}
            try{after=await this.request("/database/info");}catch(e){errors.push("Post-test database info failed: "+e.message);}
            const requestCount=samples.put.length+samples.get.length+samples.delete.length,beforeCounts=before?.recordCounts||{},afterCounts=after?.recordCounts||{},cleanupStatus=Object.fromEntries(stores.map(s=>[s,beforeCounts[s]===afterCounts[s]]));
            return{health,database:after||before,configuration:{iterationsPerWorker:iterations,concurrency,stores,payloadSizes,totalCrudCycles:iterations*concurrency,requestedOperationsPerCycle:3},metrics:Object.fromEntries(Object.entries(samples).map(([k,v])=>[k,summarize(v)])),sqlTelemetry,durationMs:Number(elapsed.toFixed(2)),throughput:{httpRequestsPerSecond:Number((requestCount/(elapsed/1000)).toFixed(2)),crudCyclesPerSecond:Number((iterations*concurrency/(elapsed/1000)).toFixed(2))},recordCounts:{before:beforeCounts,after:afterCounts,cleanupStatus},errors,note:"SQL timing measures DBAPI cursor execution, not connection acquisition or pure server CPU. Pool checkout counters are reported; pool wait time is not measured. HTTP overhead is the client round-trip remainder and is not network-only."};
        }
        testConnection() {
            return this.request("/health");
        }

        async get(store, key) {
            this.validateStore(store);
            this.validateKey(key);
            try {
                const payload = await this.request(
                    "/stores/" + encodeURIComponent(store) + "/" + encodeURIComponent(String(key))
                );
                return payload && typeof payload === "object" &&
                    Object.prototype.hasOwnProperty.call(payload, "value")
                    ? payload.value
                    : payload;
            } catch (error) {
                if (error.status === 404) return undefined;
                throw error;
            }
        }

        async put(store, key, value) {
            this.validateStore(store);
            this.validateKey(key);
            if (value === undefined) throw new Error("Cannot store undefined values.");
            await this.request(
                "/stores/" + encodeURIComponent(store) + "/" + encodeURIComponent(String(key)),
                { method: "PUT", body: { value } }
            );
            return key;
        }

        async delete(store, key) {
            this.validateStore(store);
            this.validateKey(key);
            try {
                await this.request(
                    "/stores/" + encodeURIComponent(store) + "/" + encodeURIComponent(String(key)),
                    { method: "DELETE" }
                );
                return true;
            } catch (error) {
                if (error.status === 404) return false;
                throw error;
            }
        }

        async getAll(store) {
            this.validateStore(store);
            const payload = await this.request("/stores/" + encodeURIComponent(store));
            const items = Array.isArray(payload) ? payload : payload?.items;
            if (!Array.isArray(items)) {
                throw new Error("WebAPI collection response must contain an items array.");
            }
            return items.map(item =>
                item && typeof item === "object" &&
                Object.prototype.hasOwnProperty.call(item, "value")
                    ? item.value
                    : item
            );
        }

        async clear(store) {
            this.validateStore(store);
            await this.request("/stores/" + encodeURIComponent(store), { method: "DELETE" });
            return true;
        }

        async getDatabaseInfo() {
            try {
                return await this.request("/database/info");
            } catch (error) {
                if (error.status === 404) {
                    return { name: this.endpoint, type: "WebAPI", stores: [...this.storeNames] };
                }
                throw error;
            }
        }

        async destroy() {
            this.stopHealthMonitor();
            this.endpoint = "";
            this.token = "";
            this.consecutiveFailures = 0;
            this.connectionState = "unknown";
            this.initialized = false;
            this.destroyed = true;
        }
    }

    root.AnonymousInspectorWebAPIStorageAdapter = WebAPIStorageAdapter;
})(globalThis);
