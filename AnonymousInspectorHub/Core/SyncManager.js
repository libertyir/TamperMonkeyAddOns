/* Durable, local-first, client-to-server synchronization. */
(function (root) {
    "use strict";

    class SyncManager {
        constructor(options = {}) {
            if (!options.storage || !options.gm) throw new Error("SyncManager requires local storage and GM APIs.");
            this.storage = options.storage;
            this.gm = options.gm;
            this.adapter = options.adapter || new root.AnonymousInspectorRestSyncAdapter({ request: this.gm.xmlHttpRequest });
            this.configKey = "aih_sync_config";
            this.clientKey = "aih_sync_client_id";
            this.queueKey = "aih_sync_queue_v1";
            this.stateKey = "aih_sync_state_v1";
            this.config = { enabled: false, endpoint: "", token: "" };
            this.clientId = null;
            this.queue = [];
            this.state = { lastSyncAt: null, lastError: null };
            this.unsubscribe = null;
            this.flushPromise = null;
            this.ready = false;
        }

        async initialize() {
            this.config = Object.assign(this.config, await this.gm.getValue(this.configKey, {}));
            this.clientId = await this.gm.getValue(this.clientKey, null);
            if (!this.clientId) {
                this.clientId = this.createId();
                await this.gm.setValue(this.clientKey, this.clientId);
            }
            this.queue = await this.gm.getValue(this.queueKey, []);
            if (!Array.isArray(this.queue)) this.queue = [];
            this.state = Object.assign(this.state, await this.gm.getValue(this.stateKey, {}));
            this.unsubscribe = this.storage.onChange(change => this.handleStorageChange(change));
            this.ready = true;
            if (this.config.enabled && this.queue.length) this.scheduleFlush();
            root.addEventListener?.("online", () => this.scheduleFlush());
            return this.getStatus();
        }

        createId() {
            if (root.crypto?.randomUUID) return root.crypto.randomUUID();
            return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
                const r = Math.random() * 16 | 0;
                return (c === "x" ? r : (r & 3 | 8)).toString(16);
            });
        }

        async persistQueue() {
            await this.gm.setValue(this.queueKey, this.queue);
        }

        async persistState() {
            await this.gm.setValue(this.stateKey, this.state);
        }

        async handleStorageChange(change) {
            if (!change || !["websites", "results", "executions"].includes(change.store)) return;
            if (!["upsert", "delete"].includes(change.operation)) return;
            const key = String(change.key);
            this.queue = this.queue.filter(item => !(item.store === change.store && item.recordId === key));
            this.queue.push({
                eventId: this.createId(),
                clientId: this.clientId,
                store: change.store,
                recordId: key,
                operation: change.operation,
                createdAt: new Date().toISOString(),
                ...(change.operation === "upsert" ? { data: change.value } : {})
            });
            await this.persistQueue();
            if (this.config.enabled) this.scheduleFlush();
        }

        scheduleFlush(delay = 1200) {
            if (!this.ready || !this.config.enabled || !this.queue.length || this.flushPromise) return;
            root.setTimeout(() => {
                this.flush().catch(error => console.warn("[AIH Sync] Background sync failed:", error));
            }, delay);
        }

        async configure(config = {}) {
            const next = {
                enabled: config.enabled === true,
                endpoint: String(config.endpoint || "").trim(),
                token: String(config.token || this.config.token || "").trim()
            };
            if (next.endpoint) this.adapter.normalizeBaseUrl(next.endpoint);
            this.config = next;
            await this.gm.setValue(this.configKey, next);
            if (next.enabled) this.scheduleFlush();
            return this.getStatus();
        }

        async testConnection() {
            this.ensureReady();
            if (!this.config.endpoint) throw new Error("Enter the server base URL first.");
            const response = await this.adapter.health(this.config);
            if (response.success !== true) throw new Error(response.message || "Health check was not accepted.");
            return response;
        }

        async flush() {
            this.ensureReady();
            if (!this.config.enabled) throw new Error("Synchronization is disabled.");
            if (!this.config.endpoint) throw new Error("Server base URL is missing.");
            if (this.flushPromise) return this.flushPromise;

            this.flushPromise = this.flushQueue();
            try { return await this.flushPromise; }
            catch (error) {
                this.state.lastError = error.message;
                await this.persistState();
                throw error;
            } finally {
                this.flushPromise = null;
                if (this.state.lastError && this.config.enabled) {
                    this.retryDelay = Math.min((this.retryDelay || 5000) * 2, 300000);
                    this.scheduleFlush(this.retryDelay);
                }
            }
        }

        async flushQueue() {
            let acknowledged = 0;
            let attempted = 0;
            const batchSize = 100;
            while (this.queue.length) {
                const batch = this.queue.slice(0, batchSize);
                attempted += batch.length;
                const response = await this.adapter.ingest(this.config, this.clientId, batch);
                if (!response || response.success !== true || !Array.isArray(response.acknowledged)) {
                    throw new Error(response?.message || "Server response must include an acknowledged event ID array.");
                }
                const accepted = new Set(response.acknowledged);
                if (!accepted.size) break;
                this.queue = this.queue.filter(item => !accepted.has(item.eventId));
                acknowledged += batch.filter(item => accepted.has(item.eventId)).length;
                await this.persistQueue();
                if (accepted.size < batch.length) break;
            }
            this.state.lastSyncAt = new Date().toISOString();
            this.state.lastError = null;
            this.retryDelay = 5000;
            await this.persistState();
            return { attempted, acknowledged, pending: this.queue.length };
        }

        ensureReady() {
            if (!this.ready) throw new Error("SyncManager is not initialized yet.");
        }

        async getStatus() {
            if (!this.ready) return { ready: false, pending: 0 };
            return {
                ready: true,
                enabled: this.config.enabled,
                endpoint: this.config.endpoint,
                clientId: this.clientId,
                pending: this.queue.length,
                lastSyncAt: this.state.lastSyncAt,
                lastError: this.state.lastError
            };
        }

        async destroy() {
            if (typeof this.unsubscribe === "function") this.unsubscribe();
            this.ready = false;
        }
    }

    root.AnonymousInspectorSyncManager = SyncManager;
})(globalThis);
