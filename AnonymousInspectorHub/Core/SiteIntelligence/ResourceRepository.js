
(function (root) {
    "use strict";

    class ResourceRepository {
        constructor(options = {}) {
            if (!options.storage) {
                throw new Error(
                    "ResourceRepository requires StorageManager."
                );
            }

            this.storage = options.storage;

            this.origin = null;
            this.storageKey = null;
            this.recordIndexKey = null;
            this.recordKeyPrefix = null;
            this.recordIndex = new Set();

            this.records = new Map();

            this.initialized = false;
            this.initializePromise = null;
            this.writeQueue = Promise.resolve();
            this.pendingWrites = 0;
            this.indexDirty = false;
            this.indexSaveTimer = null;
            this.indexRetryCount = 0;
        }

        // --------------------------------------------------
        // INITIALIZATION
        // --------------------------------------------------

        async initialize(options = {}) {
            if (this.initialized) {
                return this;
            }

            if (this.initializePromise) {
                return this.initializePromise;
            }

            this.initializePromise =
                this.initializeRepository(options);

            try {
                return await this.initializePromise;
            } finally {
                this.initializePromise = null;
            }
        }

        async initializeRepository(options) {
            const origin =
                options.origin ||
                (
                    typeof location !== "undefined"
                        ? location.origin
                        : null
                );

            if (!origin) {
                throw new Error(
                    "ResourceRepository requires a valid origin."
                );
            }

            let normalizedOrigin;

            try {
                normalizedOrigin = new URL(origin).origin;
            } catch {
                throw new Error("Invalid repository origin.");
            }

            this.origin = normalizedOrigin;

            this.storageKey =
                "site-intelligence:resources:" +
                encodeURIComponent(this.origin);

            this.recordIndexKey = this.storageKey + ":index:v2";
            this.recordKeyPrefix = this.storageKey + ":record:v2:";
            this.recordIndex = new Set();

            const index = await this.storage.getMetadata(this.recordIndexKey);

            if (Array.isArray(index)) {
                for (let offset = 0; offset < index.length; offset += 8) {
                    const batch = index.slice(offset, offset + 8);
                    const values = await Promise.all(batch.map(async url => {
                        if (typeof url !== "string") return null;
                        try {
                            const key = this.normalizeUrl(url);
                            if (key !== url) return null;
                            const record = await this.storage.getMetadata(this.getRecordStorageKey(key));
                            return record && typeof record === "object" && record.url === key
                                ? [key, record]
                                : null;
                        } catch {
                            return null;
                        }
                    }));
                    for (const entry of values) {
                        if (!entry) continue;
                        this.records.set(entry[0], entry[1]);
                        this.recordIndex.add(entry[0]);
                    }
                }
            } else {
                // Keep the legacy snapshot until all individual records and
                // the new index have been persisted successfully.
                const legacy = await this.storage.getMetadata(this.storageKey);
                if (legacy && typeof legacy === "object" && !Array.isArray(legacy)) {
                    const entries = Object.entries(legacy);
                    for (let offset = 0; offset < entries.length; offset += 8) {
                        const batch = entries.slice(offset, offset + 8);
                        await Promise.all(batch.map(async ([key, record]) => {
                            if (!record || typeof record !== "object" || !record.url) return;
                            let normalized;
                            try { normalized = this.normalizeUrl(record.url); } catch { return; }
                            if (normalized !== key) return;
                            this.records.set(key, record);
                            this.recordIndex.add(key);
                            await this.storage.saveMetadata(this.getRecordStorageKey(key), record);
                        }));
                    }
                    await this.storage.saveMetadata(this.recordIndexKey, [...this.recordIndex]);
                    await this.storage.deleteMetadata(this.storageKey);
                }
            }

            this.initialized = true;

            return this;
        }

        ensureInitialized() {
            if (!this.initialized) {
                throw new Error(
                    "ResourceRepository has not been initialized."
                );
            }
        }

        // --------------------------------------------------
        // URL NORMALIZATION
        // --------------------------------------------------

        normalizeUrl(value) {
            if (
                typeof value !== "string" ||
                !value.trim()
            ) {
                throw new Error("Invalid resource URL.");
            }

            let url;

            try {
                url = new URL(value, this.origin + "/");
            } catch {
                throw new Error("Invalid resource URL.");
            }

            if (!["http:", "https:"].includes(url.protocol)) {
                throw new Error("Only HTTP and HTTPS resources are allowed.");
            }

            if (url.username || url.password) {
                throw new Error("Resource URLs containing credentials are not allowed.");
            }

            url.hash = "";

            return url.href;
        }

        validateOrigin(url) {
            const parsed = new URL(url);

            if (parsed.origin !== this.origin) {
                throw new Error(
                    "Resource URL is outside the repository origin."
                );
            }

            return true;
        }

        // --------------------------------------------------
        // RECORD HELPERS
        // --------------------------------------------------

        cloneRecord(record) {
            const cloneValue = value => {
                if (
                    value === null ||
                    typeof value !== "object"
                ) {
                    return value;
                }

                if (typeof structuredClone === "function") {
                    try {
                        return structuredClone(value);
                    } catch {
                        // Fall through to JSON cloning.
                    }
                }

                try {
                    return JSON.parse(JSON.stringify(value));
                } catch {
                    return Array.isArray(value)
                        ? [...value]
                        : { ...value };
                }
            };

            return {
                ...record,

                tags: Array.isArray(record.tags)
                    ? [...record.tags]
                    : [],

                sources: Array.isArray(record.sources)
                    ? [...record.sources]
                    : [],

                headers: cloneValue(record.headers || {}),
                metadata: cloneValue(record.metadata || {}),
                analysis: cloneValue(record.analysis ?? null)
            };
        }

        createRecord(url, data = {}) {
            const now = new Date().toISOString();

            return {
                ...data,

                url,
                origin: this.origin,

                discoveredAt:
                    data.discoveredAt || now,

                validatedAt:
                    data.validatedAt || null,

                analyzedAt:
                    data.analyzedAt || null,

                lastSeenAt: now,

                status:
                    data.status || "discovered",

                httpStatus:
                    data.httpStatus ?? null,

                contentType:
                    data.contentType ?? null,

                contentLength:
                    data.contentLength ?? null,

                headers:
                    data.headers || {},

                tags:
                    Array.isArray(data.tags)
                        ? [...new Set(data.tags)]
                        : [],

                sources:
                    Array.isArray(data.sources)
                        ? [...new Set(data.sources)]
                        : [],

                analysis:
                    data.analysis ?? null,

                metadata:
                    data.metadata || {}
            };
        }

        // --------------------------------------------------
        // PERSISTENCE
        // --------------------------------------------------

        getRecordStorageKey(url) {
            return this.recordKeyPrefix + encodeURIComponent(url);
        }

        scheduleIndexSave(isRetry = false, delay = 250) {
            this.indexDirty = true;
            if (!isRetry) this.indexRetryCount = 0;
            if (this.indexSaveTimer) return;

            this.indexSaveTimer = setTimeout(() => {
                this.indexSaveTimer = null;
                this.flushIndex().catch(error => {
                    this.indexRetryCount++;
                    console.error("[ResourceRepository] Index persistence failed:", {
                        attempt: this.indexRetryCount,
                        error
                    });

                    // Keep the index dirty and retry a bounded number of times.
                    // A later repository mutation will start a fresh retry cycle.
                    if (this.indexRetryCount <= 3) {
                        const retryDelay = Math.min(
                            1000 * (2 ** (this.indexRetryCount - 1)),
                            8000
                        );
                        this.scheduleIndexSave(true, retryDelay);
                    }
                });
            }, delay);
        }

        flushIndex() {
            if (this.indexSaveTimer) {
                clearTimeout(this.indexSaveTimer);
                this.indexSaveTimer = null;
            }
            if (!this.indexDirty) return this.writeQueue;
            const operation = async () => {
                if (!this.indexDirty) return;
                await this.storage.saveMetadata(this.recordIndexKey, [...this.recordIndex]);
                this.indexDirty = false;
                this.indexRetryCount = 0;
            };
            const queued = this.writeQueue.then(operation, operation);
            this.writeQueue = queued;
            return queued;
        }

        persist(url) {
            this.ensureInitialized();
            const key = this.normalizeUrl(url);
            const operation = async () => {
                const record = this.records.get(key);
                if (!record) return false;
                await this.storage.saveMetadata(this.getRecordStorageKey(key), record);
                return true;
            };

            this.pendingWrites++;
            const queued = this.writeQueue.then(operation, operation);
            this.writeQueue = queued.finally(() => {
                this.pendingWrites = Math.max(0, this.pendingWrites - 1);
            });
            return this.writeQueue;
        }

        // --------------------------------------------------
        // RESOURCE ACCESS
        // --------------------------------------------------

        // Internal-reference reads are exposed only through the repository API.
        // Consumers must not retain these records in a second store.
        getReference(url) {
            this.ensureInitialized();
            const key = this.normalizeUrl(url);
            this.validateOrigin(key);
            return this.records.get(key) || null;
        }

        getAllReferences() {
            this.ensureInitialized();
            return [...this.records.values()];
        }

        async get(url) {
            this.ensureInitialized();

            const normalizedUrl = this.normalizeUrl(url);

            this.validateOrigin(normalizedUrl);

            const record = this.records.get(normalizedUrl);

            return record
                ? this.cloneRecord(record)
                : null;
        }

        async getStructureRecords() {
            this.ensureInitialized();

            return [...this.records.values()].map(record => ({
                url: record.url,
                origin: record.origin,
                status: record.status,
                httpStatus: record.httpStatus,
                contentType: record.contentType,
                contentLength: record.contentLength,
                discoveredAt: record.discoveredAt,
                validatedAt: record.validatedAt,
                lastSeenAt: record.lastSeenAt,
                tags: Array.isArray(record.tags) ? [...record.tags] : [],
                sources: Array.isArray(record.sources) ? [...record.sources] : [],
                metadata: record.metadata?.directoryListing === true
                    ? { directoryListing: true }
                    : {}
            }));
        }

        async getAll() {
            this.ensureInitialized();

            return [...this.records.values()].map(
                record => this.cloneRecord(record)
            );
        }

        async has(url) {
            return Boolean(await this.get(url));
        }

        // --------------------------------------------------
        // RESOURCE INSERT / UPDATE
        // --------------------------------------------------

        async upsert(url, updates = {}) {
            this.ensureInitialized();

            if (
                !updates ||
                typeof updates !== "object" ||
                Array.isArray(updates)
            ) {
                throw new Error("Invalid resource updates.");
            }

            const normalizedUrl = this.normalizeUrl(url);

            this.validateOrigin(normalizedUrl);

            const existing =
                this.records.get(normalizedUrl);

            const now = new Date().toISOString();

            const record = existing
                ? {
                    ...existing,
                    ...updates,

                    url: normalizedUrl,
                    origin: this.origin,
                    lastSeenAt: now,

                    metadata: {
                        ...(existing.metadata || {}),
                        ...(updates.metadata || {})
                    },

                    analysis:
                        Object.prototype.hasOwnProperty.call(
                            updates,
                            "analysis"
                        )
                            ? updates.analysis
                            : existing.analysis
                }
                : this.createRecord(
                    normalizedUrl,
                    updates
                );

            record.tags = [
                ...new Set([
                    ...(existing?.tags || []),
                    ...(updates.tags || [])
                ])
            ];

            record.sources = [
                ...new Set([
                    ...(existing?.sources || []),
                    ...(updates.sources || [])
                ])
            ];

            record.headers = updates.headers && typeof updates.headers === "object"
                ? { ...updates.headers }
                : { ...(existing?.headers || {}) };

            this.records.set(normalizedUrl, record);
            if (!this.recordIndex.has(normalizedUrl)) {
                this.recordIndex.add(normalizedUrl);
                this.scheduleIndexSave();
            }

            await this.persist(normalizedUrl);

            return this.cloneRecord(record);
        }

        async remove(url) {
            this.ensureInitialized();
            const normalizedUrl = this.normalizeUrl(url);
            this.validateOrigin(normalizedUrl);
            const removed = this.records.delete(normalizedUrl);
            if (!removed) return false;

            this.recordIndex.delete(normalizedUrl);
            this.scheduleIndexSave();
            const operation = () => this.storage.deleteMetadata(this.getRecordStorageKey(normalizedUrl));
            const queued = this.writeQueue.then(operation, operation);
            this.writeQueue = queued;
            await queued;
            return true;
        }

        async clear() {
            this.ensureInitialized();

            if (this.indexSaveTimer) { clearTimeout(this.indexSaveTimer); this.indexSaveTimer = null; }
            await this.writeQueue;
            const keys = [...this.recordIndex];
            for (let offset = 0; offset < keys.length; offset += 32) {
                await Promise.all(keys.slice(offset, offset + 32).map(url =>
                    this.storage.deleteMetadata(this.getRecordStorageKey(url))
                ));
            }
            this.records.clear();
            this.recordIndex.clear();
            this.indexDirty = false;
            this.indexRetryCount = 0;
            await Promise.all([
                this.storage.deleteMetadata(this.recordIndexKey),
                this.storage.deleteMetadata(this.storageKey)
            ]);

            return true;
        }

        // --------------------------------------------------
        // DISCOVERY
        // --------------------------------------------------

        async registerDiscovery(url, options = {}) {
            return this.upsert(url, {
                status: "discovered",

                sources: options.source
                    ? [options.source]
                    : [],

                tags: options.tags || [],
                metadata: options.metadata || {}
            });
        }

        // --------------------------------------------------
        // VALIDATION
        // --------------------------------------------------

        async registerValidation(url, result = {}) {
            const now = new Date().toISOString();

            return this.upsert(url, {
                status: result.status || "validated",
                validatedAt: now,

                httpStatus:
                    result.httpStatus ?? null,

                contentType:
                    result.contentType ?? null,

                contentLength:
                    result.contentLength ?? null,

                semanticStatus:
                    result.semanticStatus ?? null,

                responseClassification:
                    result.responseClassification ?? null,

                headers:
                    result.headers || {},

                tags: result.tags || [],

                metadata: result.metadata || {},

                sources: result.source
                    ? [result.source]
                    : []
            });
        }

        // --------------------------------------------------
        // ANALYSIS
        // --------------------------------------------------

        async registerAnalysis(url, result = {}) {
            return this.upsert(url, {
                status: "analyzed",
                analyzedAt: new Date().toISOString(),

                analysis: result.analysis ?? null,

                tags: result.tags || [],

                metadata: result.metadata || {}
            });
        }

        // --------------------------------------------------
        // EXPIRATION
        // --------------------------------------------------

        parseTTL(ttl) {
            const values = {
                "1h": 60 * 60 * 1000,
                "6h": 6 * 60 * 60 * 1000,
                "12h": 12 * 60 * 60 * 1000,
                "1d": 24 * 60 * 60 * 1000,
                "3d": 3 * 24 * 60 * 60 * 1000,
                "7d": 7 * 24 * 60 * 60 * 1000,
                "30d": 30 * 24 * 60 * 60 * 1000,
                "90d": 90 * 24 * 60 * 60 * 1000
            };

            if (
                ttl === "always" ||
                ttl === "permanent"
            ) {
                return ttl;
            }

            if (
                Object.prototype.hasOwnProperty.call(
                    values,
                    ttl
                )
            ) {
                return values[ttl];
            }

            throw new Error("Invalid resource TTL: " + ttl);
        }

        isFresh(record, stage = "validation", ttl = "7d") {
            if (!record || typeof record !== "object") {
                return false;
            }

            const timestampField = {
                discovery: "discoveredAt",
                validation: "validatedAt",
                analysis: "analyzedAt"
            }[stage];

            if (!timestampField) {
                throw new Error(
                    "Unknown resource stage: " + stage
                );
            }

            const timestamp = record[timestampField];

            if (!timestamp) {
                return false;
            }

            const parsedTime = Date.parse(timestamp);

            if (!Number.isFinite(parsedTime)) {
                return false;
            }

            const duration = this.parseTTL(ttl);

            if (duration === "always") {
                return false;
            }

            if (duration === "permanent") {
                return true;
            }

            return Date.now() - parsedTime < duration;
        }

        async isResourceFresh(
            url,
            stage = "validation",
            ttl = "7d"
        ) {
            const record = await this.get(url);

            return this.isFresh(
                record,
                stage,
                ttl
            );
        }

        // --------------------------------------------------
        // STATUS
        // --------------------------------------------------

        getStatus() {
            this.ensureInitialized();

            return {
                initialized: this.initialized,
                origin: this.origin,
                totalResources: this.records.size,
                pendingWrites: this.pendingWrites
            };
        }

        // --------------------------------------------------
        // SHUTDOWN
        // --------------------------------------------------

        async destroy() {
            if (!this.initialized) {
                return;
            }

            await this.flushIndex();
            await this.writeQueue;

            this.records.clear();

            this.origin = null;
            this.storageKey = null;
            this.recordIndexKey = null;
            this.recordKeyPrefix = null;
            this.recordIndex.clear();
            this.initialized = false;
        }
    }

    root.AnonymousInspectorResourceRepository =
        ResourceRepository;

})(globalThis);
