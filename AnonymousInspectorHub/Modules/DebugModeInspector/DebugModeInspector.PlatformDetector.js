(function () {
    "use strict";

    const namespace =
        globalThis.AnonymousInspectorDebugMode;

    if (!namespace) {
        throw new Error(
            "DebugModeInspector namespace is not initialized."
        );
    }

    class PlatformDetector {

        // ==================================================
        // PLATFORM SIGNATURES
        // ==================================================

        static signatures = {

            DotNet: {
                headers: [
                    { name: "x-powered-by", pattern: /asp\.net/i, weight: 0.68 },
                    { name: "x-aspnet-version", pattern: /.+/i, weight: 0.68 },
                    { name: "x-aspnetmvc-version", pattern: /.+/i, weight: 0.68 },
                    { name: "server", pattern: /microsoft-iis|kestrel/i, weight: 0.58 },
                    { name: "set-cookie", pattern: /(?:^|[,; ])(?:\.aspnet|asp\.net_sessionid)/i, weight: 0.45 }
                ],
                patterns: [
                    /ASP\.NET/i,
                    /Microsoft\.AspNetCore/i,
                    /System\.Web/i,
                    /__VIEWSTATE/i,
                    /__EVENTVALIDATION/i,
                    /Server Error in ['"]\/['"] Application/i,
                    /Developer Exception Page/i,
                    /Microsoft\.NETCore\.App/i,
                    /Kestrel/i
                ],

                strongPatterns: [
                    {
                        id: "aspnet-detailed-error-page",
                        pattern: /Server Error in ['"]\/['"] Application/i,
                        weight: 0.90
                    },
                    {
                        id: "dotnet-framework-version",
                        pattern: /\.NET Framework Version\s*:\s*\d+(?:\.\d+){1,3}/i,
                        weight: 0.95
                    },
                    {
                        id: "aspnet-runtime-version",
                        pattern: /ASP\.NET Version\s*:\s*\d+(?:\.\d+){1,3}/i,
                        weight: 0.95
                    }
                ],

                paths: [
                    /\/_framework\//i,
                    /\/aspnet_client\//i
                ],

                globals: [
                    "__doPostBack",
                    "Sys",
                    "WebForm_PostBackOptions"
                ]
            },

            Laravel: {
                headers: [
                    { name: "set-cookie", pattern: /(?:^|[,; ])laravel_session=/i, weight: 0.5 },
                    { name: "x-powered-by", pattern: /laravel/i, weight: 0.68 }
                ],
                patterns: [
                    /Laravel/i,
                    /Illuminate\\[A-Z]/,
                    /Illuminate\\\\/,
                    /Whoops!/i,
                    /vendor\/laravel\//i,
                    /laravel_session/i,
                    /APP_DEBUG/i
                ],

                paths: [
                    /\/vendor\/laravel\//i,
                    /\/storage\/framework\//i
                ],

                globals: []
            },

            Django: {
                headers: [
                    { name: "set-cookie", pattern: /(?:^|[,; ])csrftoken=/i, weight: 0.45 },
                    { name: "x-powered-by", pattern: /django/i, weight: 0.68 }
                ],
                patterns: [
                    /Django Version:/i,
                    /Request Method:/i,
                    /Exception Type:/i,
                    /Exception Value:/i,
                    /Using the URLconf defined in/i,
                    /django\.core\.handlers/i,
                    /django\.template/i
                ],

                paths: [
                    /\/static\/admin\//i
                ],

                globals: []
            },

            PHP: {
                headers: [
                    { name: "x-powered-by", pattern: /^php(?:\/|$|\s)/i, weight: 0.68 },
                    { name: "x-php-version", pattern: /.+/i, weight: 0.68 }
                ],
                patterns: [
                    /PHP Fatal error:/i,
                    /PHP Parse error:/i,
                    /PHP Warning:/i,
                    /PHP Notice:/i,
                    /Uncaught (?:Error|Exception):/i,
                    /Stack trace:/i,
                    /<\/?b>Fatal error<\/?b>/i,
                    /Powered by PHP/i
                ],

                paths: [
                    /\.php(?:\/|$|\?)/i
                ],

                globals: []
            },

            ThinkPHP: {
                headers: [
                    { name: "x-powered-by", pattern: /thinkphp/i, weight: 0.72 },
                    { name: "server", pattern: /thinkphp/i, weight: 0.55 }
                ],
                patterns: [
                    /ThinkPHP(?:\s+(?:Framework\s*)?[vV]?\s*\d+(?:\.\d+){1,2})/i,
                    /think[\\/]exception[\\/](?:ErrorException|Handle|HttpException)/i,
                    /think[\\/](?:App|Request|Route|route|facade)\b/i,
                    /vendor[\\/]topthink[\\/]framework/i,
                    /thinkphp[\\/]library[\\/]think/i,
                    /think_exception\.tpl/i,
                    /APP_DEBUG|SHOW_ERROR_MSG|app_debug/i
                ],
                paths: [
                    /\/thinkphp\//i,
                    /\/vendor\/topthink\/framework\//i
                ],
                globals: []
            },

            WordPress: {
                headers: [
                    { name: "x-powered-by", pattern: /wordpress/i, weight: 0.68 },
                    { name: "x-generator", pattern: /wordpress/i, weight: 0.68 },
                    { name: "link", pattern: /api\.w\.org/i, weight: 0.68 },
                    { name: "x-pingback", pattern: /xmlrpc\.php/i, weight: 0.58 },
                    { name: "set-cookie", pattern: /(?:^|[,; ])(?:wordpress_logged_in_|wp-settings-)/i, weight: 0.55 }
                ],
                patterns: [
                    /wp-content/i,
                    /wp-includes/i,
                    /WordPress database error/i,
                    /\/wp-json\//i,
                    /name=["']generator["'][^>]*WordPress/i,
                    /content=["']WordPress/i
                ],

                paths: [
                    /\/wp-content\//i,
                    /\/wp-includes\//i,
                    /\/wp-admin\//i
                ],

                globals: [
                    "wp",
                    "wpApiSettings"
                ]
            },

            Flask: {
                headers: [
                    { name: "server", pattern: /werkzeug/i, weight: 0.68 },
                    { name: "x-powered-by", pattern: /flask|werkzeug/i, weight: 0.68 }
                ],
                patterns: [
                    /Werkzeug Debugger/i,
                    /This is the Werkzeug interactive debugger/i,
                    /PIN:/i,
                    /Traceback \(most recent call last\):/i,
                    /flask\.app/i
                ],

                paths: [],

                globals: []
            },

            Node: {
                headers: [
                    { name: "x-powered-by", pattern: /express|node\.js/i, weight: 0.68 },
                    { name: "server", pattern: /node(?:\.js)?|express/i, weight: 0.58 },
                    { name: "set-cookie", pattern: /(?:^|[,; ])connect\.sid=/i, weight: 0.45 }
                ],
                patterns: [
                    /node_modules\//i,
                    /Express/i,
                    /X-Powered-By:\s*Express/i,
                    /at Object\.<anonymous>/i,
                    /internal\/process\/task_queues/i
                ],

                paths: [
                    /\/node_modules\//i
                ],

                globals: []
            },

            Java: {
                headers: [
                    { name: "x-powered-by", pattern: /servlet|spring/i, weight: 0.68 },
                    { name: "server", pattern: /tomcat|jetty|undertow/i, weight: 0.58 },
                    { name: "set-cookie", pattern: /(?:^|[,; ])jsessionid=/i, weight: 0.45 }
                ],
                patterns: [
                    /Whitelabel Error Page/i,
                    /org\.springframework\./i,
                    /java\.lang\.[A-Z]/i,
                    /javax\.servlet\./i,
                    /jakarta\.servlet\./i,
                    /DispatcherServlet/i,
                    /Tomcat Web Server/i,
                    /Apache Tomcat/i
                ],

                paths: [
                    /\/WEB-INF\//i,
                    /\/servlet\//i
                ],

                globals: []
            },

            Rails: {
                headers: [
                    { name: "x-powered-by", pattern: /phusion passenger|rails/i, weight: 0.68 },
                    { name: "set-cookie", pattern: /(?:^|[,; ])_.*_session=/i, weight: 0.45 }
                ],
                patterns: [
                    /ActionController::/i,
                    /ActiveRecord::/i,
                    /Rails\.root/i,
                    /consider_all_requests_local/i,
                    /Action View/i,
                    /Action Dispatch/i,
                    /Ruby on Rails/i
                ],

                paths: [
                    /\/assets\/application-[a-z0-9]+\.js/i
                ],

                globals: []
            },

            IIS: {
                headers: [{ name: "server", pattern: /Microsoft-IIS(?:\/[0-9.]+)?/i, weight: 0.88 }],
                patterns: [/Microsoft-IIS\/[0-9.]+/i, /HTTP Error 500\.[0-9]+/i, /Detailed Error Information/i],
                paths: [], globals: [], minimumConfidence: 0.15
            },

            Nginx: {
                headers: [
                    { name: "server", pattern: /(?:^|\s)(?:nginx(?:\/[\d.]+)?|openresty(?:\/[\d.]+)?)(?:\s|$)/i, weight: 0.82 },
                    { name: "via", pattern: /nginx/i, weight: 0.52 }
                ],
                patterns: [
                    /Welcome to nginx!/i,
                    /<center>\s*nginx(?:\/[\d.]+)?\s*<\/center>/i,
                    /<center>\s*openresty(?:\/[\d.]+)?\s*<\/center>/i,
                    /nginx(?:\/[\d.]+)?\s+(?:is\s+)?(?:not found|bad gateway|gateway time-?out|forbidden)/i
                ],
                paths: [],
                globals: [],
                minimumConfidence: 0.10
            },

            Go: {
                headers: [
                    { name: "server", pattern: /^go(?:\s|$)/i, weight: 0.58 },
                    { name: "x-powered-by", pattern: /golang/i, weight: 0.68 }
                ],
                patterns: [
                    /goroutine \d+ \[/i,
                    /panic:/i,
                    /runtime\/panic\.go/i,
                    /net\/http\.\(\*conn\)/i,
                    /http: panic serving/i
                ],

                paths: [],

                globals: []
            }
        };

        // ==================================================
        // CONFIGURATION
        // ==================================================

        static weights = {
            pattern: 0.12,
            path: 0.10,
            global: 0.08,
            generator: 0.25,
            header: 0.32
        };

        static minimumConfidence = 0.15;

        static maximumEvidence = 30;

        // ==================================================
        // CONSTRUCTOR
        // ==================================================

        constructor(options = {}) {
            this.options = options;
        }

        // ==================================================
        // SAFE TEXT EXTRACTION
        // ==================================================

        getPageText() {
            try {
                return document.documentElement
                    ? document.documentElement.innerText ||
                      document.documentElement.textContent ||
                      ""
                    : "";
            } catch {
                return "";
            }
        }

        getPageHTML() {
            try {
                return document.documentElement
                    ? document.documentElement.outerHTML || ""
                    : "";
            } catch {
                return "";
            }
        }

        // ==================================================
        // SCRIPT AND RESOURCE URLS
        // ==================================================

        getResourceUrls() {
            const urls = [];

            try {
                for (const element of document.querySelectorAll(
                    "script[src], link[href]"
                )) {
                    const raw =
                        element.getAttribute("src") ||
                        element.getAttribute("href");

                    if (!raw) continue;

                    try {
                        const url = new URL(
                            raw,
                            location.href
                        );

                        if (
                            url.protocol === "http:" ||
                            url.protocol === "https:"
                        ) {
                            urls.push(url.pathname);
                        }

                    } catch {
                        // Ignore malformed resource URLs.
                    }
                }
            } catch {
                // Ignore DOM access errors.
            }

            return [...new Set(urls)];
        }

        // ==================================================
        // META GENERATOR
        // ==================================================

        getGenerator() {
            try {
                const element = document.querySelector(
                    'meta[name="generator" i]'
                );

                return element
                    ? element.getAttribute("content") || ""
                    : "";

            } catch {
                return "";
            }
        }

        // ==================================================
        // GLOBAL DETECTION
        // ==================================================

        hasGlobal(name) {
            try {
                return name in globalThis &&
                    globalThis[name] !== undefined &&
                    globalThis[name] !== null;

            } catch {
                return false;
            }
        }

        // ==================================================
        // EVIDENCE MATCHING
        // ==================================================

        matchPatterns(text, patterns) {
            const matches = [];

            for (const pattern of patterns) {
                if (pattern.test(text)) {
                    matches.push({
                        type: "pattern",
                        value: pattern.source
                    });
                }
            }

            return matches;
        }

        matchStrongPatterns(text, patterns) {
            const matches = [];
            for (const signature of patterns || []) {
                if (signature?.pattern instanceof RegExp && signature.pattern.test(text)) {
                    matches.push({
                        type: "strong-pattern",
                        weight: Number.isFinite(signature.weight) ? signature.weight : 0.85,
                        value: signature.id || signature.pattern.source
                    });
                }
            }
            return matches;
        }

        matchPaths(paths, patterns) {
            const matches = [];

            for (const path of paths) {
                for (const pattern of patterns) {
                    if (pattern.test(path)) {
                        matches.push({
                            type: "path",
                            value: path
                        });

                        break;
                    }
                }
            }

            return matches;
        }

        matchGlobals(names) {
            const matches = [];

            for (const name of names) {
                if (this.hasGlobal(name)) {
                    matches.push({
                        type: "global",
                        value: name
                    });
                }
            }

            return matches;
        }

        matchGenerator(generator, platformId) {
            if (!generator) return [];

            const patterns = {
                DotNet: /ASP\.NET|\.NET/i,
                Laravel: /Laravel/i,
                Django: /Django/i,
                PHP: /PHP/i,
                WordPress: /WordPress/i,
                Flask: /Flask/i,
                Node: /Express|Node\.js/i,
                Java: /Spring|Java|Tomcat/i,
                Rails: /Rails/i,
                Go: /Go(?:lang)?/i
            };

            const pattern = patterns[platformId];

            if (pattern && pattern.test(generator)) {
                return [{
                    type: "generator",
                    value: generator
                }];
            }

            return [];
        }

        // ==================================================
        // RESPONSE HEADER MATCHING
        // ==================================================

        matchHeaders(headers, signatures) {
            const matches = [];
            if (!headers || typeof headers !== "object") return matches;
            for (const signature of signatures || []) {
                const value = headers[String(signature.name).toLowerCase()];
                if (typeof value === "string" && signature.pattern.test(value)) {
                    matches.push({
                        type: "header",
                        weight: signature.weight || PlatformDetector.weights.header,
                        value: signature.name.toLowerCase() + ": " + value.slice(0, 180)
                    });
                }
            }
            return matches;
        }

        // ==================================================
        // CONFIDENCE CALCULATION
        // ==================================================

        calculateConfidence(evidence) {
            if (!evidence.length) {
                return 0;
            }

            const weights =
                PlatformDetector.weights;

            let score = 0;

            const types = new Set();

            for (const item of evidence) {
                score += Number.isFinite(item.weight) ? item.weight : (weights[item.type] || 0);
                types.add(item.type);
            }

            // Multiple independent evidence types
            // increase confidence.

            if (types.size >= 2) {
                score += 0.10;
            }

            if (types.size >= 3) {
                score += 0.10;
            }

            // Repeated matches have diminishing value.

            const uniqueTypes = evidence.reduce(
                (result, item) => {
                    result[item.type] =
                        (result[item.type] || 0) + 1;

                    return result;
                },
                {}
            );

            for (const count of Object.values(uniqueTypes)) {
                if (count > 1) {
                    score += Math.min(
                        (count - 1) * 0.025,
                        0.10
                    );
                }
            }

            return Math.min(
                Number(score.toFixed(3)),
                1
            );
        }

        // ==================================================
        // DETECT ONE PLATFORM
        // ==================================================

        detectOne(
            platformId,
            signature,
            context
        ) {
            const evidence = [];

            evidence.push(
                ...this.matchHeaders(context.headers, signature.headers || [])
            );

            evidence.push(
                ...this.matchPatterns(
                    context.text,
                    signature.patterns || []
                )
            );

            evidence.push(
                ...this.matchStrongPatterns(
                    context.text,
                    signature.strongPatterns || []
                )
            );

            evidence.push(
                ...this.matchPaths(
                    context.paths,
                    signature.paths || []
                )
            );

            if (context.includeGlobals !== false) {
                evidence.push(
                    ...this.matchGlobals(signature.globals || [])
                );
            }

            evidence.push(
                ...this.matchGenerator(
                    context.generator,
                    platformId
                )
            );

            if (!evidence.length) {
                return null;
            }

            const confidence =
                this.calculateConfidence(evidence);

            const minimumConfidence = Number.isFinite(signature.minimumConfidence)
                ? signature.minimumConfidence
                : PlatformDetector.minimumConfidence;

            if (confidence < minimumConfidence) {
                return null;
            }

            const serverHeader = String(context.headers?.server || "");
            const poweredBy = String(context.headers?.["x-powered-by"] || "");
            let version = null;
            if (platformId === "IIS") version = serverHeader.match(/Microsoft-IIS\/([0-9]+(?:\.[0-9]+){0,3})/i)?.[1] || null;
            else if (platformId === "Nginx") version = serverHeader.match(/(?:nginx|openresty)\/([0-9]+(?:\.[0-9]+){0,3})/i)?.[1] || null;
            else if (platformId === "DotNet") {
                const frameworkVersion = context.text.match(/\.NET Framework Version\s*:\s*([0-9]+(?:\.[0-9]+){1,3})/i)?.[1];
                const aspNetVersion = context.text.match(/ASP\.NET Version\s*:\s*([0-9]+(?:\.[0-9]+){1,3})/i)?.[1]
                    || context.headers?.["x-aspnet-version"] || poweredBy.match(/ASP\.NET\s*([0-9.]+)/i)?.[1];
                version = [frameworkVersion ? ".NET Framework " + frameworkVersion : null, aspNetVersion ? "ASP.NET " + aspNetVersion : null].filter(Boolean).join(" | ") || null;
            } else if (platformId === "PHP") version = poweredBy.match(/PHP\/?([0-9]+(?:\.[0-9]+){1,3})/i)?.[1] || context.headers?.["x-php-version"] || null;
            else if (platformId === "ThinkPHP") version = context.text.match(/ThinkPHP(?:\s+(?:Framework\s*)?)?\s*[vV]?\s*([0-9]+(?:\.[0-9]+){1,2})/i)?.[1] || null;
            else if (platformId === "WordPress") version = context.text.match(/WordPress\s+([0-9]+(?:\.[0-9]+){1,2})/i)?.[1] || null;
            return { id: platformId, confidence, version, evidence: evidence.slice(0, PlatformDetector.maximumEvidence) };
        }

        // ==================================================
        // DETECT ALL PLATFORMS
        // ==================================================

        detectResponse(response = {}) {
            const text = String(response.body || response.content || "").slice(0, 1024 * 1024);
            const headers = {};
            for (const [name, value] of Object.entries(response.headers || {})) {
                headers[String(name).toLowerCase()] = Array.isArray(value) ? value.join(", ") : String(value ?? "");
            }
            const paths = [];
            try {
                const base = new URL(response.url || location.href, location.href);
                paths.push(base.pathname);
                for (const match of text.matchAll(/(?:src|href|action)\s*=\s*["']([^"'<>]+)["']/gi)) {
                    try {
                        const candidate = new URL(match[1], base);
                        if (candidate.origin === base.origin) paths.push(candidate.pathname);
                    } catch { }
                }
            } catch { }
            const generator = text.match(/<meta\b[^>]*name\s*=\s*["']generator["'][^>]*content\s*=\s*["']([^"']{1,160})["']/i)?.[1]
                || text.match(/<meta\b[^>]*content\s*=\s*["']([^"']{1,160})["'][^>]*name\s*=\s*["']generator["']/i)?.[1]
                || "";
            const context = { text, headers, paths: [...new Set(paths)], generator, includeGlobals: false };
            const results = [];
            for (const [platformId, signature] of Object.entries(PlatformDetector.signatures)) {
                const result = this.detectOne(platformId, signature, context);
                if (result) results.push({ ...result, source: "ResourceScanner response" });
            }
            return results.sort((a, b) => b.confidence - a.confidence);
        }

        async detect(context = {}) {
            const text = this.getPageText().slice(0, 500000);

            const html = this.getPageHTML().slice(0, 1000000);

            const generator = this.getGenerator();
            const paths = this.getResourceUrls();
            let headers = {};

            if (context.requestManager && typeof context.requestManager.get === "function") {
                try {
                    const response = await context.requestManager.get(
                        context.url || context.origin || location.href,
                        { cache: true }
                    );
                    headers = response?.headers || {};
                } catch (error) {
                    console.debug("[DebugModeInspector] Response-header fingerprint unavailable:", error.message);
                }
            }

            const detectionContext = {
                text: text + "\n" + html,
                generator,
                paths,
                headers
            };

            const results = [];

            for (
                const [platformId, signature] of
                Object.entries(
                    PlatformDetector.signatures
                )
            ) {
                const result = this.detectOne(
                    platformId,
                    signature,
                    detectionContext
                );

                if (result) {
                    results.push(result);
                }
            }

            results.sort((a, b) => {
                return b.confidence - a.confidence;
            });

            return results;
        }
    }

    // ==================================================
    // REGISTER SERVICE
    // ==================================================

    namespace.PlatformDetector = PlatformDetector;

})();