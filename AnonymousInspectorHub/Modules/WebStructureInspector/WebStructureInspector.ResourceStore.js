(function (root) {
    "use strict";

    const ns = root.AnonymousInspectorWebStructure =
        root.AnonymousInspectorWebStructure || {};

    class ResourceStore {
        constructor(Framework, origin) {
            this.Framework = Framework;
            this.origin = new URL(origin).origin;
            this.storageKey = "web-structure-tree:" + this.origin;

            ns.stores = ns.stores || new Map();

            if (!ns.stores.has(this.origin)) {
                ns.stores.set(this.origin, new Map());
            }

            this.records = ns.stores.get(this.origin);
            this.version = 1;
            this.maxRecords = 5000;
            this.statusPriority = {
                observed: 1,
                guessed: 2,
                verified: 3,
                confirmed: 4
            };
        }

        normalizeUrl(rawUrl) {
            try {
                const url = new URL(rawUrl, this.origin);

                if (url.origin !== this.origin) return null;
                if (!["http:", "https:"].includes(url.protocol)) return null;
                if (url.username || url.password) return null;

                url.search = "";
                url.hash = "";

                return url.href;
            } catch {
                return null;
            }
        }

        getKey(url) {
            const normalized = this.normalizeUrl(url);
            if (!normalized) return null;

            return new URL(normalized).pathname;
        }

        normalizeArray(value) {
            if (!Array.isArray(value)) return [];

            return [...new Set(
                value.filter(item =>
                    typeof item === "string" && item.length > 0
                )
            )];
        }

        loadRecord(record) {
            if (!record || typeof record.url !== "string") return;

            const url = this.normalizeUrl(record.url);
            if (!url) return;

            const key = this.getKey(url);
            if (!key) return;

            const previous = this.records.get(key) || {};
            const sources = new Set([
                ...this.normalizeArray(previous.sources),
                ...this.normalizeArray(record.sources)
            ]);

            const tags = new Set([
                ...this.normalizeArray(previous.tags),
                ...this.normalizeArray(record.tags)
            ]);

            const now = new Date().toISOString();

            const normalized = {
                ...previous,
                ...record,
                url,
                path: key,
                sources: [...sources],
                tags: [...tags],
                firstSeen: previous.firstSeen || record.firstSeen || now,
                lastSeen: record.lastSeen || previous.lastSeen || now
            };

            this.records.delete(key);
            this.records.set(key, normalized);
        }

        async load() {
            // This map is shared by origin; never retain data when no
            // persisted snapshot exists (especially after Refresh).
            this.records.clear();

            const saved = await this.Framework.Storage.getMetadata(
                this.storageKey
            );

            if (
                !saved ||
                saved.version !== this.version ||
                !Array.isArray(saved.records)
            ) {
                return;
            }

            for (const record of saved.records.slice(-this.maxRecords)) {
                this.loadRecord(record);
            }
        }

        async save() {
            const records = [...this.records.values()];

            await this.Framework.Storage.saveMetadata(
                this.storageKey,
                {
                    version: this.version,
                    origin: this.origin,
                    updatedAt: new Date().toISOString(),
                    records
                }
            );
        }

        async upsertMany(items) {
            if (!Array.isArray(items) || !items.length) return;

            for (const item of items) {
                this.upsert(item, false);
            }

            await this.save();
        }

        upsert(item, persist = true) {
            if (!item || typeof item.url !== "string") return null;

            const url = this.normalizeUrl(item.url);
            if (!url) return null;

            const key = this.getKey(url);
            if (!key) return null;

            const previous = this.records.get(key) || {};
            const sources = new Set([
                ...this.normalizeArray(previous.sources),
                ...this.normalizeArray(item.sources)
            ]);

            const tags = new Set([
                ...this.normalizeArray(previous.tags),
                ...this.normalizeArray(item.tags)
            ]);

            const previousPriority =
                this.statusPriority[previous.status] || 0;

            const incomingPriority =
                this.statusPriority[item.status] || 0;

            // A fresh HTTP validation is authoritative, including failures.
            // Never let an older "verified" state mask a newer 404/403/redirect.
            const hasHttpValidation =
                Number.isInteger(item.httpStatus) &&
                item.httpStatus > 0;

            const status = hasHttpValidation
                ? (item.status || previous.status || "observed")
                : incomingPriority >= previousPriority
                    ? (item.status || previous.status || "observed")
                    : previous.status;

            const now = new Date().toISOString();

            const record = {
                ...previous,
                ...item,
                url,
                path: key,
                status,
                sources: [...sources],
                tags: [...tags],
                firstSeen: previous.firstSeen || now,
                lastSeen: now
            };

            this.records.delete(key);
            this.records.set(key, record);

            while (this.records.size > this.maxRecords) {
                const oldestKey = this.records.keys().next().value;
                this.records.delete(oldestKey);
            }

            if (persist) {
                this.save().catch(error =>
                    console.error(
                        "[WebStructureInspector] Storage error:",
                        error
                    )
                );
            }

            return record;
        }

        replace(item, persist = true) {
            if (!item || typeof item.url !== "string") return null;

            const url = this.normalizeUrl(item.url);
            if (!url) return null;

            const key = this.getKey(url);
            if (!key) return null;

            const previous = this.records.get(key) || {};
            const now = new Date().toISOString();

            const record = {
                ...item,
                url,
                path: key,
                sources: [
                    ...new Set([
                        ...this.normalizeArray(previous.sources),
                        ...this.normalizeArray(item.sources)
                    ])
                ],
                tags: this.normalizeArray(item.tags),
                firstSeen: previous.firstSeen || item.firstSeen || now,
                lastSeen: now
            };

            this.records.delete(key);
            this.records.set(key, record);

            while (this.records.size > this.maxRecords) {
                const oldestKey = this.records.keys().next().value;
                this.records.delete(oldestKey);
            }

            if (persist) {
                this.save().catch(error =>
                    console.error(
                        "[WebStructureInspector] Storage error:",
                        error
                    )
                );
            }

            return record;
        }

        async replaceMany(items) {
            if (!Array.isArray(items) || !items.length) return;

            for (const item of items) {
                this.replace(item, false);
            }

            await this.save();
        }

        get(url) {
            const key = this.getKey(url);
            return key ? this.records.get(key) || null : null;
        }

        getAll() {
            return [...this.records.values()];
        }

        getByPath(path) {
            return this.records.get(path) || null;
        }

        getSensitive() {
            // The Sensitive Data view is for confirmed findings only.
            // Filename/type heuristics remain visible as tree metadata, but
            // must not open a file in the findings viewer without a finding.
            return this.getAll().filter(record =>
                (record.tags || []).includes("sensitive-confirmed")
            );
        }

        remove(url, persist = true) {
            const key = this.getKey(url);
            if (!key || !this.records.has(key)) return false;

            this.records.delete(key);

            if (persist) {
                this.save().catch(error =>
                    console.error(
                        "[WebStructureInspector] Storage error:",
                        error
                    )
                );
            }

            return true;
        }

        async clear() {
            this.records.clear();
            await this.Framework.Storage.deleteMetadata(this.storageKey);
            return true;
        }

        async removeMany(urls) {
            if (!Array.isArray(urls) || !urls.length) return 0;

            let removed = 0;

            for (const url of urls) {
                if (this.remove(url, false)) {
                    removed++;
                }
            }

            if (removed > 0) {
                await this.save();
            }

            return removed;
        }
    }

    ns.ResourceStore = ResourceStore;

})(globalThis);