(function (root) {
    "use strict";
    const ns = root.AnonymousInspectorWebStructure = root.AnonymousInspectorWebStructure || {};

    class APIInspector {
        constructor(module) {
            this.module = module;
            this.storageKey = "web-api-discovery:" + location.origin;
            this.results = [];
            this.lastScan = null;
            this.concurrency = 3;
            this.maxContentSize = 256 * 1024;
            this.running = false;
        }

        async load() {
            try {
                const saved = await Framework.Storage.getMetadata(this.storageKey);
                if (saved && Array.isArray(saved.results)) {
                    this.results = saved.results;
                    this.lastScan = saved.lastScan || null;
                }
            } catch (error) {
                console.warn("[WebStructureInspector] API results load failed:", error);
            }
        }

        async save() {
            await Framework.Storage.saveMetadata(this.storageKey, {
                version: 1, origin: location.origin, lastScan: this.lastScan,
                results: this.results
            });
        }

        normalizeEndpoint(value, baseUrl) {
            let raw = String(value || "").trim();
            if (!raw || raw.length > 2000) return null;
            raw = raw.replace(/^[\x60'"]|[\x60'"]$/g, "").trim();
            if (!raw || /^(?:javascript:|data:|blob:)/i.test(raw)) return null;
            const template = raw.replace(/\$\{[^}]*\}/g, "{…}");

            if (/^(?:https?:)?\/\//i.test(template)) {
                try {
                    const url = new URL(template.startsWith("//") ? location.protocol + template : template);
                    if (!["http:", "https:"].includes(url.protocol)) return null;
                    return url.origin === location.origin ? url.pathname + url.search : url.href;
                } catch { return template; }
            }
            if (/^(?:\/|\.\/|\.\.\/)/.test(template)) {
                try {
                    const url = new URL(template, baseUrl || location.href);
                    return url.origin === location.origin ? url.pathname + url.search : url.href;
                } catch { return template; }
            }
            if (/^(?:api|graphql|rest|v[0-9]+)\//i.test(template)) return "/" + template;
            return template;
        }

        lineAt(source, index) {
            return source.slice(0, index).split("\n").length;
        }

        extractFields(block) {
            const fields = new Set();
            if (!block) return [];
            const patterns = [
                /(?:^|[,{\s])["']?([A-Za-z_$][\w$.-]{0,80})["']?\s*:/g,
                /(?:append|set)\s*\(\s*["']([^"']+)["']/g
            ];
            for (const pattern of patterns) {
                let match;
                while ((match = pattern.exec(block)) && fields.size < 40) {
                    const name = match[1];
                    if (name && !/^(?:url|method|type|headers|data|body|params|signal|cache|credentials)$/i.test(name)) fields.add(name);
                }
            }
            return [...fields];
        }

        parseSource(source, sourceUrl) {
            const found = [];
            const add = (index, kind, method, rawEndpoint, block, confidence = "high") => {
                const endpoint = this.normalizeEndpoint(rawEndpoint, sourceUrl);
                if (!endpoint || /^(?:#|mailto:|tel:)/i.test(endpoint)) return;
                found.push({
                    endpoint, kind, method: String(method || "UNKNOWN").toUpperCase(),
                    source: sourceUrl, line: this.lineAt(source, index), confidence,
                    fields: this.extractFields(block || ""),
                    evidence: String(block || source.slice(index, index + 180)).replace(/\s+/g, " ").trim().slice(0, 220)
                });
            };

            const patterns = [
                {
                    regex: /\bfetch\s*\(\s*(['"])([^'" \x60]+)\1\s*(?:,\s*\{([\s\S]{0,1200}?)\})?/gi,
                    kind: "fetch", method: m => ((m[3] || "").match(/\bmethod\s*:\s*['"]([A-Za-z]+)['"]/i) || [])[1] || "GET",
                    endpoint: m => m[2], block: m => m[3] || m[0]
                },
                {
                    regex: /\baxios\s*\(\s*\{([\s\S]{0,1400}?)\}\s*\)/gi,
                    kind: "axios", method: m => ((m[1] || "").match(/\bmethod\s*:\s*['"]([A-Za-z]+)['"]/i) || [])[1] || "GET",
                    endpoint: m => ((m[1].match(/\burl\s*:\s*(['"])([^'"]+)\1/i) || [])[2]),
                    block: m => m[1]
                },
                {
                    regex: /\baxios\s*\.\s*(get|post|put|patch|delete|head|options)\s*\(\s*(['"])([^'"]+)\2([\s\S]{0,700}?)\)/gi,
                    kind: "axios", method: m => m[1], endpoint: m => m[3], block: m => m[4]
                },
                {
                    regex: /\$\s*\.\s*ajax\s*\(\s*\{([\s\S]{0,1400}?)\}\s*\)/gi,
                    kind: "jquery-ajax", method: m => ((m[1].match(/\b(?:method|type)\s*:\s*['"]([A-Za-z]+)['"]/i) || [])[1] || "GET"),
                    endpoint: m => ((m[1].match(/\burl\s*:\s*(['"])([^'"]+)\1/i) || [])[2]),
                    block: m => m[1]
                },
                {
                    regex: /\b(?:XMLHttpRequest|xhr)\s*\.\s*open\s*\(\s*(['"])([A-Za-z]+)\1\s*,\s*(['"])([^'"]+)\3/gi,
                    kind: "xmlhttprequest", method: m => m[2], endpoint: m => m[4], block: m => m[0]
                },
                {
                    regex: /\$\s*\.\s*(get|post|getJSON)\s*\(\s*(['"])([^'"]+)\2/gi,
                    kind: "jquery", method: m => m[1] === "getJSON" ? "GET" : m[1],
                    endpoint: m => m[3], block: m => m[0]
                },
                {
                    regex: /\b(?:navigator\s*\.\s*)?sendBeacon\s*\(\s*(['"])([^'"]+)\1/gi,
                    kind: "beacon", method: () => "POST", endpoint: m => m[2], block: m => m[0]
                },
                {
                    regex: /\bnew\s+(WebSocket|EventSource)\s*\(\s*(['"])([^'"]+)\2/gi,
                    kind: "realtime", method: m => m[1].toUpperCase(),
                    endpoint: m => m[3], block: m => m[0]
                }
            ];

            for (const item of patterns) {
                let match;
                while ((match = item.regex.exec(source))) {
                    const block = item.block(match);
                    const endpoint = item.endpoint(match);
                    if (endpoint) add(match.index, item.kind, item.method(match), endpoint, block || match[0]);
                }
            }

            const routePattern = /(['"])((?:\/|\.\.?\/)?(?:api|graphql|graphi?ql|rest|rpc|services?)(?:\/[A-Za-z0-9_$.-]+)*(?:\?[^'"\s]*)?)\1/gi;
            let route;
            while ((route = routePattern.exec(source))) {
                add(route.index, "endpoint-literal", "UNKNOWN", route[2], route[0], "possible");
            }

            const graphqlPattern = /\b(operationName\s*:\s*['"]([^'"]+)['"]|(?:query|mutation|subscription)\s+([A-Za-z_]\w*))/gi;
            let graph;
            while ((graph = graphqlPattern.exec(source))) {
                const operation = graph[2] || graph[3];
                const nearby = source.slice(Math.max(0, graph.index - 900), graph.index + 300);
                const endpointMatch = nearby.match(/(?:url\s*:\s*|fetch\s*\(\s*|axios\.(?:post|get)\s*\(\s*)['"]([^'"]*(?:graphql|api)[^'"]*)['"]/i);
                if (endpointMatch) add(graph.index, "graphql", "POST", endpointMatch[1], "GraphQL operation: " + operation, "high");
            }
            return found;
        }

        parseHtml(html, sourceUrl) {
            const output = [];
            if (typeof DOMParser === "undefined") return output;
            const doc = new DOMParser().parseFromString(html, "text/html");
            for (const form of doc.querySelectorAll("form[action]")) {
                const action = form.getAttribute("action");
                const method = (form.getAttribute("method") || "GET").toUpperCase();
                const fields = [...form.querySelectorAll("input[name],select[name],textarea[name]")]
                    .map(node => node.getAttribute("name")).filter(Boolean);
                const endpoint = this.normalizeEndpoint(action, sourceUrl);
                if (endpoint) output.push({
                    endpoint, kind: "html-form", method, source: sourceUrl, line: null,
                    confidence: "high", fields: [...new Set(fields)],
                    evidence: "<form method=\"" + method + "\" action=\"" + action + "\">"
                });
            }
            for (const node of doc.querySelectorAll("script[src]")) {
                try {
                    const url = new URL(node.getAttribute("src"), sourceUrl);
                    if (url.origin === location.origin && /\.(?:m?js|cjs)(?:$|\?)/i.test(url.href)) {
                        output.push({ scriptUrl: url.href, kind: "script-reference", source: sourceUrl });
                    }
                } catch { }
            }
            return output;
        }

        async fetchSource(url) {
            const service = Framework.SiteIntelligence;
            if (!service || typeof service.scan !== "function") return null;
            const result = await service.scan(url, {
                source: "WebStructureInspector.APIInspector", needContent: true,
                validateContent: true, maxContentSize: this.maxContentSize, force: false
            });
            if (result?.status !== 200 || result.record?.status !== "accessible" ||
                result.record?.httpStatus !== 200 || !result.contentAvailable ||
                typeof result.content !== "string") return null;
            return { content: result.content, contentType: result.record.contentType || result.contentType || "" };
        }

        mergeResults(items) {
            const map = new Map();
            for (const item of [...this.results, ...items]) {
                if (!item || !item.endpoint) continue;
                const key = [item.endpoint, item.method, item.kind, item.source].join("|");
                const previous = map.get(key);
                if (!previous) map.set(key, { ...item });
                else {
                    previous.fields = [...new Set([...(previous.fields || []), ...(item.fields || [])])];
                    if (previous.confidence !== "high" && item.confidence === "high") previous.confidence = "high";
                }
            }
            this.results = [...map.values()];
        }

        async run() {
            if (this.running) return this.results;
            this.running = true;
            try {
                const sources = new Map();
                const pending = new Set();
                const htmlExtensions = /\\.(?:html?|xhtml|php|phtml|asp|aspx|jsp|jspx|cfm|shtml)(?:$|\\?)/i;
                const jsExtensions = /\\.(?:m?js|cjs)(?:$|\\?)/i;

                sources.set(location.href, {
                    content: document.documentElement?.outerHTML || "",
                    contentType: "text/html"
                });

                // Scan HTML and JavaScript resources already present in WebStructure.
                for (const record of this.module.store.getAll()) {
                    try {
                        const url = new URL(record.url);
                        if (url.origin !== location.origin) continue;
                        if (record.type === "javascript" || jsExtensions.test(url.href) ||
                            record.type === "page" || htmlExtensions.test(url.href)) {
                            pending.add(url.href);
                        }
                    } catch { }
                }

                // Also include scripts attached to the live DOM, even if not yet in the tree.
                for (const script of document.querySelectorAll("script[src]")) {
                    try {
                        const url = new URL(script.src, location.href);
                        if (url.origin === location.origin && jsExtensions.test(url.href)) pending.add(url.href);
                    } catch { }
                }

                // Fetch in bounded batches. HTML resources may reveal additional script files.
                while (pending.size) {
                    const batch = [...pending].slice(0, this.concurrency);
                    for (const url of batch) pending.delete(url);
                    const fetchedItems = await Promise.all(batch.map(async url => {
                        try {
                            const fetched = await this.fetchSource(url);
                            return fetched ? { url, fetched } : null;
                        } catch (error) {
                            console.warn("[WebStructureInspector] API source skipped:", url, error);
                            return null;
                        }
                    }));

                    for (const item of fetchedItems) {
                        if (!item || sources.has(item.url)) continue;
                        sources.set(item.url, item.fetched);
                        if (/html/i.test(item.fetched.contentType) ||
                            /^\\s*(?:<!doctype html|<html|<head|<body)/i.test(item.fetched.content)) {
                            for (const reference of this.parseHtml(item.fetched.content, item.url)) {
                                if (reference.scriptUrl && !sources.has(reference.scriptUrl)) {
                                    pending.add(reference.scriptUrl);
                                }
                            }
                        }
                    }
                }

                const discovered = [];
                for (const [sourceUrl, source] of sources) {
                    if (/html/i.test(source.contentType) ||
                        /^\\s*(?:<!doctype html|<html|<head|<body)/i.test(source.content)) {
                        discovered.push(...this.parseHtml(source.content, sourceUrl)
                            .filter(item => !item.scriptUrl));
                    }
                    discovered.push(...this.parseSource(source.content, sourceUrl));
                }

                this.mergeResults(discovered);
                this.lastScan = new Date().toISOString();
                await this.save();
                return this.getResults();
            } finally {
                this.running = false;
            }
        }

        getResults() {
            return this.results.slice().sort((a, b) =>
                a.endpoint.localeCompare(b.endpoint) || a.method.localeCompare(b.method));
        }
    }

    ns.APIInspector = APIInspector;
})(globalThis);
