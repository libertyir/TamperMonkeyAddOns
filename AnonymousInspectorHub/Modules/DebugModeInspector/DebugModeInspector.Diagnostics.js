(function () {
    "use strict";
    const namespace = globalThis.AnonymousInspectorDebugMode;
    if (!namespace) throw new Error("DebugModeInspector namespace is not initialized.");

    class DiagnosticsScanner {
        constructor(options = {}) {
            this.maxProbes = options.maxProbes ?? 24;
            this.maxPages = options.maxPages ?? 5;
            this.maxParameters = options.maxParameters ?? 2;
            this.errorSignatureAnalyzer = typeof namespace.ErrorSignatureAnalyzer === "function"
                ? new namespace.ErrorSignatureAnalyzer()
                : null;
            this.errorPatterns = [
                /Traceback \(most recent call last\)/i,
                /Stack trace:|Exception Details:|Exception in thread/i,
                /Server Error in .*Application|Developer Exception Page/i,
                /Django Version:|Using the URLconf defined in/i,
                /Werkzeug Debugger|Whoops!|Ignition Solutions/i,
                /System\.Web\.HttpException|ASP\.NET.*Runtime Error/i,
                /PHP (?:Fatal error|Warning|Parse error):/i,
                /ThinkPHP.*(?:Exception|Error)|think[\\/]exception[\\/]|vendor[\\/]topthink[\\/]framework/i,
                /java\.lang\.[A-Za-z]+Exception|org\.springframework\./i,
                /ActionController::RoutingError|ActionDispatch::RoutingError/i,
                /panic:|goroutine \d+ \[running\]/i,
                /ReferenceError:|TypeError: .* at .*\.js:\d+/i
            ];
            this.pathPattern = new RegExp("[A-Z]:[\\\\/](?:inetpub|wwwroot|home|sites|app)[^\\s\\\"'<>]*|/(?:var/www|home/[^/]+|srv/www|usr/share/nginx|opt/[^/]+|app)/[^\\s\\\"'<>]*", "i");
            this.mandatoryRoutes = [
                { path: "/trace.axd", label: ".NET trace endpoint" },
                { path: "/elmah.axd", label: "ELMAH error log endpoint" },
                { path: "/_ignition/health-check", label: "Laravel Ignition diagnostic endpoint" },
                { path: "/__debug__/", label: "Django debug endpoint" },
                { path: "/rails/info", label: "Rails diagnostic endpoint" },
                { path: "/error", label: "Generic error route" },
                { path: "/500", label: "HTTP 500 error route" },
                { path: "/404", label: "HTTP 404 error route" }
            ];
        }

        safeSnippet(value) {
            return String(value || "")
                .replace(/(password|passwd|token|secret|api[_-]?key)\s*[:=]\s*["']?[^\s"'&,;<>]+/gi, "$1=[REDACTED]")
                .replace(/https?:\/\/[^\s/@:]+:[^\s/@]+@/gi, "https://[REDACTED]@")
                .slice(0, 320);
        }

        async collectKnownUrls(context, origin) {
            const urls = new Map();
            const add = raw => {
                try {
                    const url = new URL(raw, origin);
                    if (url.origin !== origin || !["http:", "https:"].includes(url.protocol)) return;
                    url.hash = "";
                    urls.set(url.href, url.href);
                } catch { /* Ignore malformed observations. */ }
            };

            add(context.url || location.href);

            // Read-only access: this is the only source of previously discovered
            // URLs. No link traversal, crawling, discovery, or repository writes.
            const service = context.siteIntelligence ||
                context.requestManager?.Framework?.SiteIntelligence;
            let resourceCount = 0;
            let readError = null;
            if (service && typeof service.getAllResources === "function") {
                try {
                    const resources = await service.getAllResources();
                    resourceCount = Array.isArray(resources) ? resources.length : 0;
                    for (const resource of Array.isArray(resources) ? resources : []) {
                        if (resource?.url) add(resource.url);
                    }
                } catch (error) {
                    readError = error?.message || String(error);
                }
            }

            return {
                urls: [...urls.values()].slice(0, this.maxPages),
                resourceCount,
                readError,
                readOnly: true
            };
        }

        async run(context = {}) {
            const manager = context.requestManager;
            if (!manager || typeof manager.request !== "function") {
                return {
                    findings: [],
                    metadata: {
                        completed: false,
                        error: "RequestManager is unavailable.",
                        probes: 0
                    }
                };
            }

            const origin = context.origin || new URL(context.url || location.href).origin;
            const findings = [];
            const errors = [];
            const probeLog = [];
            const seenFindings = new Set();
            const statusCounts = {};
            let probes = 0;

            let analyzedResponseBodies = 0;
            let signatureFindings = 0;
            const inspect = (response, label, url) => {
                if (!response) return;
                const body = typeof response.body === "string" ? response.body : "";
                if (body) analyzedResponseBodies++;

                // Analyze every captured response body, including ordinary
                // 4xx/5xx error templates such as Nginx 403/404/500/501 pages.
                const signatures = this.errorSignatureAnalyzer?.analyze(response, {
                    source: "Controlled HTTP diagnostics: " + label,
                    url
                }) || [];
                for (const finding of signatures) {
                    const signature = [finding.id || finding.type, url].join("|");
                    if (seenFindings.has(signature)) continue;
                    seenFindings.add(signature);
                    signatureFindings++;
                    findings.push({
                        ...finding,
                        method: response.method,
                        probe: label
                    });
                }
                if (signatures.length) return;

                // Keep a generic fallback for stack/path disclosures not
                // represented by the specialized signature catalogue.
                const matches = this.errorPatterns.map(pattern => body.match(pattern)).filter(Boolean);
                const physicalPath = body.match(this.pathPattern);
                if (!matches.length && !physicalPath) return;

                const signature = ["generic", response.status, url, matches[0]?.[0], physicalPath?.[0]].join("|");
                if (seenFindings.has(signature)) return;
                seenFindings.add(signature);

                findings.push({
                    id: "debug-error-disclosure-" + findings.length,
                    platform: "Generic",
                    type: "debug-error-disclosure",
                    classification: "debug-details-disclosed",
                    confidence: physicalPath ? 0.99 : 0.94,
                    title: physicalPath ? "Server physical path disclosed" : "Detailed server error disclosed",
                    description: "An HTTP diagnostic response exposed framework exception details or an internal filesystem path.",
                    value: this.safeSnippet(physicalPath?.[0] || matches[0]?.[0] || body),
                    source: "Controlled HTTP diagnostics",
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
                        ...options,
                        raw: true,
                        fresh: true
                    });
                    probes++;
                    const status = Number(response.status) || 0;
                    statusCounts[status] = (statusCounts[status] || 0) + 1;
                    probeLog.push({
                        label,
                        method: response.method,
                        url: response.url || url,
                        status,
                        duration: response.duration,
                        size: response.size || 0,
                        truncated: response.truncated === true,
                        contentType: response.contentType || null,
                        server: response.headers?.server || null
                    });
                    inspect(response, label, url);
                    return response;
                } catch (error) {
                    probes++;
                    const method = String(options.method || "GET").toUpperCase();
                    const message = error?.message || String(error);
                    probeLog.push({
                        label,
                        method,
                        url,
                        status: "REQUEST_FAILED",
                        duration: null,
                        error: message
                    });
                    errors.push({ label, method, url, message });
                    return null;
                }
            };

            const nonce = () =>
                Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
            const randomPath = (kind, suffix = "") =>
                new URL("/.aih-" + kind + "-" + nonce() + suffix, origin).href;

            const known = await this.collectKnownUrls(context, origin);

            // Always test the currently displayed route with safe methods.
            // HEAD/OPTIONS can expose a framework's 405 handling without
            // submitting forms or changing application state.
            const currentUrl = context.url || location.href;
            await send(currentUrl, "current-page-HEAD", { method: "HEAD" });
            await send(currentUrl, "current-page-OPTIONS", { method: "OPTIONS" });

            // 1. Inspect URLs already present in SiteIntelligence (plus the
            // current page). This is a bounded read-only list, never a crawl.
            for (const url of known.urls) {
                if (probes >= this.maxProbes) break;
                await send(url, "known-siteintelligence-url", { method: "GET" });
            }

            // 2. Generate independent random same-origin paths. The actual
            // response status is observed; no status code is assumed.
            const randomTargets = [
                randomPath("missing"),
                randomPath("missing", ".php"),
                randomPath("missing", ".aspx"),
                randomPath("missing", ".jsp"),
                new URL("/__aih__/" + nonce() + "/", origin).href,
                new URL("/" + nonce() + "/index.html", origin).href
            ];
            for (const url of randomTargets) {
                if (probes >= this.maxProbes) break;
                await send(url, "random-error-path", { method: "GET" });
            }

            // 3. Known diagnostic/error routes are always checked, regardless
            // of whether a platform was detected.
            for (const route of this.mandatoryRoutes) {
                if (probes >= this.maxProbes) break;
                const url = new URL(route.path, origin).href;
                await send(url, "mandatory-" + route.label, { method: "GET" });
            }

            // 4. Mutate only query parameter names already observed in the
            // read-only SiteIntelligence URL list. Never invent parameter names.
            const parameters = [];
            for (const page of known.urls) {
                const parsed = new URL(page);
                parsed.searchParams.forEach((value, key) => {
                    if (parameters.length < this.maxParameters &&
                        !parameters.some(item => item.key === key)) {
                        parameters.push({ page, key });
                    }
                });
                if (parameters.length >= this.maxParameters) break;
            }

            for (const parameter of parameters) {
                for (const value of ["aih-invalid-" + nonce(), "[]"]) {
                    if (probes >= this.maxProbes) break;
                    const target = new URL(parameter.page);
                    target.searchParams.set(parameter.key, value);
                    await send(target.href, "known-parameter-" + parameter.key, {
                        method: "GET",
                        headers: { "Accept": "application/json, text/html, */*" }
                    });
                }
            }

            const knownPaths = known.urls.map(raw => new URL(raw).pathname);

            return {
                findings,
                metadata: {
                    completed: errors.length === 0 && probes > 0,
                    partial: errors.length > 0,
                    probes,
                    analyzedResponseBodies,
                    signatureFindings,
                    statusCounts,
                    knownResourceCount: known.resourceCount,
                    knownUrlsInspected: known.urls.length,
                    knownPaths,
                    siteIntelligenceReadOnly: known.readOnly,
                    siteIntelligenceReadError: known.readError,
                    observedParameters: parameters.map(item => item.key),
                    randomPathsGenerated: randomTargets.length,
                    mandatoryRoutes: this.mandatoryRoutes.map(item => item.path),
                    matchedEndpoints: findings.length,
                    probeLog,
                    errors
                }
            };
        }
    }

    namespace.DiagnosticsScanner = DiagnosticsScanner;
})();