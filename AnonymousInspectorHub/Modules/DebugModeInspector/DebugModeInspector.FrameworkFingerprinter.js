(function () {
    "use strict";
    const namespace = globalThis.AnonymousInspectorDebugMode;
    if (!namespace) throw new Error("DebugModeInspector namespace is not initialized.");

    class FrameworkFingerprinter {
        run(input = {}) {
            const detected = Array.isArray(input.detectedPlatforms) ? input.detectedPlatforms : [];
            const html = document.documentElement?.outerHTML?.slice(0, 250000) || "";
            const text = document.body?.innerText?.slice(0, 100000) || "";
            const generator = document.querySelector('meta[name="generator" i]')?.getAttribute("content") || "";
            const evidenceText = detected.flatMap(item => (item.evidence || []).map(evidence => evidence.value || "")).join("\n");
            const sample = html + "\n" + text + "\n" + generator + "\n" + evidenceText;
            const definitions = [
                { id: "ThinkPHP", version: /ThinkPHP(?:\s+(?:Framework\s*)?)?\s*[vV]?\s*(\d+(?:\.\d+){1,2})/i, marker: /think[\\/]exception[\\/]|vendor[\\/]topthink[\\/]framework|thinkphp[\\/]library[\\/]think|ThinkPHP/i },
                { id: "Laravel", version: /Laravel Framework\s+v?([\d.]+)/i, marker: /Illuminate\\|Laravel Framework/i },
                { id: "Django", version: /Django Version:\s*([\d.]+)/i, marker: /csrfmiddlewaretoken|django/i },
                { id: "PHP", version: /PHP\/([\d.]+)/i, marker: /PHP Version|PHP\/\d/i },
                { id: "WordPress", version: /WordPress\s+([\d.]+)/i, marker: /wp-content\/|wp-includes\//i },
                { id: "DotNet", version: /ASP\.NET Version:\s*([\d.]+)/i, marker: /__VIEWSTATE|__EVENTVALIDATION|ASP\.NET/i },
                { id: "Rails", version: /Rails\s+([\d.]+)/i, marker: /ActionController::|rails-ujs/i },
                { id: "Flask", version: null, marker: /Werkzeug|Flask/i },
                { id: "Node", version: null, marker: /Express|X-Powered-By:\s*Express/i },
                { id: "Java", version: null, marker: /Spring Framework|Apache Tomcat/i },
                { id: "Go", version: null, marker: /Go-http-server|net\/http/i },
                { id: "Nginx", version: /(?:nginx|openresty)\/([\d.]+)/i, marker: /Welcome to nginx!|<center>\s*(?:nginx|openresty)(?:\/[\d.]+)?\s*<\/center>|(?:nginx|openresty)(?:\/[\d.]+)?\s+(?:400|401|403|404|405|408|413|414|416|429|500|501|502|503|504|Bad Gateway|Gateway Time-?out)/i }
            ];

            const findings = [];
            const platforms = [];
            for (const definition of definitions) {
                const detectedItem = detected.find(item => item.id === definition.id);
                const marker = definition.marker.test(sample);
                if (!detectedItem && !marker) continue;

                const versionMatch = definition.version ? sample.match(definition.version) : null;
                const confidence = detectedItem?.confidence ??
                    (versionMatch ? 0.78 : 0.62);
                platforms.push({
                    id: definition.id,
                    confidence,
                    version: versionMatch?.[1] || null,
                    source: detectedItem ? "PlatformDetector + passive page evidence" : "Passive page evidence"
                });

                if (definition.id === "Nginx" && detectedItem) {
                    findings.push({
                        id: "server-software-nginx",
                        platform: "Nginx",
                        type: "server-software-fingerprint",
                        classification: "exposed",
                        confidence,
                        severity: "info",
                        title: "Nginx server / reverse-proxy fingerprint",
                        description: "Nginx-compatible response headers or a characteristic default error page were detected. This identifies the responding web-server layer, not necessarily the application origin.",
                        value: versionMatch ? versionMatch[0] : "nginx (version not disclosed)",
                        source: "Passive response-header and error-page fingerprint",
                        url: location.href
                    });
                } else if (versionMatch) {
                    findings.push({
                        id: "framework-version-" + definition.id.toLowerCase(),
                        platform: definition.id,
                        type: "framework-version-fingerprint",
                        classification: "exposed",
                        confidence: Math.max(0.7, confidence),
                        severity: "info",
                        title: definition.id + " version fingerprint",
                        description: "A framework/runtime version string is present in the current page or its public metadata.",
                        value: versionMatch[1],
                        source: "Passive current-page fingerprint",
                        url: location.href
                    });
                }
            }

            return {
                findings,
                metadata: {
                    platforms,
                    generator: generator.slice(0, 160),
                    passiveOnly: true
                }
            };
        }
    }

    namespace.FrameworkFingerprinter = FrameworkFingerprinter;
})();