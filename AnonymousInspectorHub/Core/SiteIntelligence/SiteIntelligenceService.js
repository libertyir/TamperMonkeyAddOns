(function (root) {
    "use strict";

    // SiteIntelligence is deliberately a repository facade. It never
    // performs requests, scans, content analysis, or builds presentation trees.
    class SiteIntelligenceService {
        constructor(options = {}) {
            if (!options.storage) {
                throw new Error("SiteIntelligenceService requires StorageManager.");
            }
            this.storage = options.storage;
            this.origin = options.origin || (
                typeof location !== "undefined" ? location.origin : null
            );
            this.repository = null;
            this.initialized = false;
            this.destroyed = false;
            this.initializePromise = null;
            this.listeners = new Map();
        }

        async initialize(options = {}) {
            if (this.initialized) return this;
            if (this.destroyed) throw new Error("SiteIntelligenceService has been destroyed.");
            if (this.initializePromise) return this.initializePromise;
            this.initializePromise = this.initializeRepository(options);
            try { return await this.initializePromise; }
            finally { this.initializePromise = null; }
        }

        async initializeRepository(options) {
            const origin = options.origin || this.origin;
            if (!origin) throw new Error("SiteIntelligenceService requires a valid origin.");
            this.origin = new URL(origin).origin;
            const RepositoryClass = root.AnonymousInspectorResourceRepository;
            if (typeof RepositoryClass !== "function") {
                throw new Error("ResourceRepository is not loaded.");
            }
            const repository = new RepositoryClass({ storage: this.storage });
            await repository.initialize({ origin: this.origin });
            if (this.destroyed) {
                repository.destroy?.();
                throw new Error("SiteIntelligenceService has been destroyed.");
            }
            this.repository = repository;
            this.initialized = true;
            this.emit("repository:initialized", { origin: this.origin });
            return this;
        }

        ensureInitialized() {
            if (!this.initialized || this.destroyed || !this.repository) {
                throw new Error("SiteIntelligence repository is not initialized.");
            }
        }

        on(eventName, callback) {
            if (typeof eventName !== "string" || !eventName.trim()) {
                throw new Error("Invalid event name.");
            }
            if (typeof callback !== "function") {
                throw new Error("Event callback must be a function.");
            }
            if (!this.listeners.has(eventName)) this.listeners.set(eventName, new Set());
            this.listeners.get(eventName).add(callback);
            return () => this.off(eventName, callback);
        }

        off(eventName, callback) {
            const callbacks = this.listeners.get(eventName);
            if (!callbacks) return false;
            const removed = callbacks.delete(callback);
            if (!callbacks.size) this.listeners.delete(eventName);
            return removed;
        }

        emit(eventName, data = {}) {
            const event = {
                type: eventName,
                origin: this.origin,
                timestamp: new Date().toISOString(),
                data
            };
            for (const callback of [
                ...(this.listeners.get(eventName) || []),
                ...(this.listeners.get("*") || [])
            ]) {
                try { callback(event); }
                catch (error) {
                    console.error("[SiteIntelligence] Repository listener failed:", eventName, error);
                }
            }
        }

        async registerResource(url, options = {}) {
            this.ensureInitialized();
            const record = await this.repository.registerDiscovery(url, {
                source: options.source || null,
                tags: options.tags || [],
                metadata: options.metadata || {}
            });
            this.emit("resource:registered", { url: record.url, record });
            return record;
        }

        async registerResources(resources, options = {}) {
            this.ensureInitialized();
            if (!Array.isArray(resources)) throw new Error("Resources must be an array.");
            const unique = new Map();
            for (const item of resources) {
                const url = typeof item === "string" ? item : item?.url;
                if (typeof url !== "string") continue;
                const normalized = this.repository.normalizeUrl(url);
                this.repository.validateOrigin(normalized);
                const previous = unique.get(normalized) || {};
                unique.set(normalized, {
                    ...previous,
                    ...(item && typeof item === "object" ? item : {}),
                    url: normalized
                });
            }
            const records = [];
            for (const item of unique.values()) {
                records.push(await this.registerResource(item.url, {
                    ...options,
                    ...item,
                    source: item.source || options.source,
                    tags: item.tags || options.tags,
                    metadata: item.metadata || options.metadata
                }));
            }
            return records;
        }

        discover(url, options = {}) { return this.registerResource(url, options); }
        discoverMany(resources, options = {}) { return this.registerResources(resources, options); }

        async upsertResource(url, updates = {}) {
            this.ensureInitialized();
            const record = await this.repository.upsert(url, updates);
            this.emit("resource:updated", { url: record.url, record });
            return record;
        }

        async removeResource(url) {
            this.ensureInitialized();
            const removed = await this.repository.remove(url);
            if (removed) this.emit("resource:removed", { url });
            return removed;
        }

        getResourceReference(url) {
            this.ensureInitialized();
            return this.repository.getReference(url);
        }

        getAllResourceReferences() {
            this.ensureInitialized();
            return this.repository.getAllReferences();
        }

        getResource(url) { this.ensureInitialized(); return this.repository.get(url); }
        getAllResources() { this.ensureInitialized(); return this.repository.getAll(); }
        hasResource(url) { this.ensureInitialized(); return this.repository.has(url); }
        isResourceFresh(url, ttl = "7d") {
            this.ensureInitialized();
            return this.repository.isResourceFresh(url, "validation", ttl);
        }

        async getResourcesByStatus(status) {
            this.ensureInitialized();
            return (await this.repository.getAll()).filter(record => record.status === status);
        }

        async getResourcesBySource(source) {
            this.ensureInitialized();
            return (await this.repository.getAll()).filter(record =>
                Array.isArray(record.sources) && record.sources.includes(source)
            );
        }

        getStatistics() {
            this.ensureInitialized();
            return this.repository.getStatus();
        }

        getStatus() {
            return {
                initialized: this.initialized,
                destroyed: this.destroyed,
                origin: this.origin,
                resources: this.repository?.getStatus?.().totalResources || 0
            };
        }

        destroy() {
            if (this.destroyed) return;
            this.destroyed = true;
            this.initialized = false;
            this.repository?.destroy?.();
            this.repository = null;
            this.listeners.clear();
            this.origin = null;
        }
    }

    root.AnonymousInspectorSiteIntelligenceService = SiteIntelligenceService;
})(globalThis);
