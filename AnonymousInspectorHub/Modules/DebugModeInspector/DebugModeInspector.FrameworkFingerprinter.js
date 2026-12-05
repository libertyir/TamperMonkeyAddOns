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
            const sample = html + "\n" + text + "\n" + generator;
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
                { id: "Go", version: null, marker: /Go-http-server|net\/http/i }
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

                if (versionMatch) {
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