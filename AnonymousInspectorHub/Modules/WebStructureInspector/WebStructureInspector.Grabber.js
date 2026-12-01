(function (root) {
    "use strict";
    const ns = root.AnonymousInspectorWebStructure = root.AnonymousInspectorWebStructure || {};

    class Grabber {
        constructor(module) {
            this.module = module;
            this.maxContentSize = 64 * 1024;
            this.concurrency = 3;
            this.batchSize = 25;
            this.stopped = false;
        }

        stop() { this.stopped = true; }

        normalize(raw, base = location.href) {
            try {
                const url = new URL(raw, base);
                if (!["http:", "https:"].includes(url.protocol) ||
                    url.username || url.password) return null;
                if (url.origin !== location.origin &&
                    (this.module.settings.grabberScope !== "subdomain" ||
                     !url.hostname.toLowerCase().endsWith("." + location.hostname.toLowerCase()))) return null;
                url.hash = "";
                return url;
            } catch { return null; }
        }

        extractReferences(content, contentType, baseUrl) {
            const found = new Map();
            const add = raw => {
                const url = this.normalize(raw, baseUrl);
                if (!url || url.href === baseUrl) return;
                const record = this.module.analyzer.analyze(url.href, "grabber-content");
                if (!record) return;
                if (url.pathname.endsWith("/")) record.type = "directory";
                record.tags = [...new Set([...(record.tags || []), "grabber-discovered"])];
                found.set(url.pathname, record);
            };

            if (/text\/html/i.test(contentType) ||
                /^\s*(?:<!doctype html|<html|<head|<body)/i.test(content)) {
                const doc = new DOMParser().parseFromString(content, "text/html");
                const selectors = [
                    ["a[href]", "href"], ["area[href]", "href"], ["link[href]", "href"],
                    ["script[src]", "src"], ["img[src]", "src"], ["source[src]", "src"],
                    ["iframe[src]", "src"], ["video[src]", "src"], ["audio[src]", "src"],
                    ["track[src]", "src"], ["form[action]", "action"], ["object[data]", "data"],
                    ["embed[src]", "src"]
                ];
                for (const [selector, attr] of selectors) {
                    for (const element of doc.querySelectorAll(selector)) add(element.getAttribute(attr));
                }
            } else {
                const patterns = [
                    new RegExp("(?:https?:)?//[^\\s\"'<>\\x60)]+", "gi"),
                    new RegExp("(?:^|[\"='(\\s])((?:/|\\./|\\.\\./)[A-Za-z0-9_.$@%+~/?=&-]+)", "g")
                ];
                const candidates = new Set();
                for (const pattern of patterns) {
                    let match;
                    while ((match = pattern.exec(content))) {
                        candidates.add((match[1] || match[0]).replace(/[),;]+$/, ""));
                    }
                }
                for (const candidate of candidates) add(candidate);
            }
            return [...found.values()];
        }

        analyzeSensitive(record, content, contentType) {
            const scanner = this.module.sensitiveScanner;
            if (!scanner || !content || !scanner.isTextContent(contentType, content) ||
                scanner.isHtml(contentType, content) ||
                this.module.settings.sensitiveDetection === "extension-name") return null;

            const name = new URL(record.url).pathname.split("/").pop() || "";
            const confirmed = scanner.hasSensitiveContent(name, contentType, content);
            const result = scanner.createRecord(
                new URL(record.url), "verified", contentType,
                this.module.settings.sensitiveDetection, confirmed, true
            );
            if (!result || (!confirmed && !result.tags.includes("sensitive-type"))) return null;
            result.tags = [...new Set([...(result.tags || []), "grabber-sensitive-pass"])];
            return result;
        }

        async inspectOne(rawUrl) {
            const url = this.normalize(rawUrl);
            if (!url) return {};
            const policy = this.module.analyzer.getInspectionPolicy(url.href);
            const record = this.module.analyzer.analyze(url.href, "grabber");
            if (!record) return {};

            // Binary resources are the only tree entries excluded from
            // content inspection. Unknown/extensionless URLs are still sent
            // through the central scanner instead of being silently skipped.
            if (policy.kind === "binary") {
                record.tags = [...new Set([...(record.tags || []), "grabber-reviewed", "binary-skipped", "content-not-fetched"])];
                return { record };
            }

            const service = Framework.SiteIntelligence;
            if (!service || typeof service.scan !== "function") {
                throw new Error("Central Site Intelligence service is unavailable.");
            }

            const result = await service.scan(url.href, {
                source: "WebStructureInspector.Grabber",
                needContent: true,
                validateContent: true,
                maxContentSize: this.maxContentSize,
                force: true
            });
            const central = result?.record;

            if (result?.status === 403 || central?.httpStatus === 403) {
                if (policy.kind !== "directory") return {};
                record.type = "directory";
                record.status = "browsing-disabled";
                record.httpStatus = 403;
                record.tags = [...new Set([...(record.tags || []), "directory-browsing-disabled", "grabber-reviewed"])];
                return { record };
            }
            if (result?.status === 404 || central?.httpStatus === 404 ||
                ["not-found", "soft-404"].includes(result?.semanticStatus)) {
                return { missing: url.href };
            }
            if (!central || result.status !== 200 ||
                central.status !== "accessible" || central.httpStatus !== 200) return {};

            record.status = "verified";
            record.httpStatus = 200;
            record.contentType = central.contentType || result.contentType || null;
            record.tags = [...new Set([...(record.tags || []), "grabber-reviewed"])];

            const content = result.contentAvailable && typeof result.content === "string"
                ? result.content : "";
            const contentType = record.contentType || "";
            const discovered = content
                ? this.extractReferences(content, contentType, url.href) : [];
            const sensitive = content
                ? this.analyzeSensitive(record, content, contentType) : null;

            // Central scan emits resource:content; this fallback supports
            // scanner responses that provide content without publishing it.
            if (content && typeof service.publishContent === "function") {
                service.publishContent(url.href, content, {
                    source: "WebStructureInspector.Grabber",
                    contentType
                });
            }
            return { record, discovered, sensitive };
        }

        async run(startUrl = location.href) {
            this.stopped = false;
            const start = this.normalize(startUrl);
            if (!start) throw new Error("Grabber start URL is outside the configured scope.");

            // Seed every path currently visible in WebStructure, plus the page
            // on which Grabber was launched. No page-depth or page-count cap.
            const pending = new Map();
            for (const item of this.module.store.getAll()) {
                const url = this.normalize(item.url);
                if (url) pending.set(url.pathname, url.href);
            }
            pending.set(start.pathname, start.href);

            const visited = new Set();
            let records = new Map();
            let sensitive = new Map();
            const missing = new Set();
            let reviewed = 0;
            let failed = 0;

            this.module.grabberProgress = {
                startUrl: start.href, currentUrl: start.href,
                pagesVisited: 0, pagesFailed: 0, queued: pending.size,
                resourcesFound: 0, sensitiveFound: 0, status: "running"
            };
            this.module.uiManager?.refresh();

            while (pending.size && !this.stopped) {
                const batch = [];
                for (const [key, value] of pending) {
                    pending.delete(key);
                    if (visited.has(key)) continue;
                    visited.add(key);
                    batch.push(value);
                    if (batch.length >= this.concurrency) break;
                }
                if (!batch.length) continue;

                const results = await Promise.all(batch.map(async rawUrl => {
                    try { return { rawUrl, value: await this.inspectOne(rawUrl) }; }
                    catch (error) { return { rawUrl, error }; }
                }));

                for (const item of results) {
                    if (item.error) { failed++; continue; }
                    reviewed++;
                    const value = item.value || {};
                    if (value.missing) missing.add(value.missing);
                    if (value.record) records.set(value.record.path, value.record);
                    if (value.sensitive) sensitive.set(value.sensitive.path, value.sensitive);

                    for (const child of value.discovered || []) {
                        const url = this.normalize(child.url);
                        if (!url) continue;
                        const key = url.pathname;
                        if (!records.has(key)) records.set(key, child);
                        if (!visited.has(key) && !pending.has(key)) pending.set(key, url.href);
                    }

                    this.module.grabberProgress = {
                        ...this.module.grabberProgress,
                        currentUrl: item.rawUrl,
                        pagesVisited: reviewed,
                        pagesFailed: failed,
                        queued: pending.size,
                        resourcesFound: records.size,
                        sensitiveFound: sensitive.size
                    };
                }

                if (records.size >= this.batchSize || sensitive.size >= this.batchSize) {
                    await this.module.store.upsertMany([...records.values(), ...sensitive.values()]);
                    records = new Map();
                    sensitive = new Map();
                }
                this.module.uiManager?.refresh();
            }

            if (records.size || sensitive.size) {
                await this.module.store.upsertMany([...records.values(), ...sensitive.values()]);
            }
            if (missing.size) await this.module.store.removeMany([...missing]);

            this.module.grabberProgress = {
                ...this.module.grabberProgress,
                pagesVisited: reviewed,
                pagesFailed: failed,
                queued: pending.size,
                resourcesFound: this.module.store.getAll().length,
                sensitiveFound: this.module.store.getSensitive().length,
                status: this.stopped ? "stopped" : "complete"
            };
            this.module.uiManager?.refresh();

            return {
                pagesVisited: reviewed,
                pagesFailed: failed,
                resourcesFound: this.module.store.getAll().length,
                sensitiveFound: this.module.store.getSensitive().length,
                completedAt: new Date().toISOString()
            };
        }
    }

    ns.Grabber = Grabber;
})(globalThis);
