(function () {
    "use strict";
    const namespace = globalThis.AnonymousInspectorDebugMode;
    if (!namespace) throw new Error("DebugModeInspector namespace is not initialized.");

    class DiagnosticsScanner {
        constructor(options = {}) {
            this.maxProbes = options.maxProbes ?? 30;
            this.randomPathCount = options.randomPathCount ?? 2;
            this.methods = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE", "PROPFIND", "COPY", "MOVE", "LOCK", "UNLOCK", "SEARCH"];
            this.errorSignatureAnalyzer = typeof namespace.ErrorSignatureAnalyzer === "function"
                ? new namespace.ErrorSignatureAnalyzer()
                : null;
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

        nonce() {
            return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
        }

        safeSnippet(value) {
            return String(value || "")
                .replace(/(password|passwd|token|secret|api[_-]?key)\s*[:=]\s*["']?[^\s"'&,;<>]+/gi, "$1=[REDACTED]")
                .replace(/https?:\/\/[^\s/@:]+:[^\s/@]+@/gi, "https://[REDACTED]@")
                .slice(0, 320);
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
            const statusCounts = {};
            let probes = 0;
            let analyzedResponseBodies = 0;

            const inspect = (response, label, url) => {
                if (!response) return;
                const body = typeof response.body === "string" ? response.body : "";
                if (body) analyzedResponseBodies++;
                const signatures = this.errorSignatureAnalyzer?.analyze(response, {
                    source: "Controlled error stimulation: " + label,
                    url
                }) || [];

                for (const finding of signatures) {
                    // Plain Server headers on successful responses are not useful
                    // debugging evidence. Keep version disclosure only on errors.
                    if (finding.type === "server-identification") continue;
                    // Expected 404 responses are recorded in the probe log, not
                    // promoted to findings unless their bodies expose diagnostics. 
                    if (finding.type === "http-error-response" && Number(response.status) === 404) continue;
                    if (finding.type === "server-version-disclosure" && Number(response.status) < 400) continue;
                    const key = [finding.type, finding.platform, finding.value, response.method, url].join("|");
                    if (seen.has(key)) continue;
                    seen.add(key);
                    findings.push({
                        ...finding,
                        url: response.url || url,
                        method: response.method,
                        httpStatus: response.status,
                        probe: label,
                        requestPath: new URL(url).pathname + new URL(url).search,
                        responseHeaders: {
                            server: response.headers?.server || response.headers?.Server || null,
                            contentType: response.contentType || response.headers?.["content-type"] || null,
                            poweredBy: response.headers?.["x-powered-by"] || null
                        }
                    });
                }

                // Preserve generic stack/path disclosures not covered by the
                // specialized signature catalogue, but never report generic 200 pages.
                if (Number(response.status) < 400 || !body) return;
                const pathMatch = body.match(/(?:[A-Z]:[\\/](?:inetpub|wwwroot|users|home|sites|app)[^\s"'<>]{0,400}|\/(?:var\/www|home\/[^/]+|srv\/www|usr\/share\/nginx|opt\/[^/]+|app)\/[^\s"'<>]{1,400})/i);
                const stackMatch = body.match(/(?:#\d+\s+|at\s+)[^\s]{1,220}(?:\([^)]*\))?/);
                if (!pathMatch && !stackMatch) return;
                const type = pathMatch ? "response-content-path-disclosure" : "stack-trace";
                const key = [type, response.method, url, pathMatch?.[0] || stackMatch?.[0]].join("|");
                if (seen.has(key)) return;
                seen.add(key);
                findings.push({
                    id: "controlled-error-" + findings.length,
                    platform: "Generic",
                    type,
                    classification: pathMatch ? "internal-path-disclosed" : "source-stack-disclosed",
                    confidence: 0.98,
                    severity: "critical",
                    title: pathMatch ? "Server filesystem path disclosed" : "Server stack trace disclosed",
                    description: "The error response exposes a concrete server-side path or stack frame.",
                    value: this.safeSnippet(pathMatch?.[0] || stackMatch?.[0]),
                    path: pathMatch?.[0] || null,
                    url: response.url || url,
                    method: response.method,
                    httpStatus: response.status,
                    probe: label,
                    requestPath: new URL(url).pathname + new URL(url).search,
                    responseHeaders: {
                        server: response.headers?.server || response.headers?.Server || null,
                        contentType: response.contentType || null
                    }
                });
            };

            const send = async (url, method, label) => {
                if (probes >= this.maxProbes) return null;
                try {
                    const response = await manager.request(url, {
                        method,
                        raw: true,
                        fresh: true,
                        cache: false,
                        // No payload, cookies beyond same-origin browser defaults,
                        // or application-specific data are sent.
                        body: ["POST", "PUT", "PATCH", "DELETE"].includes(method) ? "" : undefined,
                        headers: { "Accept": "text/html,application/json,text/plain,*/*" }
                    });
                    probes++;
                    const status = Number(response.status) || 0;
                    statusCounts[status] = (statusCounts[status] || 0) + 1;
                    probeLog.push({
                        label, method, url: response.url || url, status,
                        duration: response.duration, size: response.size || 0,
                        contentType: response.contentType || null,
                        truncated: response.truncated === true
                    });
                    inspect(response, label, url);
                    return response;
                } catch (error) {
                    probes++;
                    const message = error?.message || String(error);
                    errors.push({ label, method, url, message });
                    probeLog.push({ label, method, url, status: "REQUEST_FAILED", error: message });
                    return null;
                }
            };

            // Deep Analyze deliberately does NOT enumerate SiteIntelligence,
            // inspect resource inventories, or crawl links/files.
            // It creates fresh, unpredictable non-existent routes and varies
            // HTTP verbs only against those invalid routes.
            const invalidTargets = Array.from({ length: this.randomPathCount }, (_, index) =>
                new URL("/.aih-invalid-" + this.nonce() + (index ? ".php" : ""), origin).href
            );

            for (const target of invalidTargets) {
                for (const method of this.methods) {
                    if (probes >= this.maxProbes) break;
                    await send(target, method, "invalid-path-" + method);
                }
            }

            // Known framework diagnostic/error endpoints are tested with GET
            // only. Never send mutating verbs to real application routes.
            for (const route of this.mandatoryRoutes) {
                if (probes >= this.maxProbes) break;
                await send(new URL(route.path, origin).href, "GET", "known-error-route:" + route.label);
            }

            // Include the detailed response-content analyzer output. These records
            // contain framework versions, exception types, source paths and line numbers.
            for (const finding of manager.getContentFindings?.() || []) {
                if (["server-identification", "server-version-disclosure"].includes(finding.type) &&
                    Number(finding.httpStatus) < 400) continue;
                if (finding.type === "http-error-response" && Number(finding.httpStatus) === 404) continue;
                const key = [finding.type, finding.platform, finding.value, finding.method, finding.url].join("|");
                if (seen.has(key)) continue;
                seen.add(key);
                findings.push({
                    ...finding,
                    probe: "controlled-error-stimulation",
                    requestPath: (() => { try { const u = new URL(finding.url); return u.pathname + u.search; } catch { return null; } })()
                });
            }

            return {
                findings,
                metadata: {
                    completed: errors.length === 0 && probes > 0,
                    partial: errors.length > 0,
                    mode: "controlled-error-stimulation",
                    probes,
                    invalidTargets,
                    methodsTested: this.methods,
                    analyzedResponseBodies,
                    statusCounts,
                    mandatoryRoutesChecked: probeLog.filter(item => item.label.startsWith("known-error-route:")).length,
                    matchedFindings: findings.length,
                    probeLog,
                    errors,
                    siteIntelligenceCrawling: false,
                    resourceInventoryScanned: false
                }
            };
        }
    }

    namespace.DiagnosticsScanner = DiagnosticsScanner;
})();