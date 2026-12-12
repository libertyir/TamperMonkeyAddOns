(function () {
    "use strict";
    const namespace = globalThis.AnonymousInspectorDebugMode;
    if (!namespace) throw new Error("DebugModeInspector namespace is not initialized.");

    class ErrorSignatureAnalyzer {
        constructor() {
            this.signatures = [
                { id: "thinkphp-debug-exception", platform: "ThinkPHP", pattern: /think[\\/]exception[\\/](?:ErrorException|Handle|HttpException)|think\\(?:Error|exception\\ErrorException)/i, severity: "high", confidence: 0.97, title: "ThinkPHP detailed exception page exposed" },
                { id: "thinkphp-stack", platform: "ThinkPHP", pattern: /(?:thinkphp[\\/]library[\\/]think|vendor[\\/]topthink[\\/]framework)[\s\S]{0,400}(?:Stack trace|#\d+|Exception)/i, severity: "high", confidence: 0.94, title: "ThinkPHP framework stack trace exposed" },
                { id: "thinkphp-debug-config", platform: "ThinkPHP", pattern: /\b(?:APP_DEBUG|SHOW_ERROR_MSG|app_debug)\s*[:=]\s*(?:true|1|on)/i, severity: "medium", confidence: 0.88, title: "ThinkPHP debug configuration appears enabled" },
                { id: "thinkphp-sql-error", platform: "ThinkPHP", pattern: /(?:think\\db\\|PDOException|SQLSTATE\[[A-Z0-9]+\])/i, severity: "high", confidence: 0.91, title: "ThinkPHP database exception details exposed" },
                { id: "thinkphp-version", platform: "ThinkPHP", pattern: /ThinkPHP(?:\s+(?:Framework\s*)?)?\s*[vV]?\s*\d+(?:\.\d+){1,2}/i, severity: "medium", confidence: 0.86, title: "ThinkPHP framework version disclosed" },
                { id: "php-fatal", platform: "PHP", pattern: /PHP Fatal error:|Fatal error:.*(?:\.php|on line \d+)/i, severity: "high", confidence: 0.96, title: "PHP fatal error details exposed" },
                { id: "php-warning", platform: "PHP", pattern: /PHP Warning:|Warning:.* in .+ on line \d+/i, severity: "medium", confidence: 0.86, title: "PHP warning details exposed" },
                { id: "php-exception", platform: "PHP", pattern: /Uncaught (?:Error|Exception|Throwable):/i, severity: "high", confidence: 0.94, title: "Uncaught PHP exception exposed" },
                { id: "laravel-whoops", platform: "Laravel", pattern: /Whoops!.*(?:Illuminate\\\\|Stack trace|Exception)/is, severity: "high", confidence: 0.98, title: "Laravel Whoops debug page exposed" },
                { id: "laravel-ignition", platform: "Laravel", pattern: /Ignition.*(?:Stack trace|Exception|Solution)/is, severity: "high", confidence: 0.97, title: "Laravel Ignition details exposed" },
                { id: "laravel-exception", platform: "Laravel", pattern: /Illuminate\\\\(?:Database|Routing|Http|Foundation)\\\\[A-Za-z0-9\\\\]+.*(?:Exception|Error)/is, severity: "high", confidence: 0.94, title: "Laravel exception details exposed" },
                { id: "laravel-method-not-allowed", platform: "Laravel/Symfony", pattern: /(?:Symfony\\\\+Component\\\\+HttpKernel\\\\+Exception\\\\+MethodNotAllowedHttpException|The\\s+(?:GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)\\s+method\\s+is\\s+not\\s+supported\\s+for\\s+route\\b[\\s\\S]{0,240}?Supported\\s+methods:\\s*[A-Z,\\s|]+)/i, severity: "info", confidence: 0.99, title: "Laravel route method restriction exception identified" },
                { id: "aspnet-runtime", platform: "DotNet", pattern: /Server Error in ['"]\/['"] Application|Runtime Error.*ASP\.NET|Exception Details:.*(?:System\.|Microsoft\.)/is, severity: "high", confidence: 0.96, title: "ASP.NET detailed runtime error exposed" },
                { id: "aspnet-stack", platform: "DotNet", pattern: / at (?:System|Microsoft)\.[A-Za-z0-9_.]+\(.*\)\s*(?:\r?\n\s*at )+/i, severity: "high", confidence: 0.90, title: "ASP.NET stack trace exposed" },
                { id: "django-debug", platform: "Django", pattern: /Django Version:\s*[\d.]+[\s\S]{0,500}Exception Type:/i, severity: "high", confidence: 0.98, title: "Django technical debug page exposed" },
                { id: "python-traceback", platform: "Python", pattern: /Traceback \(most recent call last\):[\s\S]{0,300}(?:File ["'][^"']+["'], line \d+|[A-Za-z]+Error:)/i, severity: "high", confidence: 0.94, title: "Python traceback exposed" },
                { id: "werkzeug-debugger", platform: "Flask", pattern: /Werkzeug Debugger|The debugger caught an exception in your WSGI application/i, severity: "critical", confidence: 0.99, title: "Werkzeug interactive debugger exposed" },
                { id: "node-stack", platform: "Node", pattern: /(?:TypeError|ReferenceError|SyntaxError):[\s\S]{0,250}at (?:Object\.|Module\.|process\.|\/[^ \r\n]+:\d+:\d+)/i, severity: "high", confidence: 0.90, title: "Node.js exception stack exposed" },
                { id: "java-stack", platform: "Java", pattern: /(?:Exception in thread ["'][^"']+["']|[\w.$]+Exception):[\s\S]{0,300}at [\w.$]+\([^)]*\.java:\d+\)/i, severity: "high", confidence: 0.94, title: "Java exception stack exposed" },
                { id: "rails-exception", platform: "Rails", pattern: /ActionController::RoutingError|ActionDispatch::ExceptionWrapper|Rails\.root/i, severity: "high", confidence: 0.91, title: "Rails detailed exception information exposed" },
                { id: "go-panic", platform: "Go", pattern: /panic: [\s\S]{0,250}goroutine \d+ \[running\]:/i, severity: "high", confidence: 0.94, title: "Go panic stack exposed" },
                { id: "nginx-default-error-page", platform: "Nginx", pattern: /<title>\s*(?:400 Bad Request|401 Authorization Required|403 Forbidden|404 Not Found|405 Not Allowed|408 Request Time-?out|413 Request Entity Too Large|414 Request-URI Too Large|416 Requested Range Not Satisfiable|429 Too Many Requests|500 Internal Server Error|501 Not Implemented|502 Bad Gateway|503 Service Temporarily Unavailable|504 Gateway Time-?out)\s*<\/title>[\s\S]{0,1800}<center>\s*nginx(?:\/[\d.]+)?\s*<\/center>/i, severity: "medium", confidence: 0.96, title: "Nginx default HTTP error page fingerprinted" },
                { id: "openresty-default-error-page", platform: "Nginx", pattern: /<title>\s*(?:400 Bad Request|401 Authorization Required|403 Forbidden|404 Not Found|405 Not Allowed|408 Request Time-?out|413 Request Entity Too Large|414 Request-URI Too Large|416 Requested Range Not Satisfiable|429 Too Many Requests|500 Internal Server Error|501 Not Implemented|502 Bad Gateway|503 Service Temporarily Unavailable|504 Gateway Time-?out)\s*<\/title>[\s\S]{0,1800}<center>\s*openresty(?:\/[\d.]+)?\s*<\/center>/i, severity: "medium", confidence: 0.96, title: "OpenResty (Nginx-based) default HTTP error page fingerprinted" },
                { id: "nginx-welcome-page", platform: "Nginx", pattern: /Welcome to nginx![\s\S]{0,500}(?:If you see this page|successfully installed and working)/i, severity: "info", confidence: 0.99, title: "Default Nginx welcome page exposed" },
                { id: "physical-path", platform: "Generic", pattern: /(?:\/var\/www\/[^<>\r\n" ]+|\/home\/[^\/\s]+\/[^<>\r\n" ]+|[A-Z]:\\(?:inetpub|wwwroot|users)\\[^<>\r\n" ]+)/i, severity: "medium", confidence: 0.84, title: "Internal server filesystem path disclosed" }
            ];
        }

        safeSnippet(value) {
            return String(value || "")
                .replace(/(password|passwd|token|secret|api[_-]?key|app_key|db_password|aws_secret_access_key)\s*[:=]\s*["']?[^ \r\n"'&,;<>]+/gi, "$1=[REDACTED]")
                .replace(/Bearer\s+[A-Za-z0-9._~+\/=-]+/gi, "Bearer [REDACTED]")
                .replace(/https?:\/\/[^\s/@:]+:[^\s/@]+@/gi, "https://[REDACTED]@")
                .slice(0, 320);
        }

        analyze(response, options = {}) {
            const body = typeof response?.body === "string" ? response.body : "";
            if (!body) return [];
            const findings = [];
            const seen = new Set();

            for (const signature of this.signatures) {
                const match = body.match(signature.pattern);
                if (!match || seen.has(signature.id)) continue;
                seen.add(signature.id);
                findings.push({
                    id: "error-signature-" + signature.id,
                    platform: signature.platform,
                    type: "debug-error-signature",
                    classification: signature.severity === "critical" ? "confirmed" : "exposed",
                    confidence: signature.confidence,
                    severity: signature.severity,
                    title: signature.title,
                    description: "A known server-side error signature was identified in a bounded diagnostic response. The response body is not retained in the finding.",
                    value: this.safeSnippet(match[0]),
                    source: options.source || "HTTP diagnostic response",
                    url: options.url || response.url || null,
                    httpStatus: Number(response.status) || null
                });
            }
            return findings;
        }
    }

    namespace.ErrorSignatureAnalyzer = ErrorSignatureAnalyzer;
})();