(function () {
    "use strict";
    const namespace = globalThis.AnonymousInspectorDebugMode;
    if (!namespace) throw new Error("DebugModeInspector namespace is not initialized.");

    class ExtensionProber {
        constructor(options = {}) {
            this.baseline = options.baseline || new namespace.ResponseBaseline();
            this.errorAnalyzer = options.errorAnalyzer || new namespace.ErrorSignatureAnalyzer();
            this.contentAnalyzer = options.contentAnalyzer || (namespace.ResponseContentAnalyzer ? new namespace.ResponseContentAnalyzer() : null);
            this.extensions = [
                "aspx", "asp", "php", "php3", "php4", "php5", "phtml",
                "jsp", "jspx", "ashx", "asmx", "cgi", "pl", "py", "rb", "cfm"
            ];
        }

        nonce() {
            return Math.random().toString(36).slice(2, 10) +
                Date.now().toString(36);
        }

        async run(context = {}) {
            const manager = context.requestManager;
            const origin = context.origin || location.origin;
            if (!manager || typeof manager.get !== "function") {
                return {
                    findings: [],
                    metadata: { completed: false, error: "RequestManager is unavailable.", probes: 0 }
                };
            }

            const token = this.nonce();
            const stem = "/.aih-probe-" + token;
            const findings = [];
            const errors = [];
            const observations = [];
            let baselineResponse = null;
            let probes = 0;

            try {
                baselineResponse = await manager.get(new URL(stem, origin).href, { fresh: true });
                probes++;
            } catch (error) {
                errors.push({ target: "baseline", message: error.message });
            }

            if (!baselineResponse) {
                return {
                    findings,
                    metadata: { completed: false, probes, errors, error: "Unable to establish a random-path response baseline." }
                };
            }

            findings.push(...this.errorAnalyzer.analyze(baselineResponse, {
                source: "Random nonexistent-path baseline",
                url: baselineResponse.url
            }));

            const groups = new Map();
            for (const extension of this.extensions) {
                const url = new URL(stem + "." + extension, origin).href;
                try {
                    const response = await manager.get(url, { fresh: true });
                    probes++;
                    const comparison = this.baseline.compare(baselineResponse, response, token);
                    const errorFindings = this.errorAnalyzer.analyze(response, {
                        source: "Random extension probe ." + extension,
                        url
                    });
                    findings.push(...errorFindings);
                    if (this.contentAnalyzer) findings.push(...this.contentAnalyzer.analyze(response, { url, source: "Random extension probe ." + extension }));

                    observations.push({
                        extension,
                        status: response.status,
                        contentType: response.contentType || response.headers?.["content-type"] || null,
                        responseSize: response.size || 0,
                        differsFromBaseline: comparison.different,
                        statusChanged: comparison.statusChanged,
                        contentTypeChanged: comparison.contentTypeChanged,
                        sizeDelta: comparison.sizeDelta
                    });

                    if (comparison.different) {
                        const signature = [
                            comparison.candidate.status,
                            comparison.candidate.contentType,
                            comparison.candidate.bodyHash
                        ].join("|");
                        if (!groups.has(signature)) {
                            groups.set(signature, {
                                extensions: [],
                                comparison,
                                response
                            });
                        }
                        groups.get(signature).extensions.push(extension);
                    }
                } catch (error) {
                    probes++;
                    errors.push({ target: "." + extension, message: error.message });
                }
            }

            let index = 0;
            for (const group of groups.values()) {
                const comparison = group.comparison;
                const strongDifference = comparison.statusChanged ||
                    comparison.contentTypeChanged ||
                    comparison.sizeDelta >= 0.25;
                findings.push({
                    id: "extension-response-difference-" + (++index),
                    platform: "Generic",
                    type: "extension-response-behavior",
                    classification: "suspected",
                    confidence: strongDifference ? 0.76 : 0.60,
                    severity: "info",
                    title: "Extension-specific server response behavior",
                    description: "Random nonexistent filenames with these extensions produced a materially different response from the random extensionless baseline. This indicates server routing or handler differences; it does not prove that a file exists or that the extension is executable.",
                    value: group.extensions.map(item => "." + item).join(", "),
                    source: "Randomized same-origin GET probes",
                    url: group.response?.url || null,
                    baselineStatus: comparison.baseline.status,
                    responseStatus: comparison.candidate.status,
                    contentType: comparison.candidate.contentType
                });
            }

            return {
                findings,
                metadata: {
                    completed: errors.length === 0,
                    probes,
                    baseline: {
                        status: baselineResponse.status,
                        contentType: baselineResponse.contentType || null,
                        responseSize: baselineResponse.size || 0
                    },
                    extensionCount: this.extensions.length,
                    observations,
                    errors
                }
            };
        }
    }

    namespace.ExtensionProber = ExtensionProber;
})();