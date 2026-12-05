(function () {
    "use strict";
    const namespace = globalThis.AnonymousInspectorDebugMode;
    if (!namespace) throw new Error("DebugModeInspector namespace is not initialized.");

    class DiagnosticsScanner {
        constructor(options = {}) {
            this.maxProbes = options.maxProbes ?? 32;
            this.maxPages = options.maxPages ?? 4;
            this.maxParameters = options.maxParameters ?? 2;
            this.errorPatterns = [
                /Traceback \(most recent call last\)/i,
                /Stack trace:|Exception Details:|Exception in thread/i,
                /Server Error in .*Application|Developer Exception Page/i,
                /Django Version:|Using the URLconf defined in/i,
                /Werkzeug Debugger|Whoops!|Ignition Solutions/i,
                /System\.Web\.HttpException|ASP\.NET.*Runtime Error/i,
                /PHP (?:Fatal error|Warning|Parse error):/i,
                /java\.lang\.[A-Za-z]+Exception|org\.springframework\./i,
                /ActionController::RoutingError|ActionDispatch::RoutingError/i,
                /panic:|goroutine \d+ \[running\]/i,
                /ReferenceError:|TypeError: .* at .*\.js:\d+/i
            ];
            this.pathPattern = new RegExp("[A-Z]:[\\\\/](?:inetpub|wwwroot|home|sites|app)[^\\s\"'<>]*|/(?:var/www|home/[^/]+|srv/www|usr/share/nginx|opt/[^/]+|app)/[^\\s\"'<>]*", "i");
        }

        safeSnippet(value) {
            return String(value || "")
                .replace(/(password|passwd|token|secret|api[_-]?key)\s*[:=]\s*["']?[^\s"'&,;<>]+/gi, "$1=[REDACTED]")
                .replace(/https?:\/\/[^\s/@:]+:[^\s/@]+@/gi, "https://[REDACTED]@")
                .slice(0, 320);
        }

        async collectPages(context, origin) {
            const pages = new Map();
            const add = raw => {
                try {
                    const url = new URL(raw, origin);
                    if (url.origin !== origin || !["http:", "https:"].includes(url.protocol)) return;
                    url.hash = "";
                    pages.set(url.href, url.href);
                } catch { /* Ignore malformed observations. */ }
            };
            add(context.url || location.href);
            const service = context.requestManager?.Framework?.SiteIntelligence;
            let resources = [];
            try {
                resources = await service?.getAllResources?.() || [];
            } catch { resources = []; }
            for (const resource of resources) if (resource?.url) add(resource.url);
            return [...pages.values()].slice(0, this.maxPages);
        }

        async run(context = {}) {
            const manager = context.requestManager;
            if (!manager || typeof manager.request !== "function") {
                return { findings: [], metadata: { completed: false, error: "RequestManager is unavailable.", probes: 0 } };
            }

            const origin = context.origin || new URL(context.url || location.href).origin;
            const findings = [];
            const errors = [];
            const probeLog = [];
            const seen = new Set();
            let probes = 0;
            const inspect = (response, label, url) => {
                if (!response) return;
                const body = typeof response.body === "string" ? response.body : "";
                const matches = this.errorPatterns.map(pattern => body.match(pattern)).filter(Boolean);
                const physicalPath = body.match(this.pathPattern);
                if (!matches.length && !physicalPath) return;
                const signature = [response.status, matches[0]?.[0], physicalPath?.[0]].join("|");
                if (seen.has(signature)) return;
                seen.add(signature);
                findings.push({
                    id: "debug-error-disclosure-" + findings.length,
                    platform: "Generic",
                    type: "debug-error-disclosure",
                    classification: "debug-details-disclosed",
                    confidence: physicalPath ? 0.99 : 0.94,
                    title: physicalPath ? "Server physical path disclosed" : "Detailed server error disclosed",
                    description: "A controlled HTTP diagnostic request returned framework exception details or an internal filesystem path.",
                    value: this.safeSnippet(physicalPath?.[0] || matches[0]?.[0] || body),
                    source: "Controlled raw HTTP diagnostics",
                    url,
                    severity: physicalPath ? "critical" : "high",
                    httpStatus: response.status,
                    method: response.method,
                    probe: label,
                    responseHeaders: {
                        server: response.headers?.server || null,
                        contentType: response.contentType || null,
                        poweredBy: response.headers?.["x-powered-by"] || null
                    }
                });
            };

            const send = async (url, label, options = {}) => {
                if (probes >= this.maxProbes) return null;
                try {
                    const response = await manager.request(url, {
                        ...options, raw: true, force: true, cache: false
                    });
                    probes++;
                    probeLog.push({
                        label, method: response.method, url: response.url,
                        status: response.status, duration: response.duration,
                        contentType: response.contentType,
                        allow: response.headers?.allow || null,
                        server: response.headers?.server || null
                    });
                    inspect(response, label, url);
                    return response;
                } catch (error) {
                    probes++;
                    const method = String(options.method || "GET").toUpperCase();
                    const message = error?.message || String(error);
                    probeLog.push({
                        label, method, url,
                        status: "REQUEST_FAILED",
                        duration: null,
                        error: message
                    });
                    errors.push({ label, method, url, message });
                    return null;
                }
            };

            const nonce = () => Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
            const randomPath = prefix => new URL("/.aih-" + prefix + "-" + nonce(), origin).href;

            // Mandatory, first probe: a unique nonexistent URL to force an error response.
            await send(randomPath("error"), "mandatory-random-error", { method: "GET" });

            // Method handling on isolated, randomized paths. No application identifiers or data.
            await send(randomPath("head"), "HEAD", { method: "HEAD" });
            await send(origin + "/", "OPTIONS-root", { method: "OPTIONS" });
            await send(randomPath("post"), "POST-json", {
                method: "POST",
                headers: { "Content-Type": "application/json", "Accept": "application/json" },
                body: "{\"__aih_probe__\":true}"
            });
            await send(randomPath("put"), "PUT-empty", { method: "PUT" });
            await send(randomPath("patch"), "PATCH-empty", { method: "PATCH" });
            await send(randomPath("delete"), "DELETE-empty", { method: "DELETE" });

            const pages = await this.collectPages(context, origin);
            const currentPage = pages[0] || context.url || origin + "/";
            for (const accept of ["application/json", "text/plain", "application/xml", "text/html"]) {
                if (probes >= this.maxProbes) break;
                await send(currentPage, "accept-" + accept, {
                    method: "GET", headers: { "Accept": accept }
                });
            }

            // Content-Type variations are isolated to fresh random paths and small synthetic bodies.
            const contentTypes = [
                ["application/json", "{\"__aih_probe__\":true}"],
                ["application/x-www-form-urlencoded", "__aih_probe__=true"],
                ["text/plain", "aih-diagnostic-probe"]
            ];
            for (const [contentType, body] of contentTypes) {
                if (probes >= this.maxProbes) break;
                await send(randomPath("content"), "content-type-" + contentType, {
                    method: "POST",
                    headers: { "Content-Type": contentType, "Accept": "application/json, text/plain, */*" },
                    body
                });
            }

            // Type mutations use only parameter names discovered in observed WebStructure URLs.
            const parameters = [];
            for (const page of pages) {
                const parsed = new URL(page);
                // URLSearchParams.keys() is not consistently iterable in
                // some userscript/browser compatibility layers. forEach()
                // is broadly supported and preserves the same parameter set.
                parsed.searchParams.forEach((value, key) => {
                    if (parameters.length < this.maxParameters &&
                        !parameters.some(item => item.key === key)) {
                        parameters.push({ page, key });
                    }
                });
                if (parameters.length >= this.maxParameters) break;
            }
            for (const parameter of parameters) {
                for (const value of ["aih-invalid-string", "[]", "null", "-999999999999999999"]) {
                    if (probes >= this.maxProbes) break;
                    const target = new URL(parameter.page);
                    target.searchParams.set(parameter.key, value);
                    await send(target.href, "parameter-type-" + parameter.key, {
                        method: "GET", headers: { "Accept": "application/json, text/html, */*" }
                    });
                }
            }

            return {
                findings,
                metadata: {
                    completed: true, probes, matchedEndpoints: findings.length,
                    pagesInspected: pages.length,
                    observedParameters: parameters.map(item => item.key),
                    probeLog, errors
                }
            };
        }
    }

    namespace.DiagnosticsScanner = DiagnosticsScanner;
})();
