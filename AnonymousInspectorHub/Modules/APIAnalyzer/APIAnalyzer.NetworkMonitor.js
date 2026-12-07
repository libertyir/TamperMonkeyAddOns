(function (root, Framework) {
    "use strict";

    const ns = root.AnonymousInspectorAPIAnalyzer =
        root.AnonymousInspectorAPIAnalyzer || {};

    class NetworkMonitor extends Framework.BaseModule {
        static id = "APIAnalyzer_NetworkMonitor";

        constructor(Framework, onRecord) {
            super();
            this.Framework = Framework;
            this.page = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;
            this.pageTarget = this.page?.wrappedJSObject || this.page;
            this.onRecord = onRecord;
            this.storageKey = "api-analyzer-network:" + location.origin;
            this.siteRoot = this.getSiteRoot(location.hostname);
            this.records = [];
            this.endpoints = new Set();
            // Bound live traffic history; persist endpoint discovery separately.
            this.maxRecords = 500;
            this.maxEndpoints = 2000;
            this.maxWebSocketMessagesPerEndpoint = 12;
            this.bodyLimit = 1024;
            this.flushTimer = null;
            this.maxFlushTimer = null;
            this.recentRequestKeys = new Map();
            this.sequence = 0;
            this.active = false;
            this.originals = {};
            this.observer = null;
            this.formHandler = event => this.captureForm(event);
            this.webStructureHandler = () => this.publishAllEndpoints();
        }

        async initialize() {
            await this.restore();

            // A single unavailable hook must not abort the whole analyzer.
            for (const [name, install] of [
                ["Fetch", () => this.installFetch()],
                ["XHR", () => this.installXHR()],
                ["Forms", () => this.installForms()],
                ["WebSocket", () => this.installWebSocket()],
                ["EventSource", () => this.installEventSource()],
                ["Beacon", () => this.installBeacon()],
                ["PerformanceObserver", () => this.installPerformanceObserver()]
            ]) {
                try {
                    install();
                } catch (error) {
                    console.warn("[API Analyzer] " + name + " monitoring could not be installed:", error);
                }
            }

            this.active = true;
            window.addEventListener("aih:webstructure-ready", this.webStructureHandler);
            // Recover same-site API requests that happened before Play/monitor startup.
            this.captureExistingResources();
            this.publishAllEndpoints();
            return this;
        }

        getSiteRoot(hostname) {
            const host = String(hostname || "").toLowerCase().replace(/^\\[|\\]$/g, "");
            if (!host || host.includes(":") || /^\\d{1,3}(?:\\.\\d{1,3}){3}$/.test(host)) return host;
            const labels = host.split(".").filter(Boolean);
            if (labels.length <= 2) return host;
            const multiLabelSuffixes = new Set([
                "co.uk", "org.uk", "gov.uk", "ac.uk", "com.au", "net.au",
                "org.au", "co.nz", "com.br", "com.cn", "com.sg", "com.tr",
                "co.in", "co.jp", "com.mx", "co.za", "com.tw", "com.hk",
                "com.my", "com.ar"
            ]);
            const suffix = labels.slice(-2).join(".");
            return labels.slice(-(multiLabelSuffixes.has(suffix) ? 3 : 2)).join(".");
        }

        isSameSiteHost(hostname) {
            const host = String(hostname || "").toLowerCase();
            return host === this.siteRoot || host.endsWith("." + this.siteRoot);
        }

        isSameOrigin(rawUrl) {
            try {
                const url = new URL(rawUrl, location.href);
                return this.isSameSiteHost(url.hostname) &&
                    ["http:", "https:"].includes(url.protocol);
            } catch {
                return false;
            }
        }

        normalizeUrl(rawUrl) {
            try {
                const url = new URL(rawUrl, location.href);
                const isWebSocket = url.protocol === "ws:" || url.protocol === "wss:";
                if (isWebSocket) {
                    if (!this.isSameSiteHost(url.hostname)) return null;
                    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
                } else if (
                    !this.isSameSiteHost(url.hostname) ||
                    !["http:", "https:"].includes(url.protocol)
                ) return null;
                url.hash = "";
                return url;
            } catch {
                return null;
            }
        }

        redact(name, value) {
            const key = String(name || "");
            if (/(?:authorization|cookie|token|secret|password|passwd|api[-_]?key|session|csrf)/i.test(key)) {
                return "[REDACTED]";
            }
            const text = String(value ?? "");
            return text.length > 512 ? text.slice(0, 512) + "…" : text;
        }

        parseBody(body) {
            if (body === null || body === undefined) return null;
            if (typeof body === "string") {
                const text = body.slice(0, this.bodyLimit);
                try {
                    const parsed = JSON.parse(text);
                    if (parsed && typeof parsed === "object") return this.sanitizeObject(parsed);
                } catch { }
                try {
                    const params = new URLSearchParams(text);
                    const entries = [...params.entries()];
                    if (entries.length) return Object.fromEntries(entries.map(([k, v]) => [k, this.redact(k, v)]));
                } catch { }
                return this.scrubText(text);
            }
            if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) {
                return Object.fromEntries([...body.entries()].map(([k, v]) => [k, this.redact(k, v)]));
            }
            if (typeof FormData !== "undefined" && body instanceof FormData) {
                const result = {};
                for (const [key, value] of body.entries()) {
                    result[key] = value instanceof File
                        ? "[File: " + value.name + "]"
                        : this.redact(key, value);
                }
                return result;
            }
            if (typeof body === "object" && !(body instanceof Blob) && !(body instanceof ArrayBuffer)) {
                try { return this.sanitizeObject(body); } catch { return "[Unserializable body]"; }
            }
            return "[Binary body omitted]";
        }

        scrubText(value) {
            return String(value || "")
                .replace(/(Bearer\\s+)[A-Za-z0-9._~+\\/-]+/gi, "$1[REDACTED]")
                .replace(/((?:token|secret|password|api[-_]?key)=)[^&\\s]+/gi, "$1[REDACTED]");
        }

        sanitizeObject(value, depth = 0) {
            if (depth > 5) return "[Nested value omitted]";
            if (Array.isArray(value)) return value.slice(0, 100).map(item =>
                item && typeof item === "object"
                    ? this.sanitizeObject(item, depth + 1)
                    : String(item).slice(0, 512)
            );
            const result = {};
            for (const [key, item] of Object.entries(value).slice(0, 100)) {
                if (item && typeof item === "object") {
                    result[key] = this.sanitizeObject(item, depth + 1);
                } else {
                    result[key] = this.redact(key, item);
                }
            }
            return result;
        }

        getSafeUrl(url) {
            const safe = new URL(url.href);
            const params = [];
            safe.searchParams.forEach((value, name) => params.push([name, value]));
            safe.search = "";
            for (const [name, value] of params) {
                safe.searchParams.append(name, this.redact(name, value));
            }
            return safe.href;
        }

        getQueryParams(url) {
            const params = [];
            url.searchParams.forEach((value, name) => {
                params.push({ name, value: this.redact(name, value) });
            });
            return params;
        }

        capture(details) {
            if (!this.active && !this.initializing) return null;
            const url = this.normalizeUrl(details.url);
            if (!url) return null;

            const method = String(details.method || "GET").toUpperCase();
            const endpointKey = url.origin + url.pathname;
            const now = Date.now();

            // PerformanceObserver is only a fallback; discard its duplicate
            // when fetch/XHR already captured this endpoint moments ago.
            const capturedAt = this.recentRequestKeys.get(endpointKey) || 0;
            if (details.kind === "resource-timing" && now - capturedAt < 5000) return null;
            this.recentRequestKeys.set(endpointKey, now);
            if (this.recentRequestKeys.size > 1000) {
                this.recentRequestKeys.delete(this.recentRequestKeys.keys().next().value);
            }

            const record = {
                id: url.origin + "|" + now + "|" + (++this.sequence),
                timestamp: new Date().toISOString(),
                origin: url.origin,
                url: this.getSafeUrl(url),
                path: url.pathname,
                method,
                kind: details.kind || "fetch",
                initiator: details.initiator || "page",
                query: this.getQueryParams(url),
                requestBody: this.parseBody(details.body),
                requestHeaders: (details.headers || []).slice(0, 40).map(header => ({
                    name: header.name,
                    value: this.redact(header.name, header.value)
                })),
                status: Number.isInteger(details.status) ? details.status : null,
                responseType: details.responseType || null,
                responseHeaders: (details.responseHeaders || []).slice(0, 40).map(header => ({
                    name: header.name,
                    value: this.redact(header.name, header.value)
                })),
                responseBody: details.responseBody ?? null,
                durationMs: Number.isFinite(details.durationMs) ? details.durationMs : null,
                error: details.error || null
            };

            if (details.kind === "websocket" && (method === "SEND" || method === "RECEIVE")) {
                let frameCount = 0;
                for (let i = this.records.length - 1; i >= 0; i--) {
                    const item = this.records[i];
                    if (item.kind === "websocket" && item.url === record.url &&
                        (item.method === "SEND" || item.method === "RECEIVE")) {
                        frameCount++;
                        if (frameCount >= this.maxWebSocketMessagesPerEndpoint) this.records.splice(i, 1);
                    }
                }
            }

            this.records.push(record);
            if (this.records.length > this.maxRecords) {
                this.records.splice(0, this.records.length - this.maxRecords);
            }

            const isNewEndpoint = !this.endpoints.has(endpointKey);
            this.endpoints.add(endpointKey);
            while (this.endpoints.size > this.maxEndpoints) {
                this.endpoints.delete(this.endpoints.values().next().value);
            }
            if (isNewEndpoint) this.publishEndpoint(url);

            try { this.onRecord?.(record); } catch (error) {
                console.warn("[API Analyzer] Record callback failed:", error);
            }
            this.scheduleSave();
            return record.id;
        }

        update(id, updates) {
            if (!id) return;
            const record = this.records.find(item => item.id === id);
            if (!record) return;
            Object.assign(record, updates);
            this.scheduleSave();
        }

        publishEndpoint(url) {
            window.dispatchEvent(new CustomEvent("aih:api-endpoint", {
                detail: {
                    origin: url.origin,
                    url: url.origin + url.pathname,
                    path: url.pathname
                }
            }));
        }

        publishAllEndpoints() {
            for (const endpoint of this.endpoints) {
                try { this.publishEndpoint(new URL(endpoint)); } catch { }
            }
        }

        async readResponseBody(response) {
            try {
                const contentType = response.headers?.get("content-type") || "";
                // Do not clone/decode HTML, media, fonts or other non-API payloads.
                if (!/^(?:application\/(?:json|[^;]+\+json|xml)|text\/(?:plain|xml)|application\/x-www-form-urlencoded)/i.test(contentType)) {
                    return null;
                }
                const reader = response.clone().body?.getReader();
                if (!reader) return null;
                const chunks = [];
                let total = 0;
                while (total < this.bodyLimit) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    const chunk = value.subarray(0, this.bodyLimit - total);
                    chunks.push(chunk);
                    total += chunk.byteLength;
                    if (chunk.byteLength < value.byteLength || total >= this.bodyLimit) {
                        await reader.cancel().catch(() => {});
                        break;
                    }
                }
                const merged = new Uint8Array(total);
                let offset = 0;
                for (const chunk of chunks) {
                    merged.set(chunk, offset);
                    offset += chunk.byteLength;
                }
                const text = new TextDecoder().decode(merged);
                try {
                    const parsed = JSON.parse(text);
                    return this.sanitizeObject(parsed);
                } catch { }
                return text
                    .replace(/(Bearer\\s+)[A-Za-z0-9._~+\\/-]+/gi, "$1[REDACTED]")
                    .replace(/((?:token|secret|password|api[-_]?key)=)[^&\\s]+/gi, "$1[REDACTED]");
            } catch {
                return null;
            }
        }

        installFetch() {
            const page = this.page;
            // Firefox/Tampermonkey may expose unsafeWindow through an Xray
            // wrapper whose fetch property is read-only. Patch the underlying
            // page object when available, exporting the callback into its realm.
            const target = page?.wrappedJSObject || page;
            if (typeof target?.fetch !== "function") return;

            const monitor = this;
            const originalFetch = target.fetch;
            const RequestCtor = target.Request || Request;
            const HeadersCtor = target.Headers || Headers;

            const wrapper = function (input, init = {}) {
                const request = typeof RequestCtor === "function" && input instanceof RequestCtor
                    ? input
                    : null;
                const rawUrl = request ? request.url : input;
                const method = init.method || request?.method || "GET";
                const body = init.body !== undefined ? init.body : null;
                const headersSource = init.headers || request?.headers;
                const headers = [];
                try {
                    if (headersSource) new HeadersCtor(headersSource).forEach((value, name) => headers.push({ name, value }));
                } catch { }
                const started = Date.now();
                const id = monitor.capture({
                    url: rawUrl,
                    method,
                    body,
                    headers,
                    kind: "fetch",
                    initiator: "window.fetch"
                });

                return originalFetch.apply(this, arguments).then(response => {
                    Promise.all([
                        monitor.readResponseBody(response),
                        Promise.resolve([...response.headers.entries()].map(([name, value]) => ({ name, value })))
                    ]).then(([responseBody, responseHeaders]) => {
                        monitor.update(id, {
                            status: response.status,
                            responseType: response.headers?.get("content-type") || null,
                            responseHeaders,
                            responseBody,
                            durationMs: Date.now() - started
                        });
                    });
                    return response;
                }, error => {
                    monitor.update(id, {
                        error: String(error?.message || error),
                        durationMs: Date.now() - started
                    });
                    throw error;
                });
            };

            let installed = false;
            const exported = typeof exportFunction === "function"
                ? exportFunction(wrapper, target, { allowCrossOriginArguments: true })
                : wrapper;

            try {
                Object.defineProperty(target, "fetch", {
                    configurable: true,
                    enumerable: true,
                    writable: true,
                    value: exported
                });
                installed = target.fetch === exported;
            } catch (error) {
                // Some managers permit assignment but reject defineProperty.
                try {
                    target.fetch = exported;
                    installed = target.fetch === exported;
                } catch (assignmentError) {
                    console.warn("[API Analyzer] Fetch hook unavailable in this sandbox:", assignmentError || error);
                }
            }

            if (installed) {
                this.fetchTarget = target;
                this.originals.fetch = originalFetch;
            }
        }

        installXHR() {
            const page = this.pageTarget;
            const XHR = page?.XMLHttpRequest;
            if (typeof XHR !== "function") return;
            const monitor = this;
            const prototype = XHR.prototype;
            const states = new WeakMap();
            const exportPageFunction = fn =>
                typeof exportFunction === "function"
                    ? exportFunction(fn, prototype, { allowCrossOriginArguments: true })
                    : fn;
            const defineMethod = (name, fn) => Object.defineProperty(prototype, name, {
                configurable: true,
                enumerable: false,
                writable: true,
                value: exportPageFunction(fn)
            });

            this.originals.xhrOpen = prototype.open;
            this.originals.xhrSend = prototype.send;
            this.originals.xhrSetRequestHeader = prototype.setRequestHeader;

            defineMethod("setRequestHeader", function (name, value) {
                const state = states.get(this) || { method: "GET", url: "", headers: [] };
                state.headers.push({ name: String(name), value: String(value) });
                states.set(this, state);
                return monitor.originals.xhrSetRequestHeader.apply(this, arguments);
            });
            defineMethod("open", function (method, url) {
                states.set(this, { method: String(method || "GET").toUpperCase(), url: String(url), headers: [] });
                return monitor.originals.xhrOpen.apply(this, arguments);
            });
            defineMethod("send", function (body) {
                const xhr = this;
                const state = states.get(xhr) || { method: "GET", url: "", headers: [] };
                const started = Date.now();
                const id = monitor.capture({
                    url: state.url,
                    method: state.method,
                    body,
                    headers: state.headers,
                    kind: "xhr",
                    initiator: "XMLHttpRequest"
                });
                if (id) {
                    xhr.addEventListener("loadend", function onLoadEnd() {
                        xhr.removeEventListener("loadend", onLoadEnd);
                        let responseType = xhr.getResponseHeader("content-type");
                        monitor.update(id, {
                            status: xhr.status || null,
                            responseType,
                            responseHeaders: String(xhr.getAllResponseHeaders() || "").trim().split(/[\r\n]+/).filter(Boolean).map(line => {
                                const index = line.indexOf(":");
                                return index > 0 ? { name: line.slice(0, index).trim(), value: line.slice(index + 1).trim() } : null;
                            }).filter(Boolean),
                            responseBody: xhr.responseType === "" || xhr.responseType === "text"
                                ? monitor.scrubText(String(xhr.responseText || "").slice(0, monitor.bodyLimit))
                                : xhr.responseType === "json"
                                    ? monitor.sanitizeObject(xhr.response)
                                    : "[Non-text response omitted]",
                            durationMs: Date.now() - started,
                            error: xhr.status === 0 ? "Network error or request aborted" : null
                        });
                    });
                }
                return monitor.originals.xhrSend.apply(this, arguments);
            });
        }

        captureForm(event) {
            const form = event.target;
            if (!(form instanceof HTMLFormElement)) return;
            const action = form.getAttribute("action") || location.href;
            const method = (form.getAttribute("method") || "GET").toUpperCase();
            const data = new FormData(form);
            const body = {};
            for (const [key, value] of data.entries()) {
                body[key] = value instanceof File ? "[File: " + value.name + "]" : this.redact(key, value);
            }
            this.capture({
                url: action,
                method,
                body: method === "GET" ? null : body,
                kind: "form",
                initiator: "HTML form"
            });
        }

        installForms() {
            document.addEventListener("submit", this.formHandler, true);
        }

        installWebSocket() {
            const page = this.pageTarget;
            const Original = page?.WebSocket;
            if (typeof Original !== "function") return;
            const monitor = this;
            const Wrapped = new Proxy(Original, {
                construct(target, args) {
                    const socket = Reflect.construct(target, args, target);
                    const url = args[0];
                    monitor.capture({ url, method: "CONNECT", kind: "websocket", initiator: "WebSocket" });
                    socket.addEventListener("message", event => {
                        monitor.capture({
                            url: socket.url || url,
                            method: "RECEIVE",
                            body: typeof event.data === "string" ? event.data : "[Binary frame omitted]",
                            kind: "websocket",
                            initiator: "WebSocket message"
                        });
                    });
                    return socket;
                }
            });
            Object.defineProperty(page, "WebSocket", {
                configurable: true, enumerable: true, writable: true, value: Wrapped
            });
            this.originals.WebSocket = Original;
            this.originals.WebSocketSend = Original.prototype.send;
            const send = function (data) {
                monitor.capture({
                    url: this.url,
                    method: "SEND",
                    body: typeof data === "string" ? data : "[Binary frame omitted]",
                    kind: "websocket",
                    initiator: "WebSocket.send"
                });
                return monitor.originals.WebSocketSend.apply(this, arguments);
            };
            Object.defineProperty(Original.prototype, "send", {
                configurable: true, writable: true, value:
                    typeof exportFunction === "function"
                        ? exportFunction(send, Original.prototype, { allowCrossOriginArguments: true })
                        : send
            });
        }

        installEventSource() {
            const page = this.pageTarget;
            const Original = page?.EventSource;
            if (typeof Original !== "function") return;
            const monitor = this;
            const Wrapped = new Proxy(Original, {
                construct(target, args) {
                    const source = Reflect.construct(target, args, target);
                    const url = args[0];
                    monitor.capture({ url, method: "SUBSCRIBE", kind: "eventsource", initiator: "EventSource" });
                    source.addEventListener("message", event => {
                        monitor.capture({
                            url: source.url || url,
                            method: "RECEIVE",
                            body: typeof event.data === "string" ? event.data : "",
                            kind: "eventsource",
                            initiator: "EventSource message"
                        });
                    });
                    return source;
                }
            });
            Object.defineProperty(page, "EventSource", {
                configurable: true, enumerable: true, writable: true, value: Wrapped
            });
            this.originals.EventSource = Original;
        }

        installBeacon() {
            const page = this.pageTarget;
            const pageNavigator = page?.navigator;
            const original = pageNavigator?.sendBeacon;
            if (typeof original !== "function") return;
            const monitor = this;
            const wrapped = function (url, data) {
                monitor.capture({
                    url,
                    method: "POST",
                    body: data,
                    kind: "beacon",
                    initiator: "navigator.sendBeacon"
                });
                return original.apply(this, arguments);
            };
            Object.defineProperty(pageNavigator, "sendBeacon", {
                configurable: true, enumerable: true, writable: true,
                value: typeof exportFunction === "function"
                    ? exportFunction(wrapped, pageNavigator, { allowCrossOriginArguments: true })
                    : wrapped
            });
            this.originals.sendBeacon = original;
        }

        captureExistingResources() {
            try {
                const performance = this.pageTarget?.performance ||
                    this.page?.performance || window.performance;
                if (typeof performance?.getEntriesByType !== "function") return;

                const entries = performance.getEntriesByType("resource");
                for (const entry of entries) {
                    if (!["fetch", "xmlhttprequest"].includes(entry.initiatorType)) continue;
                    const url = this.normalizeUrl(entry.name);
                    if (!url) continue;

                    this.capture({
                        url: url.href,
                        method: "UNKNOWN",
                        kind: "resource-timing",
                        initiator: entry.initiatorType,
                        durationMs: entry.duration
                    });
                }
            } catch (error) {
                console.warn("[API Analyzer] Existing resource history could not be read:", error);
            }
        }

        installPerformanceObserver() {
            try {
                // Accessing PerformanceObserver through Firefox/Tampermonkey
                // Xray wrappers can itself throw a permission error.
                const Observer = this.pageTarget?.PerformanceObserver ||
                    this.page?.PerformanceObserver ||
                    window.PerformanceObserver;
                if (typeof Observer !== "function") return;

                this.observer = new Observer(list => {
                    for (const entry of list.getEntries()) {
                        if (!["fetch", "xmlhttprequest"].includes(entry.initiatorType)) continue;
                        const url = this.normalizeUrl(entry.name);
                        if (!url) continue;
                        this.capture({
                            url: url.href,
                            method: "UNKNOWN",
                            kind: "resource-timing",
                            initiator: entry.initiatorType,
                            durationMs: entry.duration
                        });
                    }
                });

                // PerformanceObserver converts its options as a WebIDL
                // dictionary and reads "buffered" even when omitted. A plain
                // userscript-realm object can trigger Firefox Xray permission
                // errors, so construct the options in the page realm.
                const PageObject = this.pageTarget?.Object;
                const PageArray = this.pageTarget?.Array;
                if (typeof PageObject !== "function" || typeof PageArray !== "function") {
                    this.observer.disconnect();
                    this.observer = null;
                    return;
                }
                const options = new PageObject();
                const entryTypes = new PageArray();
                entryTypes.push("resource");
                options.entryTypes = entryTypes;
                this.observer.observe(options);
            } catch (error) {
                this.observer = null;
                console.warn("[API Analyzer] Performance observer unavailable:", error);
            }
        }

        async restore() {
            try {
                const saved = await this.Framework.Storage.getMetadata(this.storageKey);
                if (!saved || saved.version !== 1 || saved.origin !== location.origin) return;
                this.records = Array.isArray(saved.records) ? saved.records.slice(-this.maxRecords) : [];
                const restoredEndpoints = Array.isArray(saved.endpoints)
                    ? saved.endpoints
                    : this.records.map(record => {
                        try {
                            const url = new URL(record.url);
                            return url.origin + url.pathname;
                        } catch { return null; }
                    }).filter(Boolean);
                this.endpoints = new Set(restoredEndpoints.slice(-this.maxEndpoints));
            } catch (error) {
                console.warn("[API Analyzer] Stored requests could not be restored:", error);
            }
        }

        scheduleSave() {
            clearTimeout(this.flushTimer);
            this.flushTimer = setTimeout(() => this.save(), 600);
            // Continuous streams must not postpone persistence indefinitely.
            if (!this.maxFlushTimer) this.maxFlushTimer = setTimeout(() => this.save(), 5000);
        }

        async save() {
            clearTimeout(this.flushTimer);
            clearTimeout(this.maxFlushTimer);
            this.flushTimer = null;
            this.maxFlushTimer = null;
            try {
                await this.Framework.Storage.saveMetadata(this.storageKey, {
                    version: 1,
                    origin: location.origin,
                    updatedAt: new Date().toISOString(),
                    endpoints: [...this.endpoints],
                    records: this.records
                });
            } catch (error) {
                console.warn("[API Analyzer] Request history persistence failed:", error);
            }
        }

        async clear() {
            this.records = [];
            this.endpoints.clear();
            this.recentRequestKeys.clear();
            await this.Framework.Storage.deleteMetadata(this.storageKey);
        }

        async destroy() {
            this.active = false;
            clearTimeout(this.flushTimer);
            clearTimeout(this.maxFlushTimer);
            await this.save();
            document.removeEventListener("submit", this.formHandler, true);
            window.removeEventListener("aih:webstructure-ready", this.webStructureHandler);
            if (this.observer) this.observer.disconnect();
            const page = this.fetchTarget || this.pageTarget;
            if (this.originals.fetch && page.fetch !== this.originals.fetch) {
                try {
                    Object.defineProperty(page, "fetch", {
                        configurable: true,
                        enumerable: true,
                        writable: true,
                        value: this.originals.fetch
                    });
                } catch {
                    try { page.fetch = this.originals.fetch; } catch { }
                }
            }
            this.fetchTarget = null;
            if (this.originals.xhrOpen && page.XMLHttpRequest) Object.defineProperty(page.XMLHttpRequest.prototype, "open", { configurable: true, writable: true, value: this.originals.xhrOpen });
            if (this.originals.xhrSend && page.XMLHttpRequest) Object.defineProperty(page.XMLHttpRequest.prototype, "send", { configurable: true, writable: true, value: this.originals.xhrSend });
            if (this.originals.xhrSetRequestHeader && page.XMLHttpRequest) Object.defineProperty(page.XMLHttpRequest.prototype, "setRequestHeader", { configurable: true, writable: true, value: this.originals.xhrSetRequestHeader });
            if (this.originals.WebSocket) Object.defineProperty(page, "WebSocket", { configurable: true, writable: true, value: this.originals.WebSocket });
            if (this.originals.WebSocketSend && page.WebSocket) Object.defineProperty(page.WebSocket.prototype, "send", { configurable: true, writable: true, value: this.originals.WebSocketSend });
            if (this.originals.EventSource) Object.defineProperty(page, "EventSource", { configurable: true, writable: true, value: this.originals.EventSource });
            if (this.originals.sendBeacon && page.navigator) Object.defineProperty(page.navigator, "sendBeacon", { configurable: true, writable: true, value: this.originals.sendBeacon });
        }

        getRecords() {
            return this.records.slice().reverse();
        }

        getEndpoints() {
            return [...this.endpoints];
        }
    }

    ns.NetworkMonitor = NetworkMonitor;
    Framework.register(NetworkMonitor.id, NetworkMonitor);
})(globalThis, Framework);
