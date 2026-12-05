(function () {
"use strict";
const namespace = globalThis.AnonymousInspectorDebugMode;
if (!namespace) throw new Error("DebugModeInspector namespace is not initialized.");

class ResponseContentAnalyzer {
    constructor(options = {}) {
        this.maxCandidates = options.maxCandidates ?? 20;
        this.maxBodyLength = options.maxBodyLength ?? 128 * 1024;
        this.serverFilePattern = /(?:[A-Z]:[\\/](?:inetpub|wwwroot|users|home|sites|app|xampp|wamp)[^\\/\s"'<>]*|\/(?:var\/www|home\/[^/]+|srv\/www|usr\/share\/nginx|opt\/[^/]+|app)\/[^\s"'<>]+)/gi;
        this.sourceLocationPattern = /(?:in\s+|from\s+|file\s*[:=]?\s*["']?)(\/?(?:[\w.@-]+\/)+[\w.@-]+\.(?:php\d*|phtml|inc|asp|aspx|jsp|jspx|py|rb|js|ts|java|go))(?::\d+)?/gi;
        this.codeExtensions = /\.(?:php\d*|phtml|inc|asp|aspx|jsp|jspx|py|rb|js|ts|java|go|env|ini|conf|ya?ml|log|sql|bak)$/i;
        this.diagnosticPattern = /(?:fatal\s+error|parse\s+error|uncaught\s+\w+|stack\s+trace|traceback\s*\(most recent call last\)|exception\s+in\s+|whoops|ignition|warning\s*:\s*(?:include|require|failed|cannot)|notice\s*:\s*(?:undefined|trying))/i;
    }

    safeSnippet(value) {
        return String(value || "")
            .replace(/(password|passwd|token|secret|api[_-]?key|app_key|db_password|aws_secret_access_key)\s*[:=]\s*["']?[^\s"'&,;<>]+/gi, "$1=[REDACTED]")
            .replace(/Bearer\s+[A-Za-z0-9._~+\/= -]+/gi, "Bearer [REDACTED]")
            .replace(/https?:\/\/[^\s/@:]+:[^\s/@]+@/gi, "https://[REDACTED]@")
            .replace(/\s+/g, " ")
            .slice(0, 240);
    }

    analyze(response, options = {}) {
        const status = Number(response?.status ?? response?.httpStatus);
        if (status !== 403 && status !== 404) return [];
        const body = typeof response?.body === "string" ? response.body.slice(0, this.maxBodyLength) : "";
        if (!body || !this.diagnosticPattern.test(body)) return [];

        // Ignore HTML attributes and ordinary page chrome: only visible diagnostic text is evidence.
        const text = body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
            .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
            .replace(/<[^>]+>/g, " ")
            .replace(/&(?:nbsp|quot|#39|amp);/gi, " ")
            .replace(/\s+/g, " ");

        const candidates = new Map();
        const add = (raw, type, confidence, context) => {
            const path = String(raw || "").trim().replace(/[),.;]+$/, "");
            if (!path || path.length > 500 || !this.codeExtensions.test(path)) return;
            if (/\.(?:webp|png|jpe?g|gif|svg|ico|woff2?|ttf|css|map)$/i.test(path)) return;
            const key = path.toLowerCase();
            if (!candidates.has(key)) candidates.set(key, {
                path, type, confidence, evidence: this.safeSnippet(context || raw)
            });
        };

        this.serverFilePattern.lastIndex = 0;
        for (const match of text.matchAll(this.serverFilePattern)) {
            add(match[0], "physical-filesystem-path", 0.99, match[0]);
            if (candidates.size >= this.maxCandidates) break;
        }

        this.sourceLocationPattern.lastIndex = 0;
        for (const match of text.matchAll(this.sourceLocationPattern)) {
            add(match[1], "source-file-path", 0.94, match[0]);
            if (candidates.size >= this.maxCandidates) break;
        }

        if (!candidates.size) return [];
        const entries = [...candidates.values()].slice(0, this.maxCandidates);
        const physical = entries.some(item => item.type === "physical-filesystem-path");
        const title = physical ? "Server filesystem path disclosed in error details" : "Server-side source location disclosed";
        return [{
            id: "response-content-disclosure-" + status + "-" + entries.map(item => item.path).join("|").slice(0, 100).replace(/[^a-z0-9]+/gi, "-"),
            platform: "Generic",
            type: "response-content-path-disclosure",
            classification: physical ? "internal-path-disclosed" : "source-location-disclosed",
            confidence: Math.max(...entries.map(item => item.confidence)),
            severity: physical ? "high" : "medium",
            title,
            description: "A server-side diagnostic signature exposed a code or filesystem location in the visible error details. Ordinary image, stylesheet, script-asset, and route references in 403/404 page markup are intentionally excluded.",
            httpStatus: status,
            method: response.method || "GET",
            url: options.url || response.url || null,
            candidates: entries,
            value: entries.map(item => item.path).join("\n").slice(0, 1800),
            source: options.source || "HTTP error diagnostic content analysis"
        }];
    }
}

namespace.ResponseContentAnalyzer = ResponseContentAnalyzer;
})();
