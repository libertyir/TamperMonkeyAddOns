(function () {
    "use strict";

    const namespace = globalThis.AnonymousInspectorDebugMode;
    if (!namespace) {
        throw new Error("DebugModeInspector namespace is not initialized.");
    }

    class DiagnosticsScanner {
        constructor(options = {}) {
            this.maxProbes = options.maxProbes ?? 12;
            this.routes = [
                {
                    path: "/_debugbar/open",
                    id: "laravel-debugbar-endpoint",
                    platform: "Laravel",
                    title: "Laravel Debugbar endpoint",
                    patterns: [/phpdebugbar|debugbar.*(?:messages|collectors)|"__meta"/is]
                },
                {
                    path: "/_profiler",
                    id: "symfony-profiler-endpoint",
                    platform: "Symfony",
                    title: "Symfony Profiler endpoint",
                    patterns: [/Symfony Profiler|sf-toolbar|_profiler|Request\/Response/is]
                },
                {
                    path: "/telescope",
                    id: "laravel-telescope-endpoint",
                    platform: "Laravel",
                    title: "Laravel Telescope dashboard",
                    patterns: [/Laravel Telescope|telescope::|telescope-dashboard/is]
                },
                {
                    path: "/horizon",
                    id: "laravel-horizon-endpoint",
                    platform: "Laravel",
                    title: "Laravel Horizon dashboard",
                    patterns: [/Laravel Horizon|horizon::|horizon-dashboard/is]
                },
                {
                    path: "/elmah.axd",
                    id: "elmah-error-log-endpoint",
                    platform: ".NET",
                    title: "ELMAH error log interface",
                    patterns: [/Error Log for|ELMAH|ErrorLogPage/is]
                },
                {
                    path: "/trace.axd",
                    id: "aspnet-trace-endpoint",
                    platform: ".NET",
                    title: "ASP.NET trace viewer",
                    patterns: [/Application Trace|Trace Information|ASP\.NET Trace/is]
                },
                {
                    path: "/server-status",
                    id: "apache-server-status",
                    platform: "Apache",
                    title: "Apache server-status interface",
                    patterns: [/Apache Server Status|Server uptime|Total accesses|BusyWorkers/is]
                },
                {
                    path: "/server-info",
                    id: "apache-server-info",
                    platform: "Apache",
                    title: "Apache server-info interface",
                    patterns: [/Apache Server Information|Server Settings|Loaded Modules/is]
                },
                {
                    path: "/actuator/env",
                    id: "spring-actuator-env",
                    platform: "Spring",
                    title: "Spring Boot Actuator environment endpoint",
                    patterns: [/propertySources|activeProfiles|configurationProperties/is]
                },
                {
                    path: "/actuator/configprops",
                    id: "spring-actuator-configprops",
                    platform: "Spring",
                    title: "Spring Boot Actuator configuration properties",
                    patterns: [/contexts.*beans|configurationProperties|prefix.*properties/is]
                },
                {
                    path: "/__debug__",
                    id: "werkzeug-debugger-endpoint",
                    platform: "Flask / Werkzeug",
                    title: "Werkzeug debugger endpoint",
                    patterns: [/Werkzeug Debugger|This is the Werkzeug interactive debugger|console\.log/is]
                }
            ];
        }

        safeSnippet(body, match) {
            const value = String(match || body || "")
                .replace(/(password|passwd|token|secret|api[_-]?key)\s*[:=]\s*["']?[^\s"'&,;<>]+/gi, "$1=[REDACTED]")
                .replace(/https?:\/\/[^\s/@:]+:[^\s/@]+@/gi, "https://[REDACTED]@");
            return value.slice(0, 240);
        }

        async run(context = {}) {
            const manager = context.requestManager;
            if (!manager || typeof manager.get !== "function") {
                return {
                    findings: [],
                    metadata: { completed: false, error: "RequestManager is unavailable.", probes: 0 }
                };
            }

            const origin = context.origin || new URL(context.url || location.href).origin;
            const findings = [];
            const errors = [];
            let probes = 0;

            const routes = [
                ...this.routes,
                {
                    path: "/.aih-debug-probe-" + Math.random().toString(36).slice(2, 10),
                    id: "controlled-error-page-probe",
                    platform: "Generic",
                    title: "Controlled nonexistent-route error response",
                    diagnosticProbe: true,
                    patterns: [
                        /Whoops!|Laravel.Exceptions|Ignition.Solutions/i,
                        /Django Version:|Page not found at|Using the URLconf defined in/i,
                        /Werkzeug Debugger|Traceback \(most recent call last\)/i,
                        /Server Error in .*Application|Developer Exception Page|System.Web.HttpException/i,
                        /PHP (?:Fatal error|Warning|Parse error):|Stack trace:/i,
                        /Whitelabel Error Page|org.springframework.|java.lang./i,
                        /at [\w.$]+ \(.*\.js:\d+:\d+\)|ReferenceError:|TypeError:/i,
                        /ActionController::RoutingError|ActionDispatch::RoutingError/i,
                        /goroutine \d+ \[running\]|panic:/i
                    ]
                }
            ];

            for (const route of routes.slice(0, this.maxProbes)) {
                let url;
                try {
                    url = new URL(route.path, origin).href;
                    const response = await manager.get(url, {
                        allowErrorContent: route.diagnosticProbe === true,
                        cache: false
                    });
                    probes++;

                    if ((!response?.ok && !route.diagnosticProbe) ||
                        typeof response?.body !== "string" || !response.body) {
                        continue;
                    }

                    const match = route.patterns
                        .map(pattern => response.body.match(pattern))
                        .find(Boolean);

                    if (!match) continue;

                    findings.push({
                        id: route.id,
                        platform: route.platform,
                        type: route.diagnosticProbe ? "debug-error-disclosure" : "diagnostic-endpoint",
                        classification: route.diagnosticProbe ? "debug-details-disclosed" : "exposed",
                        confidence: route.diagnosticProbe ? 0.93 : 0.96,
                        title: route.title,
                        description: route.diagnosticProbe
                            ? "A harmless request to a randomized nonexistent route returned framework exception details, indicating verbose error reporting may be enabled."
                            : route.title + " is publicly accessible and returned its expected diagnostic signature.",
                        value: this.safeSnippet(response.body, match[0]),
                        source: "Bounded same-origin diagnostic route check",
                        url,
                        severity: route.diagnosticProbe ? "high" : "medium",
                        diagnosticProbe: route.diagnosticProbe === true
                    });
                } catch (error) {
                    probes++;
                    errors.push({ url: url || route.path, message: error.message });
                }
            }

            return {
                findings,
                metadata: {
                    completed: true,
                    probes,
                    matchedEndpoints: findings.length,
                    errors
                }
            };
        }
    }

    namespace.DiagnosticsScanner = DiagnosticsScanner;
})();