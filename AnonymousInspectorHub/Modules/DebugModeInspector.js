(function (Framework) {
    "use strict";

    // ==================================================
    // MODULE
    // ==================================================

    class DebugModeInspector extends Framework.BaseModule {

        static id = "DebugModeInspector";

        static title = "Debug Mode Inspector";

        static description =
            "Detect exposed debugging interfaces, development error pages and known platform vulnerabilities.";

        static icon = "🔍";

        static scanPolicy = {
            scope: "origin-root",
            defaultTTL: "7d"
        };

        // ==================================================
        // CONFIGURATION
        // ==================================================

        static assetBaseUrl =
            "https://libertyir.github.io/TamperMonkeyAddOns/AnonymousInspectorHub/Modules/DebugModeInspector/";

        static confidenceThreshold = 0.65;

        static maxRequests = 60;

        static requestTimeout = 7000;

        static maxResponseSize = 128 * 1024;

        static platformModules = [
            "DotNet",
            "Laravel",
            "Django",
            "PHP",
            "WordPress",
            "Flask",
            "Node",
            "Java",
            "Rails",
            "Go",
            "ThinkPHP"
        ];

        static sharedDependencies = [
            "DebugModeInspector.PlatformDetector.js",
            "DebugModeInspector.RequestManager.js",
            "DebugModeInspector.EvidenceAnalyzer.js",
            "DebugModeInspector.ReportBuilder.js",
            "DebugModeInspector.ResponseBaseline.js",
            "DebugModeInspector.ErrorSignatureAnalyzer.js",
            "DebugModeInspector.ResponseContentAnalyzer.js",
            "DebugModeInspector.ExtensionProber.js",
            "DebugModeInspector.FrameworkFingerprinter.js",
            "DebugModeInspector.FrameworkDiagnostics.js",
            "DebugModeInspector.EvidenceCorrelator.js",

            // Vulnerability dependencies
            "DebugModeInspector.CVE.NVD.js",
            "DebugModeInspector.CVE.OSV.js",
            "DebugModeInspector.CVE.GitHub.js",
            "DebugModeInspector.VulnerabilityLookup.js"
        ];

        // ==================================================
        // CONSTRUCTOR
        // ==================================================

        constructor(...args) {
            super(...args);

            this.available = false;
            this.error = null;

            this.namespace = null;

            this.requestManager = null;
            this.requestManagerInstance = null;

            this.platformDetector = null;
            this.evidenceAnalyzer = null;
            this.reportBuilder = null;

            this.vulnerabilityLookup = null;
            this.diagnosticsScanner = null;
            this.responseBaseline = null;
            this.errorSignatureAnalyzer = null;
            this.extensionProber = null;
            this.frameworkFingerprinter = null;
            this.frameworkDiagnostics = null;
            this.evidenceCorrelator = null;
            this.vulnerabilityReport = null;

            this.loadedPlatforms = new Map();

            this.dependencyErrors = [];

            this.detectedPlatforms = [];

            this.results = [];

            this.report = null;

            this.scannedAt = null;

            this.scanStartedAt = null;

            this.scanDuration = 0;

            this.initialized = false;
        }

        // ==================================================
        // METADATA
        // ==================================================

        getMetadata() {
            return {
                id: DebugModeInspector.id,
                title: DebugModeInspector.title,
                description: DebugModeInspector.description,
                icon: DebugModeInspector.icon
            };
        }

        // ==================================================
        // NAMESPACE
        // ==================================================

        getNamespace() {
            const namespaceName =
                "AnonymousInspectorDebugMode";

            if (
                !globalThis[namespaceName] ||
                typeof globalThis[namespaceName] !== "object"
            ) {
                globalThis[namespaceName] = {
                    platforms: new Map(),

                    registerPlatform(id, platform) {
                        if (
                            typeof id !== "string" ||
                            !id.trim()
                        ) {
                            throw new Error(
                                "Invalid platform ID."
                            );
                        }

                        if (
                            !platform ||
                            typeof platform !== "object"
                        ) {
                            throw new Error(
                                "Invalid platform definition."
                            );
                        }

                        this.platforms.set(id, platform);

                        return platform;
                    },

                    getPlatform(id) {
                        return this.platforms.get(id) || null;
                    },

                    hasPlatform(id) {
                        return this.platforms.has(id);
                    }
                };
            }

            const namespace = globalThis[namespaceName];

            if (!(namespace.platforms instanceof Map)) {
                namespace.platforms = new Map();
            }

            if (
                typeof namespace.registerPlatform !== "function"
            ) {
                namespace.registerPlatform = function (id, platform) {
                    namespace.platforms.set(id, platform);
                    return platform;
                };
            }

            this.namespace = namespace;

            return namespace;
        }

        // ==================================================
        // SCRIPT LOADER
        // ==================================================

        async loadScript(filename) {
            const url =
                DebugModeInspector.assetBaseUrl + filename;

            const source = await Framework.requestText(url);

            if (
                typeof source !== "string" ||
                !source.trim()
            ) {
                throw new Error(
                    "Unable to load dependency: " + filename
                );
            }

            try {
                const execute = new Function(
                    "Framework",
                    source +
                    "\n//# sourceURL=" + url
                );

                execute(Framework);

            } catch (error) {
                throw new Error(
                    "Execution failed for " +
                    filename +
                    ": " +
                    error.message
                );
            }
        }

        // ==================================================
        // DEPENDENCY LOADING
        // ==================================================

        async loadSharedDependencies() {
            const namespace = this.getNamespace();

            for (
                const filename of
                DebugModeInspector.sharedDependencies
            ) {
                await this.loadScript(filename);
            }

            this.requestManager =
                namespace.RequestManager || null;

            this.platformDetector =
                typeof namespace.PlatformDetector === "function"
                    ? new namespace.PlatformDetector()
                    : null;

            this.evidenceAnalyzer =
                typeof namespace.EvidenceAnalyzer === "function"
                    ? new namespace.EvidenceAnalyzer()
                    : namespace.EvidenceAnalyzer || null;

            this.reportBuilder =
                typeof namespace.ReportBuilder === "function"
                    ? new namespace.ReportBuilder()
                    : namespace.ReportBuilder || null;

            this.responseBaseline =
                new namespace.ResponseBaseline();

            this.errorSignatureAnalyzer =
                new namespace.ErrorSignatureAnalyzer();

            this.extensionProber =
                new namespace.ExtensionProber({
                    baseline: this.responseBaseline,
                    errorAnalyzer: this.errorSignatureAnalyzer
                });

            this.frameworkFingerprinter =
                new namespace.FrameworkFingerprinter();

            this.frameworkDiagnostics =
                new namespace.FrameworkDiagnostics();

            this.evidenceCorrelator =
                new namespace.EvidenceCorrelator();

            // ----------------------------------------------
            // Vulnerability lookup
            // ----------------------------------------------

            this.vulnerabilityLookup = null;
            this.diagnosticsScanner = null;
            try {
                await this.loadScript("DebugModeInspector.Diagnostics.js");
                if (typeof namespace.DiagnosticsScanner === "function") {
                    this.diagnosticsScanner = new namespace.DiagnosticsScanner();
                }
            } catch (error) {
                this.dependencyErrors.push({
                    platform: "Generic Diagnostics",
                    message: error.message
                });
            }

            if (
                typeof namespace.VulnerabilityLookup === "function"
            ) {
                this.vulnerabilityLookup =
                    new namespace.VulnerabilityLookup({
                        Framework,

                        maxProducts: 5,

                        maxResultsPerProduct: 20,

                        maxOSVLookups: 5,

                        maxGitHubLookups: 5
                    });
            }

            const required = [
                ["RequestManager", this.requestManager],
                ["PlatformDetector", this.platformDetector],
                ["EvidenceAnalyzer", this.evidenceAnalyzer],
                ["ReportBuilder", this.reportBuilder],
                ["VulnerabilityLookup", this.vulnerabilityLookup]
            ];

            const missing = required
                .filter(([, value]) => !value)
                .map(([name]) => name);

            if (missing.length) {
                throw new Error(
                    "Missing shared dependencies: " +
                    missing.join(", ")
                );
            }

            return true;
        }

        // ==================================================
        // PLATFORM LOADING
        // ==================================================

        async loadPlatformModules() {
            const namespace = this.getNamespace();

            for (
                const platformId of
                DebugModeInspector.platformModules
            ) {
                const filename =
                    "DebugModeInspector." +
                    platformId +
                    ".js";

                try {
                    await this.loadScript(filename);

                    const platform =
                        namespace.getPlatform(platformId);

                    if (!platform) {
                        throw new Error(
                            "Platform did not register itself."
                        );
                    }

                    if (typeof platform.run !== "function") {
                        throw new Error(
                            "Platform run() method is missing."
                        );
                    }

                    this.loadedPlatforms.set(
                        platformId,
                        platform
                    );

                } catch (error) {
                    this.dependencyErrors.push({
                        platform: platformId,
                        message: error.message
                    });

                    console.error(
                        "[DebugModeInspector] Platform loading failed:",
                        platformId,
                        error
                    );
                }
            }

            return this.loadedPlatforms;
        }

        // ==================================================
        // REQUEST MANAGER
        // ==================================================

        createRequestManager() {
            const RequestManager = this.requestManager;

            return new RequestManager({
                Framework,

                origin: location.origin,

                timeout:
                    DebugModeInspector.requestTimeout,

                maxRequests:
                    DebugModeInspector.maxRequests,

                maxResponseSize:
                    DebugModeInspector.maxResponseSize,

                allowedMethods: ["GET", "HEAD", "OPTIONS"]
            });
        }

        // ==================================================
        // PLATFORM DETECTION
        // ==================================================

        async detectPlatforms(context) {
            const detector = this.platformDetector;

            const detected = await detector.detect({
                origin: location.origin,
                hostname: location.hostname,
                pathname: location.pathname,

                requestManager:
                    this.requestManagerInstance,

                context
            });

            if (!Array.isArray(detected)) {
                return [];
            }

            return detected
                .filter(item => {
                    return (
                        item &&
                        typeof item.id === "string" &&
                        Number.isFinite(item.confidence)
                    );
                })
                .sort((a, b) => {
                    return b.confidence - a.confidence;
                });
        }

        // ==================================================
        // PLATFORM SELECTION
        // ==================================================

        selectPlatforms(detected) {
            const threshold =
                DebugModeInspector.confidenceThreshold;

            const candidates = detected.filter(item => {
                return item.confidence >= threshold;
            });

            const selected = candidates
                .filter(item => {
                    return this.loadedPlatforms.has(item.id);
                })
                .map(item => item.id);

            if (selected.length > 0) {
                return {
                    mode: "detected",
                    platforms: [...new Set(selected)],
                    candidates
                };
            }

            return {
                mode: "no-platform-match",
                platforms: [],
                candidates
            };
        }

        // ==================================================
        // PLATFORM EXECUTION
        // ==================================================

        async executePlatform(platformId, context) {
            const platform =
                this.loadedPlatforms.get(platformId);

            if (!platform) {
                return {
                    platform: platformId,
                    status: "Error",
                    error: "Platform module is unavailable.",
                    findings: []
                };
            }

            try {
                const output = await platform.run({
                    ...context,

                    platformId,

                    requestManager:
                        this.requestManagerInstance,

                    evidenceAnalyzer:
                        this.evidenceAnalyzer
                });

                const findings = Array.isArray(output?.findings)
                    ? output.findings
                    : [];
                const confidenceValues = findings
                    .map(item => Number(item?.confidence))
                    .filter(Number.isFinite);

                return {
                    platform: platformId,
                    status: "Completed",
                    detected: findings.length > 0,
                    confidence: confidenceValues.length
                        ? Math.max(...confidenceValues)
                        : 0,
                    findings,
                    metadata: output?.metadata || {},
                    error: null
                };

            } catch (error) {
                console.error(
                    "[DebugModeInspector] Platform execution failed:",
                    platformId,
                    error
                );

                return {
                    platform: platformId,
                    status: "Error",
                    detected: false,
                    confidence: 0,
                    findings: [],
                    metadata: {},
                    error: error.message
                };
            }
        }

        // ==================================================
        // VULNERABILITY INSPECTION
        // ==================================================

        async inspectVulnerabilities(context) {
            if (
                !this.vulnerabilityLookup ||
                typeof this.vulnerabilityLookup.run !== "function"
            ) {
                return {
                    status: "Unavailable",
                    targets: [],
                    vulnerabilities: [],
                    skipped: [],
                    errors: [
                        "VulnerabilityLookup is unavailable."
                    ],
                    metadata: {}
                };
            }

            try {
                return await this.vulnerabilityLookup.run({
                    results: this.results,

                    detectedPlatforms:
                        this.detectedPlatforms,

                    context
                });

            } catch (error) {
                console.error(
                    "[DebugModeInspector] Vulnerability inspection failed:",
                    error
                );

                return {
                    status: "Error",
                    targets: [],
                    vulnerabilities: [],
                    skipped: [],
                    errors: [
                        error.message || "Unknown vulnerability lookup error."
                    ],
                    metadata: {}
                };
            }
        }

        // ==================================================
        // EXECUTION PIPELINE
        // ==================================================

        async runInspection() {
            this.scanStartedAt = Date.now();

            this.scannedAt = new Date().toISOString();

            this.results = [];

            this.detectedPlatforms = [];

            this.dependencyErrors = [];

            this.vulnerabilityReport = null;

            this.report = null;

            this.loadedPlatforms.clear();

            // ----------------------------------------------
            // 1. Load shared dependencies
            // ----------------------------------------------

            await this.loadSharedDependencies();

            // ----------------------------------------------
            // 2. Create request manager
            // ----------------------------------------------

            this.requestManagerInstance =
                this.createRequestManager();

            // ----------------------------------------------
            // 3. Load platform modules
            // ----------------------------------------------

            await this.loadPlatformModules();

            if (this.loadedPlatforms.size === 0) {
                throw new Error(
                    "No platform modules could be loaded."
                );
            }

            // ----------------------------------------------
            // 4. Inspection context
            // ----------------------------------------------

            const context = {
                origin: location.origin,
                hostname: location.hostname,
                pathname: location.pathname,
                url: location.href
            };

            // ----------------------------------------------
            // 5. Detect platforms
            // ----------------------------------------------

            this.detectedPlatforms =
                await this.detectPlatforms(context);

            // ----------------------------------------------
            // 6. Select platforms
            // ----------------------------------------------

            const selection =
                this.selectPlatforms(
                    this.detectedPlatforms
                );

            // ----------------------------------------------
            // 7. Execute selected platforms
            // ----------------------------------------------

            // Passive fingerprints only prioritize execution. They do not
            // decide which platform inspectors are allowed to run.
            const platformExecutionOrder = [
                ...selection.platforms,
                ...[...this.loadedPlatforms.keys()].filter(
                    id => !selection.platforms.includes(id)
                )
            ];

            for (const platformId of platformExecutionOrder) {
                const result = await this.executePlatform(
                    platformId,
                    context
                );

                result.metadata = {
                    ...(result.metadata || {}),
                    inspectionMode: "full-platform-sweep",
                    passiveMatch: selection.platforms.includes(platformId)
                };

                this.results.push(result);

                if (result.detected === true &&
                    !this.detectedPlatforms.some(item => item.id === platformId)) {
                    this.detectedPlatforms.push({
                        id: platformId,
                        confidence: result.confidence,
                        evidence: (result.findings || []).map(item => ({
                            type: "active-platform-finding",
                            value: item.id || item.type || item.description || platformId
                        }))
                    });
                }
            }

            const detectionMode = selection.platforms.length
                ? "detected-priority-full-sweep"
                : "full-platform-sweep";

            // ----------------------------------------------
            // 8. Generic diagnostic endpoints
            // ----------------------------------------------

            if (this.diagnosticsScanner) {
                try {
                    const diagnosticResult = await this.diagnosticsScanner.run({
                        origin: context.origin,
                        url: context.url,
                        requestManager: this.requestManagerInstance
                    });
                    this.results.push({
                        platform: "Generic Diagnostics",
                        status: diagnosticResult?.metadata?.completed === false ? "Partial" : "Completed",
                        findings: Array.isArray(diagnosticResult?.findings) ? diagnosticResult.findings : [],
                        metadata: diagnosticResult?.metadata || {},
                        error: null
                    });
                } catch (error) {
                    this.dependencyErrors.push({
                        platform: "Generic Diagnostics",
                        message: error.message
                    });
                }
            }

            // ----------------------------------------------
            // 9. Passive framework fingerprinting
            // ----------------------------------------------

            const fingerprintResult =
                this.frameworkFingerprinter.run({
                    detectedPlatforms: this.detectedPlatforms,
                    context
                });

            if (fingerprintResult.findings.length) {
                this.results.push({
                    platform: "Framework Fingerprinting",
                    status: "Completed",
                    findings: fingerprintResult.findings,
                    metadata: fingerprintResult.metadata,
                    error: null
                });
            }

            // ----------------------------------------------
            // 10. Randomized extension behavior probes
            // ----------------------------------------------

            try {
                const extensionResult = await this.extensionProber.run({
                    origin: context.origin,
                    requestManager: this.requestManagerInstance
                });

                this.results.push({
                    platform: "Extension Prober",
                    status: extensionResult.metadata?.completed === false
                        ? "Partial"
                        : "Completed",
                    findings: extensionResult.findings || [],
                    metadata: extensionResult.metadata || {},
                    error: extensionResult.metadata?.error || null
                });
            } catch (error) {
                this.dependencyErrors.push({
                    platform: "Extension Prober",
                    message: error.message
                });
            }

            // ----------------------------------------------
            // 11. Framework diagnostic route metadata
            // ----------------------------------------------

            try {
                const frameworkResult = await this.frameworkDiagnostics.run({
                    origin: context.origin,
                    requestManager: this.requestManagerInstance,
                    detectedPlatforms: this.detectedPlatforms
                });

                this.results.push({
                    platform: "Framework Diagnostics",
                    status: frameworkResult.metadata?.completed === false
                        ? "Partial"
                        : "Completed",
                    findings: frameworkResult.findings || [],
                    metadata: frameworkResult.metadata || {},
                    error: frameworkResult.metadata?.error || null
                });
            } catch (error) {
                this.dependencyErrors.push({
                    platform: "Framework Diagnostics",
                    message: error.message
                });
            }

            // ----------------------------------------------
            // 12. Centralized 403/404 response-content analysis
            // ----------------------------------------------
            const responseContentFindings = this.requestManagerInstance?.getContentFindings?.() || [];
            if (responseContentFindings.length) {
                this.results.push({
                    platform: "HTTP Error Response Content", status: "Completed",
                    findings: responseContentFindings,
                    metadata: { analyzedResponses: responseContentFindings.length, maxStoredFindings: 100, statuses: [403, 404] },
                    error: null
                });
            }

            // ----------------------------------------------
            // 13. Cross-source evidence correlation
            // ----------------------------------------------

            const correlationResult =
                this.evidenceCorrelator.correlate(this.results);

            if (correlationResult.findings.length) {
                this.results.push({
                    platform: "Evidence Correlation",
                    status: "Completed",
                    findings: correlationResult.findings,
                    metadata: correlationResult.metadata,
                    error: null
                });
            }

            // ----------------------------------------------
            // 14. Vulnerability lookup
            // ----------------------------------------------

            this.vulnerabilityReport =
                await this.inspectVulnerabilities(context);

            // ----------------------------------------------
            // 15. Analyze evidence
            // ----------------------------------------------

            const analysis =
                await this.evidenceAnalyzer.analyze({
                    results: this.results,

                    detectedPlatforms:
                        this.detectedPlatforms,

                    context
                });

            // ----------------------------------------------
            // 16. Build final report
            // ----------------------------------------------

            this.report =
                await this.reportBuilder.build({
                    ...analysis,

                    context,

                    scannedAt: this.scannedAt,

                    duration:
                        Date.now() - this.scanStartedAt,

                    detectionMode,

                    detectedPlatforms:
                        this.detectedPlatforms,

                    selectedPlatforms:
                        platformExecutionOrder,

                    results: this.results,

                    dependencyErrors:
                        this.dependencyErrors,

                    vulnerabilityReport:
                        this.vulnerabilityReport
                });

            // Keep vulnerability report accessible
            // independently of ReportBuilder structure.

            if (this.report &&
                typeof this.report === "object") {

                this.report.vulnerabilityReport =
                    this.vulnerabilityReport;
                this.report.detectionMode = detectionMode;
                this.report.selectedPlatforms = platformExecutionOrder.slice();
                this.report.requestStatistics =
                    this.requestManagerInstance?.getStatistics?.() || null;
                this.report.dependencyErrors = this.dependencyErrors.slice();
            }

            this.scanDuration =
                Date.now() - this.scanStartedAt;

            this.initialized = true;
            this.available = true;
            this.error = null;

            return this.report;
        }

        // ==================================================
        // INITIALIZATION
        // ==================================================

        async init() {
            try {
                await this.runInspection();

                this.available = true;

                return true;

            } catch (error) {
                this.available = false;
                this.error = error.message;

                console.error(
                    "[DebugModeInspector] Initialization failed:",
                    error
                );

                throw error;
            }
        }

        // ==================================================
        // RESULT
        // ==================================================

        getResult() {
            return {
                moduleId: DebugModeInspector.id,

                scannedAt: this.scannedAt,

                scanDuration: this.scanDuration,

                available: this.available,

                error: this.error,

                detectedPlatforms:
                    this.detectedPlatforms,

                results: this.results,

                report: this.report,

                vulnerabilityReport:
                    this.vulnerabilityReport,

                dependencyErrors:
                    this.dependencyErrors
            };
        }

        // ==================================================
        // RESTORE RESULT
        // ==================================================

        restoreResult(data) {
            if (!data || typeof data !== "object") {
                return false;
            }

            this.scannedAt =
                data.scannedAt || null;

            this.scanDuration =
                Number(data.scanDuration) || 0;

            this.available =
                data.available === true;

            this.error =
                data.error || null;

            this.detectedPlatforms =
                Array.isArray(data.detectedPlatforms)
                    ? data.detectedPlatforms
                    : [];

            this.results =
                Array.isArray(data.results)
                    ? data.results
                    : [];

            this.report =
                data.report || null;

            this.vulnerabilityReport =
                data.vulnerabilityReport ||
                this.report?.vulnerabilityReport ||
                null;

            this.dependencyErrors =
                Array.isArray(data.dependencyErrors)
                    ? data.dependencyErrors
                    : [];

            this.initialized = true;

            return true;
        }

        // ==================================================
        // DOM HELPERS
        // ==================================================

        createElement(tag, className, text) {
            const element = document.createElement(tag);

            if (className) {
                element.className = className;
            }

            if (text !== undefined && text !== null) {
                element.textContent = String(text);
            }

            return element;
        }

        createButton(label, callback) {
            const button = this.createElement(
                "button",
                "aih-debug-button",
                label
            );

            button.type = "button";

            button.addEventListener("click", callback);

            return button;
        }

        // ==================================================
        // RENDER
        // ==================================================

        render() {
            const root = this.createElement("div", "aih-debug-inspector");
            const style = this.createElement("style");
            style.textContent = `
                .aih-debug-inspector { color:inherit; font-size:13px; }
                .aih-debug-dashboard { display:grid; grid-template-columns:repeat(auto-fit,minmax(145px,1fr)); gap:8px; margin:0 0 14px; }
                .aih-debug-stat { border:1px solid rgba(128,128,128,.3); border-radius:8px; padding:11px 13px; min-width:0; background:rgba(128,128,128,.035); }
                .aih-debug-stat strong { display:block; font-size:21px; line-height:1.3; margin-bottom:3px; overflow-wrap:anywhere; }
                .aih-debug-stat span,.aih-debug-muted { opacity:.72; }
                .aih-debug-card { border:1px solid rgba(128,128,128,.28); border-radius:8px; padding:12px; margin:10px 0; min-width:0; }
                .aih-debug-section-title { display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; font-weight:700; margin-bottom:10px; }
                .aih-debug-status { display:inline-flex; align-items:center; border:1px solid rgba(128,128,128,.4); border-radius:20px; padding:3px 9px; font-size:11px; white-space:nowrap; }
                .aih-debug-platforms { display:grid; grid-template-columns:repeat(auto-fit,minmax(210px,1fr)); gap:8px; }
                .aih-debug-platform { border:1px solid rgba(128,128,128,.22); border-radius:7px; padding:9px; min-width:0; }
                .aih-debug-platform-head { display:flex; justify-content:space-between; gap:8px; align-items:center; margin-bottom:5px; }
                .aih-debug-meter { height:5px; border-radius:5px; background:rgba(128,128,128,.2); overflow:hidden; margin-top:7px; }
                .aih-debug-meter > i { display:block; height:100%; background:currentColor; opacity:.65; }
                .aih-debug-test { border-top:1px solid rgba(128,128,128,.18); padding:10px 0 2px; }
                .aih-debug-test:first-of-type { border-top:0; }
                .aih-debug-test-head { display:flex; justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap; }
                .aih-debug-test-meta { display:flex; gap:6px 12px; flex-wrap:wrap; margin:5px 0; font-size:11px; opacity:.75; }
                .aih-debug-observation { display:grid; grid-template-columns:minmax(0,1fr) auto auto; gap:8px; padding:5px 7px; margin-top:4px; border-radius:5px; background:rgba(128,128,128,.07); overflow-wrap:anywhere; }
                .aih-debug-finding { border-top:1px solid rgba(128,128,128,.18); padding:10px 0 2px; margin-top:7px; overflow-wrap:anywhere; }
                .aih-debug-finding-title { display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin-bottom:5px; }
                .aih-debug-tag { border:1px solid rgba(128,128,128,.35); border-radius:4px; padding:2px 6px; font-size:10px; opacity:.85; }
                .aih-debug-path { display:block; padding:6px 8px; border-radius:5px; background:rgba(128,128,128,.08); overflow-wrap:anywhere; font-family:monospace; margin:5px 0; }
                .aih-debug-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:6px 12px; }
                .aih-debug-error { color:#d66; overflow-wrap:anywhere; }
                .aih-debug-button { cursor:pointer; padding:7px 12px; border:1px solid rgba(128,128,128,.4); border-radius:5px; background:transparent; color:inherit; margin:4px 4px 4px 0; }
                .aih-debug-button:hover { background:rgba(128,128,128,.15); }
                .aih-debug-details { margin-top:7px; }
                .aih-debug-details summary { cursor:pointer; opacity:.8; }
                .aih-debug-cve { border-top:1px solid rgba(128,128,128,.2); padding-top:10px; margin-top:10px; overflow-wrap:anywhere; }
                .aih-debug-cve-title { font-weight:600; margin-bottom:6px; }
                .aih-debug-cve a { color:inherit; text-decoration:underline; }
                .aih-debug-severity { display:inline-block; border:1px solid rgba(128,128,128,.4); border-radius:4px; padding:2px 6px; margin-left:5px; font-size:11px; }
            `;
            root.appendChild(style);

            const findings = this.results.flatMap(item => Array.isArray(item.findings) ? item.findings : []);
            const confirmed = findings.filter(item => ["confirmed", "exposed"].includes(String(item.classification || "").toLowerCase()));
            const suspected = findings.filter(item => String(item.classification || "").toLowerCase() === "suspected");
            const requestStats = this.report?.requestStatistics || {};
            const testCount = this.results.length;
            const platformCount = this.detectedPlatforms.length;
            const debugStatus = this.report?.status || (platformCount ? "Suspected" : "Not Detected");
            const statusCard = this.createElement("div", "aih-debug-card");
            const statusHead = this.createElement("div", "aih-debug-section-title");
            statusHead.appendChild(this.createElement("span", "", "نتیجه تشخیص Debug Mode"));
            statusHead.appendChild(this.createElement("span", "aih-debug-status", debugStatus));
            statusCard.appendChild(statusHead);
            statusCard.appendChild(this.createElement("div", "", this.report?.summary || "گزارش نهایی در دسترس نیست."));
            const confidence = Math.round((Number(this.report?.confidence) || 0) * 100);
            statusCard.appendChild(this.createElement("div", "aih-debug-test-meta",
                "اطمینان کلی: " + confidence + "%  |  زمان اسکن: " + this.scanDuration + " ms  |  تاریخ: " + (this.scannedAt || "نامشخص")));
            root.appendChild(statusCard);

            const dashboard = this.createElement("div", "aih-debug-dashboard");
            const stats = [
                ["فریم‌ورک شناسایی‌شده", platformCount],
                ["آزمایش‌های اجراشده", testCount],
                ["یافته‌های قطعی / افشاشده", confirmed.length],
                ["نشانه‌های احتمالی", suspected.length],
                ["درخواست‌های HTTP", requestStats.requestCount ?? "—"],
                ["خطاهای درخواست", requestStats.failedRequests ?? "—"]
            ];
            for (const [label, value] of stats) {
                const box = this.createElement("div", "aih-debug-stat");
                box.appendChild(this.createElement("strong", "", value));
                box.appendChild(this.createElement("span", "", label));
                dashboard.appendChild(box);
            }
            root.appendChild(dashboard);

            const platformSection = this.createElement("div", "aih-debug-card");
            platformSection.appendChild(this.createElement("div", "aih-debug-section-title", "تشخیص فناوری و فریم‌ورک"));
            if (!this.detectedPlatforms.length) {
                platformSection.appendChild(this.createElement("div", "aih-debug-muted", "هیچ فریم‌ورکی با اطمینان کافی شناسایی نشد. بررسی فعال پلتفرم‌ها همچنان در ادامه انجام شده است."));
            } else {
                const grid = this.createElement("div", "aih-debug-platforms");
                for (const platform of this.detectedPlatforms) {
                    const item = this.createElement("div", "aih-debug-platform");
                    const head = this.createElement("div", "aih-debug-platform-head");
                    head.appendChild(this.createElement("strong", "", platform.id));
                    head.appendChild(this.createElement("span", "aih-debug-status", Math.round((Number(platform.confidence) || 0) * 100) + "%"));
                    item.appendChild(head);
                    item.appendChild(this.createElement("div", "aih-debug-muted", (platform.evidence || []).length + " شاهد تشخیصی"));
                    const meter = this.createElement("div", "aih-debug-meter");
                    const fill = this.createElement("i");
                    fill.style.width = Math.max(0, Math.min(100, (Number(platform.confidence) || 0) * 100)) + "%";
                    meter.appendChild(fill);
                    item.appendChild(meter);
                    grid.appendChild(item);
                }
                platformSection.appendChild(grid);
            }
            root.appendChild(platformSection);

            const testsSection = this.createElement("div", "aih-debug-card");
            testsSection.appendChild(this.createElement("div", "aih-debug-section-title", "آزمایش‌های انجام‌شده و خروجی آن‌ها"));
            testsSection.appendChild(this.createElement("div", "aih-debug-muted", "هر ردیف یک گروه آزمایش است؛ حتی اگر نتیجه‌ای پیدا نشده باشد، وضعیت اجرا و تعداد بررسی‌ها نمایش داده می‌شود."));
            for (const result of this.results) testsSection.appendChild(this.renderPlatformResult(result));
            root.appendChild(testsSection);

            const findingsSection = this.createElement("div", "aih-debug-card");
            findingsSection.appendChild(this.createElement("div", "aih-debug-section-title", "یافته‌ها و مسیرهای مرتبط"));
            findingsSection.appendChild(this.createElement("div", "aih-debug-test-meta",
                findings.length + " یافته | " + confirmed.length + " قطعی/افشاشده | " + suspected.length + " احتمالی"));
            if (!findings.length) {
                findingsSection.appendChild(this.createElement("div", "aih-debug-muted", "یافته‌ای ثبت نشده است. این نتیجه به معنی نبود قطعی آسیب‌پذیری نیست؛ فقط در محدوده تست‌های اجراشده شواهدی به دست نیامده است."));
            } else {
                findings.forEach((finding, index) => {
                    const item = this.createElement("div", "aih-debug-finding");
                    const title = this.createElement("div", "aih-debug-finding-title");
                    title.appendChild(this.createElement("strong", "", (index + 1) + ". " + (finding.title || finding.type || finding.id || "یافته")));
                    if (finding.classification) title.appendChild(this.createElement("span", "aih-debug-tag", finding.classification));
                    if (finding.severity) title.appendChild(this.createElement("span", "aih-debug-tag", finding.severity));
                    if (finding.confidence !== undefined) title.appendChild(this.createElement("span", "aih-debug-tag", Math.round((Number(finding.confidence) || 0) * 100) + "% اطمینان"));
                    item.appendChild(title);
                    if (finding.description) item.appendChild(this.createElement("div", "", finding.description));
                    const path = finding.url || finding.location || finding.path || finding.value;
                    if (path) item.appendChild(this.createElement("code", "aih-debug-path", path));
                    item.appendChild(this.createElement("div", "aih-debug-test-meta",
                        [finding.platform, finding.type, finding.source, finding.httpStatus ? "HTTP " + finding.httpStatus : null].filter(Boolean).join("  |  ")));
                    findingsSection.appendChild(item);
                });
            }
            root.appendChild(findingsSection);

            if (this.vulnerabilityReport) root.appendChild(this.renderVulnerabilityReport(this.vulnerabilityReport));

            if (this.dependencyErrors.length) {
                const errors = this.createElement("div", "aih-debug-card");
                errors.appendChild(this.createElement("div", "aih-debug-section-title", "خطاهای وابستگی و بخش‌های اجرا‌نشده"));
                for (const item of this.dependencyErrors) errors.appendChild(this.createElement("div", "aih-debug-error", item.platform + ": " + item.message));
                root.appendChild(errors);
            }
            if (this.error) root.appendChild(this.createElement("div", "aih-debug-error", this.error));

            root.appendChild(this.createButton("کپی گزارش کامل", () => {
                Framework.copy(JSON.stringify(this.getResult(), null, 2));
            }));
            return root;
        }

        // ==================================================
        // PLATFORM RESULT / TEST GROUP RENDERING
        // ==================================================

        renderPlatformResult(result) {
            const card = this.createElement("div", "aih-debug-test");
            const findings = Array.isArray(result.findings) ? result.findings : [];
            const metadata = result.metadata && typeof result.metadata === "object" ? result.metadata : {};
            const observations = Array.isArray(metadata.observations) ? metadata.observations :
                Array.isArray(metadata.routes) ? metadata.routes :
                Array.isArray(metadata.tests) ? metadata.tests :
                Array.isArray(metadata.targets) ? metadata.targets : [];
            const probes = Number(metadata.probes ?? metadata.probeCount ?? metadata.tested ?? observations.length);
            const head = this.createElement("div", "aih-debug-test-head");
            head.appendChild(this.createElement("strong", "", result.platform || "آزمایش"));
            head.appendChild(this.createElement("span", "aih-debug-status",
                result.error ? "خطا" : (result.status || "نامشخص")));
            card.appendChild(head);
            card.appendChild(this.createElement("div", "aih-debug-test-meta",
                "آزمایش/درخواست: " + (Number.isFinite(probes) ? probes : "—") +
                "  |  یافته: " + findings.length +
                "  |  نتیجه: " + (findings.length ? "دارای خروجی" : "بدون یافته")));
            if (metadata.inspectionMode) card.appendChild(this.createElement("div", "aih-debug-muted", "روش اجرا: " + metadata.inspectionMode +
                (metadata.passiveMatch ? "؛ تطبیق اولیه با اثرانگشت" : "؛ بررسی فعال")));
            if (metadata.error || result.error) card.appendChild(this.createElement("div", "aih-debug-error", metadata.error || result.error));
            if (observations.length) {
                const details = this.createElement("details", "aih-debug-details");
                details.appendChild(this.createElement("summary", "", "مشاهده مسیرها و خروجی خام تست‌ها (" + observations.length + ")"));
                for (const observation of observations.slice(0, 100)) {
                    const row = this.createElement("div", "aih-debug-observation");
                    row.appendChild(this.createElement("span", "", observation.url || observation.path || observation.label || observation.route || observation.name || "مسیر نامشخص"));
                    row.appendChild(this.createElement("strong", "", observation.status ?? observation.httpStatus ?? observation.result ?? "—"));
                    row.appendChild(this.createElement("span", "aih-debug-muted", observation.contentType || observation.method || ""));
                    details.appendChild(row);
                }
                card.appendChild(details);
            }
            if (metadata.baselineComparison) {
                const comparison = metadata.baselineComparison;
                card.appendChild(this.createElement("div", "aih-debug-muted",
                    "مقایسه با پاسخ پایه: " + (comparison.different ? "متفاوت" : "بدون تفاوت معنادار") +
                    (comparison.sizeDelta !== undefined ? "؛ اختلاف اندازه: " + comparison.sizeDelta + " بایت" : "")));
            }
            if (metadata.errors && metadata.errors.length) {
                for (const error of metadata.errors.slice(0, 20)) {
                    card.appendChild(this.createElement("div", "aih-debug-error",
                        (error.target || error.url || "خطا") + ": " + (error.message || error)));
                }
            }
            if (findings.length) {
                const details = this.createElement("details", "aih-debug-details");
                details.open = true;
                details.appendChild(this.createElement("summary", "", "یافته‌های این آزمایش (" + findings.length + ")"));
                for (const finding of findings) {
                    const item = this.createElement("div", "aih-debug-finding");
                    item.appendChild(this.createElement("strong", "", finding.title || finding.type || finding.id || "یافته"));
                    if (finding.description) item.appendChild(this.createElement("div", "", finding.description));
                    const path = finding.url || finding.location || finding.path;
                    if (path) item.appendChild(this.createElement("code", "aih-debug-path", path));
                    item.appendChild(this.createElement("div", "aih-debug-test-meta",
                        [finding.classification, finding.severity, finding.confidence !== undefined ? Math.round((Number(finding.confidence) || 0) * 100) + "% اطمینان" : null].filter(Boolean).join("  |  ")));
                    details.appendChild(item);
                }
                card.appendChild(details);
            }
            const known = new Set(["observations","routes","tests","targets","probes","probeCount","tested","errors","baselineComparison","inspectionMode","passiveMatch","completed","error"]);
            const extra = Object.entries(metadata).filter(([key,value]) => !known.has(key) && value !== null && value !== undefined && typeof value !== "object");
            if (extra.length) {
                const details = this.createElement("details", "aih-debug-details");
                details.appendChild(this.createElement("summary", "", "جزئیات تکمیلی"));
                const grid = this.createElement("div", "aih-debug-grid");
                for (const [key,value] of extra) grid.appendChild(this.createElement("div", "", key + ": " + value));
                details.appendChild(grid);
                card.appendChild(details);
            }
            if (!findings.length && !result.error) card.appendChild(this.createElement("div", "aih-debug-muted", "این آزمایش اجرا شد اما شاهدی مطابق معیارهای تشخیص پیدا نکرد."));
            return card;
        }

        // ==================================================
        // VULNERABILITY REPORT RENDERING
        // ==================================================

        renderVulnerabilityReport(report) {
            const card = this.createElement(
                "div",
                "aih-debug-card"
            );

            card.appendChild(
                this.createElement(
                    "div",
                    "aih-debug-header",
                    "Known Vulnerabilities (CVE)"
                )
            );

            card.appendChild(
                this.createElement(
                    "div",
                    "aih-debug-meta",
                    "Lookup Status: " +
                    (report.status || "Unknown")
                )
            );

            const vulnerabilities =
                Array.isArray(report.vulnerabilities)
                    ? report.vulnerabilities
                    : [];

            card.appendChild(
                this.createElement(
                    "div",
                    "",
                    "Found: " + vulnerabilities.length
                )
            );

            // ----------------------------------------------
            // Vulnerability entries
            // ----------------------------------------------

            for (const item of vulnerabilities) {
                const entry = this.createElement(
                    "div",
                    "aih-debug-cve"
                );

                const title = this.createElement(
                    "div",
                    "aih-debug-cve-title"
                );

                title.appendChild(
                    this.createElement(
                        "strong",
                        "",
                        item.id || "Unknown CVE"
                    )
                );

                title.appendChild(
                    this.createElement(
                        "span",
                        "aih-debug-severity",
                        item.severity || "UNKNOWN"
                    )
                );

                entry.appendChild(title);

                entry.appendChild(
                    this.createElement(
                        "div",
                        "",
                        item.title || "No title available."
                    )
                );

                entry.appendChild(
                    this.createElement(
                        "div",
                        "aih-debug-meta",
                        "Platform: " +
                        (item.platform || "Unknown")
                    )
                );

                entry.appendChild(
                    this.createElement(
                        "div",
                        "aih-debug-meta",
                        "Detected Version: " +
                        (item.detectedVersion || "Unknown")
                    )
                );

                entry.appendChild(
                    this.createElement(
                        "div",
                        "aih-debug-meta",
                        "Match Status: " +
                        (item.matchStatus || "Potential")
                    )
                );

                if (Array.isArray(item.platforms) &&
                    item.platforms.length > 1) {

                    entry.appendChild(
                        this.createElement(
                            "div",
                            "aih-debug-meta",
                            "Additional platform matches: " +
                            item.platforms.length
                        )
                    );
                }

                // ------------------------------------------
                // External references
                // ------------------------------------------

                if (
                    typeof item.url === "string" &&
                    /^https:\/\/nvd\.nist\.gov\//i.test(item.url)
                ) {
                    const link = this.createElement("a");

                    link.href = item.url;
                    link.target = "_blank";
                    link.rel = "noopener noreferrer";
                    link.textContent = "View NVD Record";

                    entry.appendChild(link);
                }

                // ------------------------------------------
                // OSV enrichment
                // ------------------------------------------

                if (item.osv) {
                    entry.appendChild(
                        this.createElement(
                            "div",
                            "aih-debug-meta",
                            "OSV: Additional advisory information available."
                        )
                    );
                }

                // ------------------------------------------
                // GitHub enrichment
                // ------------------------------------------

                if (item.github) {
                    entry.appendChild(
                        this.createElement(
                            "div",
                            "aih-debug-meta",
                            "GitHub Advisory: " +
                            (
                                item.github.ghsa_id ||
                                "Additional advisory information available."
                            )
                        )
                    );

                    const githubUrl = item.github.url;

                    if (
                        typeof githubUrl === "string" &&
                        /^https:\/\/github\.com\//i.test(githubUrl)
                    ) {
                        const link = this.createElement("a");

                        link.href = githubUrl;
                        link.target = "_blank";
                        link.rel = "noopener noreferrer";
                        link.textContent = "View GitHub Advisory";

                        entry.appendChild(link);
                    }
                }

                card.appendChild(entry);
            }

            // ----------------------------------------------
            // Lookup errors
            // ----------------------------------------------

            if (Array.isArray(report.errors) &&
                report.errors.length > 0) {

                const errors = this.createElement(
                    "div",
                    "aih-debug-finding"
                );

                errors.appendChild(
                    this.createElement(
                        "strong",
                        "",
                        "Lookup Errors"
                    )
                );

                for (const error of report.errors) {
                    const message =
                        typeof error === "string"
                            ? error
                            : [
                                error.source || "Source",
                                error.id || error.platform || "",
                                error.message || "Unknown error"
                            ].filter(Boolean).join(": ");

                    errors.appendChild(
                        this.createElement(
                            "div",
                            "aih-debug-error",
                            message
                        )
                    );
                }

                card.appendChild(errors);
            }

            // ----------------------------------------------
            // Metadata
            // ----------------------------------------------

            if (report.metadata) {
                const metadata = report.metadata;

                const sourceSummary = [
                    "NVD: " +
                    (metadata.queriedProducts ?? 0),

                    "OSV: " +
                    (metadata.osvEnriched ?? 0),

                    "GitHub: " +
                    (metadata.githubEnriched ?? 0)
                ].join(" | ");

                card.appendChild(
                    this.createElement(
                        "div",
                        "aih-debug-meta",
                        sourceSummary
                    )
                );
            }

            return card;
        }

        // ==================================================
        // DESTROY
        // ==================================================

        destroy() {
            if (
                this.requestManagerInstance &&
                typeof this.requestManagerInstance.destroy === "function"
            ) {
                this.requestManagerInstance.destroy();
            }

            this.requestManagerInstance = null;

            this.initialized = false;
        }
    }

    // ==================================================
    // REGISTER MODULE
    // ==================================================

    Framework.register(
        DebugModeInspector.id,
        DebugModeInspector
    );

})(Framework);