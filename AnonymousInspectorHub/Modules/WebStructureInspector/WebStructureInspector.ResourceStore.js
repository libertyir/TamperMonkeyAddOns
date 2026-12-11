(function (root) {
    "use strict";

    const ns = root.AnonymousInspectorWebStructure = root.AnonymousInspectorWebStructure || {};

    // Compatibility facade only. Resource ownership and persistence belong to Core.
    class ResourceStore {
        constructor(Framework, origin) {
            this.Framework = Framework;
            this.origin = new URL(origin).origin;
            this.storageKey = "web-structure-tree:" + this.origin;
            this.service = Framework.SiteIntelligence;
            this.recordsCache = null;
            if (!this.service || typeof this.service.getResourceReference !== "function") {
                throw new Error("Core Resource service is unavailable.");
            }
        }

        normalizeUrl(rawUrl) {
            try {
                const url = new URL(rawUrl, this.origin);
                if (url.origin !== this.origin || !["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
                url.hash = "";
                return url.href;
            } catch { return null; }
        }

        toView(record) {
            if (!record) return null;
            const url = this.normalizeUrl(record.url);
            if (!url) return null;
            const parsed = new URL(url);
            const metadata = record.metadata || {};
            return {
                url,
                path: parsed.pathname,
                name: parsed.pathname.split("/").filter(Boolean).pop() || "/",
                type: metadata.resourceType || record.resourceType || "endpoint",
                status: metadata.webStructureStatus || record.status || "observed",
                httpStatus: record.httpStatus ?? null,
                contentType: record.contentType || null,
                size: record.contentLength ?? null,
                contentLength: record.contentLength ?? null,
                sources: record.sources || [],
                tags: record.tags || [],
                firstSeen: record.discoveredAt || null,
                lastSeen: record.lastSeenAt || null,
                directoryListing: metadata.directoryListing === true,
                metadata
            };
        }

        async load() {
            // One-time, lossless migration from the old WebStructure snapshot.
            const saved = await this.Framework.Storage.getMetadata(this.storageKey);
            if (!saved || saved.version !== 1 || saved.origin !== this.origin || !Array.isArray(saved.records)) return;
            for (const legacy of saved.records) {
                if (!legacy || typeof legacy.url !== "string") continue;
                const url = this.normalizeUrl(legacy.url);
                if (!url) continue;
                await this.service.upsertResource(url, {
                    status: legacy.status || "discovered",
                    httpStatus: legacy.httpStatus ?? null,
                    contentType: legacy.contentType || null,
                    contentLength: legacy.contentLength ?? legacy.size ?? null,
                    sources: legacy.sources || ["web-structure-legacy"],
                    tags: legacy.tags || [],
                    metadata: {
                        ...(legacy.metadata || {}),
                        ...(legacy.type ? { resourceType: legacy.type } : {}),
                        ...(legacy.directoryListing ? { directoryListing: true } : {})
                    }
                });
            }
            // Delete only after every legacy item was accepted by Core.
            await this.Framework.Storage.deleteMetadata(this.storageKey);
        }

        isVisible(record) {
            const rejected = new Set(["not-found", "soft-not-found", "access-denied", "soft-access-denied", "forbidden", "soft-403", "redirect", "soft-redirect", "authentication-required", "invalid-content", "http-error"]);
            const status = record?.metadata?.webStructureStatus || record?.status;
            const semantic = record?.semanticStatus;
            const http = Number(record?.httpStatus);
            return !rejected.has(status) && !rejected.has(semantic) && !(Number.isInteger(http) && http > 0 && http !== 200);
        }

        get(url) {
            const normalized = this.normalizeUrl(url);
            if (!normalized) return null;
            const record = this.service.getResourceReference(normalized);
            return this.isVisible(record) ? this.toView(record) : null;
        }

        getAll() {
            if (this.recordsCache) return this.recordsCache;

            this.recordsCache = this.service.getAllResourceReferences()
                .filter(record => {
                    try { return new URL(record.url).origin === this.origin && this.isVisible(record); } catch { return false; }
                })
                .map(record => this.toView(record))
                .filter(Boolean);

            return this.recordsCache;
        }

        invalidateCache() {
            this.recordsCache = null;
        }

        getByPath(path) {
            const normalized = this.normalizeUrl(new URL(path, this.origin).href);
            return normalized ? this.get(normalized) : null;
        }

        getSensitive() {
            return this.getAll().filter(record => (record.tags || []).includes("sensitive-confirmed"));
        }

        async upsert(item) {
            if (!item || typeof item.url !== "string") return null;
            const url = this.normalizeUrl(item.url);
            if (!url) return null;
            const existing = this.service.getResourceReference(url);
            const updates = {
                ...(existing ? {} : { status: item.status || "discovered" }),
                ...(existing?.httpStatus == null && item.httpStatus != null ? { httpStatus: item.httpStatus } : {}),
                ...(existing?.contentType == null && item.contentType ? { contentType: item.contentType } : {}),
                ...(existing?.contentLength == null && (item.contentLength != null || item.size != null) ? { contentLength: item.contentLength ?? item.size } : {}),
                sources: item.sources || [],
                tags: item.tags || [],
                metadata: {
                    ...(item.metadata || {}),
                    ...(item.type ? { resourceType: item.type } : {}),
                    ...(item.status ? { webStructureStatus: item.status } : {}),
                    ...(item.directoryListing ? { directoryListing: true } : {})
                }
            };
            const record = await this.service.upsertResource(url, updates);
            this.invalidateCache();
            return this.toView(record);
        }

        async upsertMany(items) {
            if (!Array.isArray(items) || !items.length) return [];
            const results = [];
            for (const item of items) {
                const result = await this.upsert(item);
                if (result) results.push(result);
            }
            return results;
        }

        async replaceMany(items) {
            return this.upsertMany(items);
        }

        async remove() {
            // Core retains failed responses for diagnostics; hiding them is a view concern.
            return false;
        }

        async removeMany() {
            return 0;
        }

        async clear() {
            // Clearing a viewer must never erase the Core resource repository.
            await this.Framework.Storage.deleteMetadata(this.storageKey);
            return true;
        }
    }

    ns.ResourceStore = ResourceStore;
})(globalThis);
