(function () {
    "use strict";
    const namespace = globalThis.AnonymousInspectorDebugMode;
    if (!namespace) throw new Error("DebugModeInspector namespace is not initialized.");

    class FrameworkDiagnostics {
        constructor() {
            this.routes = [
                { platform: "ThinkPHP", path: "/index.php", label: "ThinkPHP front controller" },
                { platform: "ThinkPHP", path: "/public/index.php", label: "ThinkPHP public entry point" },
                { platform: "Laravel", path: "/up", label: "Laravel health endpoint" },
                { platform: "Laravel", path: "/_ignition/health-check", label: "Laravel Ignition health check" },
                { platform: "Laravel", path: "/telescope", label: "Laravel Telescope route" },
                { platform: "Laravel", path: "/horizon", label: "Laravel Horizon route" },
                { platform: "Django", path: "/__debug__/", label: "Django Debug Toolbar route" },
                { platform: "Rails", path: "/rails/info", label: "Rails information route" }
            ];
        }

        async run(context = {}) {
            const manager = context.requestManager;
            const origin = context.origin || location.origin;
            if (!manager || typeof manager.head !== "function") {
                return {
                    findings: [],
                    metadata: { completed: false, error: "HEAD transport is unavailable.", probes: 0 }
                };
            }

            const detected = new Set(
                (context.detectedPlatforms || []).map(item => item.id)
            );
            const findings = [];
            const observations = [];
            const errors = [];
            let probes = 0;

            for (const route of this.routes) {
                if (detected.size && !detected.has(route.platform)) continue;
                const url = new URL(route.path, origin).href;
                try {
                    const response = await manager.head(url, { fresh: true });
                    probes++;
                    const status = Number(response.status) || 0;
                    observations.push({
                        platform: route.platform,
                        route: route.path,
                        status,
                        contentType: response.contentType || null
                    });

                    if ((status >= 200 && status < 400) || status === 401 || status === 403) {
                        const protectedRoute = status === 401 || status === 403;
                        findings.push({
                            id: "framework-route-" + route.platform.toLowerCase() + "-" + route.path.replace(/[^a-z0-9]+/gi, "-"),
                            platform: route.platform,
                            type: "framework-diagnostic-route",
                            classification: "suspected",
                            confidence: protectedRoute ? 0.58 : 0.68,
                            severity: "info",
                            title: route.label + (protectedRoute ? " (access-controlled)" : " (responding)"),
                            description: "A read-only HEAD request indicates that this conventional framework route responds or is access-controlled. No response body or diagnostic data was retrieved.",
                            value: "HTTP " + status,
                            source: "Read-only framework route metadata",
                            url
                        });
                    }
                } catch (error) {
                    probes++;
                    errors.push({ platform: route.platform, route: route.path, message: error.message });
                }
            }

            return {
                findings,
                metadata: {
                    completed: errors.length === 0,
                    probes,
                    observations,
                    errors,
                    responseBodiesRead: 0
                }
            };
        }
    }

    namespace.FrameworkDiagnostics = FrameworkDiagnostics;
})();