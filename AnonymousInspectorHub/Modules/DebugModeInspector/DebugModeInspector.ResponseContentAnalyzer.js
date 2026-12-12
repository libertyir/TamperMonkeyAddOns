(function () {
    "use strict";
    const namespace = globalThis.AnonymousInspectorDebugMode;
    if (!namespace) throw new Error("DebugModeInspector namespace is not initialized.");

    class ResponseContentAnalyzer {
        constructor(options = {}) {
            this.maxCandidates = options.maxCandidates ?? 100;
            this.maxBodyLength = options.maxBodyLength ?? 1024 * 1024;
            this.pathPattern = /(?:[A-Z]:[\\/](?:inetpub|wwwroot|users|home|sites|app|xampp|wamp)[^\\s"'<>]{0,400}|\/(?:var\/www|home\/[^/]+|srv\/www|usr\/share\/nginx|opt\/[^/]+|app)\/[^\s"'<>]{1,400})/gi;
            this.sourcePattern = /(?:in\s+|from\s+|file\s*[:=]?\s*["']?)(\/?(?:[\w.@-]+\/)+[\w.@-]+\.(?:php\d*|phtml|inc|asp|aspx|jsp|jspx|py|rb|js|ts|java|go|cs|vb))(?::(\d+))?/gi;
            this.frameworks = [
                { platform: "Laravel", pattern: /Laravel|Illuminate\\|laravel\\framework|Whoops!|Ignition/i, version: /Laravel\s+v?([0-9]+(?:\.[0-9]+){1,2})/i },
                { platform: "Symfony", pattern: /Symfony\\Component\\|Symfony Exception|Symfony\\Bundle\\|symfony\/http-kernel/i, version: /Symfony(?:\s+Framework)?\s+v?([0-9]+(?:\.[0-9]+){1,2})/i },
                { platform: "PHP", pattern: /PHP (?:Fatal error|Warning|Parse error)|Uncaught (?:Error|Exception)|PHP Version/i, version: /PHP\s+Version\s*:?\s*([0-9]+(?:\.[0-9]+){1,2})/i },
                { platform: "ASP.NET", pattern: /Server Error in ['"]\/['"] Application|ASP\.NET|System\.Web\.HttpException|Microsoft\.AspNetCore/i, version: /ASP\.NET Version:\s*([0-9.]+)/i },
                { platform: "Django", pattern: /Django Version:|django\.core\.|Using the URLconf defined in/i, version: /Django Version:\s*([0-9.]+)/i },
                { platform: "Flask", pattern: /Werkzeug Debugger|Flask application|werkzeug\.exceptions/i, version: null },
                { platform: "Node.js", pattern: /Node\.js v[0-9]|Error: Cannot find module|node:internal\//i, version: /Node\.js v([0-9.]+)/i },
                { platform: "Java", pattern: /java\.lang\.[A-Za-z]+Exception|org\.springframework\.|Whitelabel Error Page/i, version: null },
                { platform: "Ruby on Rails", pattern: /ActionController::|ActionDispatch::|Rails\.root/i, version: null },
                { platform: "ThinkPHP", pattern: /think\\(?:exception|db)\\|vendor\/topthink\/framework/i, version: /ThinkPHP\s+v?([0-9.]+)/i },
                { platform: "WordPress", pattern: /wp-includes\/|wp-content\/|WP_Error|WordPress/i, version: /WordPress\s+([0-9.]+)/i },
                { platform: "Go", pattern: /panic:|goroutine \d+ \[running\]:|runtime\/panic.go/i, version: null },
                { platform: "ColdFusion", pattern: /ColdFusion\s+(?:Error|Exception)|coldfusion\.runtime\./i, version: /ColdFusion\s+([0-9.]+)/i }
            ];
        }

        safeSnippet(value) {
            return String(value || "")
                .replace(/(password|passwd|token|secret|api[_-]?key|app_key|db_password|aws_secret_access_key)\s*[:=]\s*["']?[^\s"'&,;<>]+/gi, "$1=[REDACTED]")
                .replace(/Bearer\s+[A-Za-z0-9._~+\/= -]+/gi, "Bearer [REDACTED]")
                .replace(/https?:\/\/[^\s/@:]+:[^\s/@]+@/gi, "https://[REDACTED]@")
                .replace(/\s+/g, " ")
                .slice(0, 320);
        }

        analyze(response, options = {}) {
            const body = typeof response?.body === "string" ? response.body.slice(0, this.maxBodyLength) : "";
            const status = Number(response.status ?? response.httpStatus) || null;
            if (!body && !(status >= 400 && status <= 599)) return [];
            const text = body
                .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
                .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
                .replace(/<[^>]+>/g, " ")
                .replace(/&(?:nbsp|quot|#39|amp);/gi, " ")
                .replace(/\s+/g, " ");
            const findings = [];
            const seen = new Set();
            const add = finding => {
                const key = [finding.type, finding.platform, finding.value, finding.url].join("|");
                if (seen.has(key)) return;
                seen.add(key);
                findings.push({
                    ...finding,
                    url: options.url || response.url || null,
                    httpStatus: status,
                    method: response.method || "GET",
                    source: options.source || "HTTP response monitoring"
                });
            };

            if (status >= 400 && status <= 599) {
                const reasons = {
                    400: "Bad Request", 401: "Unauthorized", 403: "Forbidden",
                    404: "Not Found", 405: "Method Not Allowed", 408: "Request Timeout",
                    413: "Content Too Large", 429: "Too Many Requests",
                    500: "Internal Server Error", 501: "Not Implemented",
                    502: "Bad Gateway", 503: "Service Unavailable", 504: "Gateway Timeout"
                };
                add({
                    id: "http-status-" + status + "-" + (options.url || response.url || "response"),
                    platform: "HTTP",
                    type: "http-error-response",
                    classification: "observed-http-error",
                    confidence: 1,
                    severity: "info",
                    title: "HTTP " + status + " " + (response.statusText || reasons[status] || "Error Response"),
                    description: "An error status was observed on a naturally occurring page or resource response. No request was generated by passive monitoring.",
                    value: "HTTP " + status + " " + (response.statusText || reasons[status] || "Error Response")
                });
            }

            const errorLike = (status >= 400 && status <= 599) ||
                /Symfony Exception|Whoops!|Ignition|Exception Details:|Exception Type:|[A-Za-z_$][\\w.$]*Exception\\b|Stack trace|Traceback|Server Error|Fatal error|MethodNotAllowedHttpException|HTTP\\s+5\\d\\d/i.test(text);

            if (errorLike) {
                for (const framework of this.frameworks) {
                    if (!framework.pattern.test(text)) continue;
                    const versionMatch = framework.version ? text.match(framework.version) : null;
                    add({
                        id: "response-platform-" + framework.platform.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
                        platform: framework.platform,
                        type: "platform-identification",
                        classification: "framework-fingerprint",
                        confidence: 0.96,
                        severity: "info",
                        title: framework.platform + " identified in server response",
                        description: "Framework-specific exception or diagnostic content was observed in a response.",
                        value: versionMatch ? framework.platform + " " + versionMatch[1] : framework.platform
                    });
                }

                const methodError = text.match(/The\s+(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)\s+method\s+is\s+not\s+supported\s+for\s+route\s+([^\.\s]+)[\s\S]{0,240}?Supported\s+methods:\s*([A-Z,\s|]+)/i);
                if (methodError) {
                    add({
                        id: "route-method-not-allowed-" + methodError[2],
                        platform: "Laravel/Symfony",
                        type: "route-method-restriction",
                        classification: "framework-exception-context",
                        confidence: 0.99,
                        severity: "info",
                        title: "Framework route and allowed HTTP methods identified",
                        value: "Route: " + methodError[2] + " | Received: " + methodError[1].toUpperCase() + " | Supported: " + methodError[3].trim().replace(/\s+/g, " "),
                        route: methodError[2],
                        receivedMethod: methodError[1].toUpperCase(),
                        supportedMethods: methodError[3].trim().split(/[\s,|]+/).filter(Boolean)
                    });
                }

                const requestUri = text.match(/(?:Request URI|Request URL|URI|URL)\s*:?\s*(\/[^\s"'<>]{1,300})/i);
                const routeName = text.match(/(?:Route Name|Route)\s*:?\s*([A-Za-z0-9_.:/-]{2,180})/i);
                if (routeName) routeName[1] = routeName[1].replace(/[.,;:]+$/, "");
                if (requestUri || routeName) {
                    add({
                        id: "framework-request-context-" + (requestUri?.[1] || routeName?.[1] || "unknown"),
                        platform: "Generic",
                        type: "request-route-context",
                        classification: "request-context-disclosed",
                        confidence: 0.88,
                        severity: "info",
                        title: "Request and route context extracted from exception",
                        value: [requestUri?.[1] ? "URI: " + requestUri[1] : null, routeName?.[1] ? "Route: " + routeName[1] : null].filter(Boolean).join(" | "),
                        requestUri: requestUri?.[1] || null,
                        route: routeName?.[1] || null
                    });
                }

                const exceptionMatch = text.match(/(?:[A-Za-z_][\w.]*Exception|MethodNotAllowedHttpException|HttpException|ErrorException)/);
                if (exceptionMatch) {
                    add({
                        id: "server-exception-" + exceptionMatch[0].replace(/[^a-z0-9]+/gi, "-").toLowerCase(),
                        platform: "Generic",
                        type: "server-exception",
                        classification: "exception-details-observed",
                        confidence: 0.94,
                        severity: "info",
                        title: "Server-side exception details observed",
                        value: this.safeSnippet(exceptionMatch[0])
                    });
                }

                const stackLines = [...text.matchAll(/(?:#\d+\s+|at\s+|in\s+)[^\s]{1,220}(?:\([^)]*\))?(?:\s+\([^)]*\))?/g)]
                    .slice(0, 80).map(match => this.safeSnippet(match[0]));
                if (stackLines.length) {
                    add({
                        id: "server-stack-trace-" + (options.url || response.url || "page"),
                        platform: "Generic",
                        type: "stack-trace",
                        classification: "source-stack-disclosed",
                        confidence: 0.9,
                        severity: "high",
                        title: "Server stack trace details exposed",
                        value: stackLines.join("\n").slice(0, 12000),
                        stackFrames: stackLines
                    });
                }
            }

            if (errorLike) {
            const paths = new Map();
            this.pathPattern.lastIndex = 0;
            for (const match of text.matchAll(this.pathPattern)) {
                const value = match[0].replace(/[),.;]+$/, "");
                if (!paths.has(value)) paths.set(value, { path: value, type: "physical-filesystem-path", confidence: 0.99 });
                if (paths.size >= this.maxCandidates) break;
            }
            this.sourcePattern.lastIndex = 0;
            for (const match of text.matchAll(this.sourcePattern)) {
                const value = match[1] + (match[2] ? ":" + match[2] : "");
                if (!paths.has(value)) paths.set(value, { path: value, type: "source-file-path", line: match[2] || null, confidence: 0.95 });
                if (paths.size >= this.maxCandidates) break;
            }
            if (paths.size) {
                const entries = [...paths.values()];
                add({
                    id: "response-path-disclosure-" + entries.map(item => item.path).join("|").slice(0, 120).replace(/[^a-z0-9]+/gi, "-"),
                    platform: "Generic",
                    type: "response-content-path-disclosure",
                    classification: "internal-path-disclosed",
                    confidence: Math.max(...entries.map(item => item.confidence)),
                    severity: "high",
                    title: "Server source and filesystem paths disclosed",
                    description: "Diagnostic response content exposed server-side source locations or physical filesystem paths.",
                    value: entries.map(item => item.path).join("\n").slice(0, 12000),
                    candidates: entries
                });
            }

            }

            const server = response.headers?.server || response.headers?.Server;
            if (server) add({
                id: "response-server-" + String(server).slice(0, 100),
                platform: "Web Server",
                type: "server-identification",
                classification: "server-fingerprint",
                confidence: 0.9,
                severity: "info",
                title: "Web server identified from response headers",
                value: String(server).slice(0, 240)
            });

            return findings;
        }
    }

    namespace.ResponseContentAnalyzer = ResponseContentAnalyzer;
})();