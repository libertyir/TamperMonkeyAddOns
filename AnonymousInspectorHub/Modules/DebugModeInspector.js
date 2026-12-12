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
        static autoInitialize = true;
        static initializeOnStartup = true;
        static alwaysInitialize = true;
        static keepAliveAfterScan = true;

        static scanPolicy = {
            scope: "origin-root",
            defaultTTL: "always"
        };

        // ==================================================
        // CONFIGURATION
        // ==================================================

        static confidenceThreshold = 0.65;

        static maxRequests = 160;

        static requestTimeout = 7000;

        static maxResponseSize = 1024 * 1024;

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

        // Dependencies are Manifest asset IDs; filenames and paths stay in AssetManifest.
        static sharedDependencies = [
            "Modules_File_Modules_DebugModeInspector_DebugModeInspector_PlatformDetector",
            "Modules_File_Modules_DebugModeInspector_DebugModeInspector_RequestManager",
            "Modules_File_Modules_DebugModeInspector_DebugModeInspector_EvidenceAnalyzer",
            "Modules_File_Modules_DebugModeInspector_DebugModeInspector_ReportBuilder",
            "Modules_File_Modules_DebugModeInspector_DebugModeInspector_ResponseBaseline",
            "Modules_File_Modules_DebugModeInspector_DebugModeInspector_ErrorSignatureAnalyzer",
            "Modules_File_Modules_DebugModeInspector_DebugModeInspector_ResponseContentAnalyzer",
            "Modules_File_Modules_DebugModeInspector_DebugModeInspector_ExtensionProber",
            "Modules_File_Modules_DebugModeInspector_DebugModeInspector_FrameworkFingerprinter",
            "Modules_File_Modules_DebugModeInspector_DebugModeInspector_FrameworkDiagnostics",
            "Modules_File_Modules_DebugModeInspector_DebugModeInspector_EvidenceCorrelator",
            "Modules_File_Modules_DebugModeInspector_DebugModeInspector_CVE_NVD",
            "Modules_File_Modules_DebugModeInspector_DebugModeInspector_CVE_OSV",
            "Modules_File_Modules_DebugModeInspector_DebugModeInspector_CVE_GitHub",
            "Modules_File_Modules_DebugModeInspector_DebugModeInspector_VulnerabilityLookup"
        ];

        static platformAssetIds = {
            DotNet: "Modules_File_Modules_DebugModeInspector_DebugModeInspector_DotNet",
            Laravel: "Modules_File_Modules_DebugModeInspector_DebugModeInspector_Laravel",
            Django: "Modules_File_Modules_DebugModeInspector_DebugModeInspector_Django",
            PHP: "Modules_File_Modules_DebugModeInspector_DebugModeInspector_PHP",
            WordPress: "Modules_File_Modules_DebugModeInspector_DebugModeInspector_WordPress",
            Flask: "Modules_File_Modules_DebugModeInspector_DebugModeInspector_Flask",
            Node: "Modules_File_Modules_DebugModeInspector_DebugModeInspector_Node",
            Java: "Modules_File_Modules_DebugModeInspector_DebugModeInspector_Java",
            Rails: "Modules_File_Modules_DebugModeInspector_DebugModeInspector_Rails",
            Go: "Modules_File_Modules_DebugModeInspector_DebugModeInspector_Go",
            ThinkPHP: "Modules_File_Modules_DebugModeInspector_DebugModeInspector_ThinkPHP"
        };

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

            this.responseContentAnalyzer = null;
            this.monitoring = false;
            this.resourceUnsubscribe = null;
            this.siteIntelligenceUnsubscribes = [];
            this.routeCheckTimer = null;
            this.lastObservedUrl = typeof location !== "undefined" ? location.href : null;
            this.pageObserver = null;
            this.pageInspectTimer = null;
            this.persistQueue = Promise.resolve();
            this.passiveFindings = new Map();
            this.passiveStats = { responses: 0, pages: 0, findings: 0, lastObservedAt: null };
            this.onPageNavigation = () => this.scheduleCurrentPageInspection();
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

        async loadScript(assetId) {
            const source = Framework.getAssetTextById(assetId);

            if (
                typeof source !== "string" ||
                !source.trim()
            ) {
                throw new Error(
                    "Unable to load dependency asset: " + assetId
                );
            }

            try {
                const execute = new Function(
                    "Framework",
                    source +
                    "\n//# sourceURL=asset://" + assetId
                );

                execute(Framework);

            } catch (error) {
                throw new Error(
                    "Execution failed for asset " +
                    assetId +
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
            const loadFailures = [];

            // Passive page/response analysis must not be blocked by an optional
            // active-analysis dependency. Attempt every asset independently.
            for (const assetId of DebugModeInspector.sharedDependencies) {
                try {
                    await this.loadScript(assetId);
                } catch (error) {
                    loadFailures.push({ assetId, message: error?.message || String(error) });
                }
            }

            const construct = (name, ...args) => {
                try {
                    return typeof namespace[name] === "function"
                        ? new namespace[name](...args)
                        : null;
                } catch (error) {
                    loadFailures.push({ assetId: name, message: error?.message || String(error) });
                    return null;
                }
            };

            this.requestManager = namespace.RequestManager || null;
            this.platformDetector = construct("PlatformDetector");
            this.evidenceAnalyzer = construct("EvidenceAnalyzer") || namespace.EvidenceAnalyzer || null;
            this.reportBuilder = construct("ReportBuilder") || namespace.ReportBuilder || null;
            this.responseBaseline = construct("ResponseBaseline");
            this.errorSignatureAnalyzer = construct("ErrorSignatureAnalyzer");
            this.extensionProber = construct("ExtensionProber", {
                baseline: this.responseBaseline,
                errorAnalyzer: this.errorSignatureAnalyzer
            });
            this.frameworkFingerprinter = construct("FrameworkFingerprinter");
            this.frameworkDiagnostics = construct("FrameworkDiagnostics");
            this.evidenceCorrelator = construct("EvidenceCorrelator");
            this.responseContentAnalyzer = construct("ResponseContentAnalyzer", {
                maxBodyLength: 1024 * 1024,
                maxCandidates: 100
            });

            this.vulnerabilityLookup = construct("VulnerabilityLookup", {
                Framework,
                maxProducts: 5,
                maxResultsPerProduct: 20,
                maxOSVLookups: 5,
                maxGitHubLookups: 5
            });

            this.diagnosticsScanner = null;
            try {
                await this.loadScript("Modules_File_Modules_DebugModeInspector_DebugModeInspector_Diagnostics");
                if (typeof namespace.DiagnosticsScanner === "function") {
                    this.diagnosticsScanner = new namespace.DiagnosticsScanner();
                    this.diagnosticsScanner.maxProbes = 120;
                    this.diagnosticsScanner.maxPages = 80;
                    this.diagnosticsScanner.maxParameters = 10;
                }
            } catch (error) {
                loadFailures.push({ assetId: "Diagnostics", message: error?.message || String(error) });
            }

            this.dependencyErrors = [
                ...(this.dependencyErrors || []),
                ...loadFailures.map(item => ({
                    platform: "Optional Dependency",
                    message: item.assetId + ": " + item.message
                }))
            ];

            Framework.Diagnostics?.log("info", "DebugModeInspector", "passive-analyzers-ready", {
                platformDetector: Boolean(this.platformDetector),
                errorSignatureAnalyzer: Boolean(this.errorSignatureAnalyzer),
                responseContentAnalyzer: Boolean(this.responseContentAnalyzer),
                frameworkFingerprinter: Boolean(this.frameworkFingerprinter),
                dependencyFailures: loadFailures.length
            });

            // Do not fail initialization because active Deep Analyze components
            // (CVE lookup, report builder, request manager, etc.) are unavailable.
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
                const assetId =
                    DebugModeInspector.platformAssetIds[platformId];

                try {
                    if (!assetId) {
                        throw new Error("No Manifest asset is registered for platform: " + platformId);
                    }

                    await this.loadScript(assetId);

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

                allowedMethods: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE", "PROPFIND", "COPY", "MOVE", "LOCK", "UNLOCK", "SEARCH"]
            });
        }

        // ==================================================
        // PLATFORM DETECTION
        // ==================================================

        async detectPlatforms(context) {
            const detector = this.platformDetector;

            const detected = await detector.detect({
                origin: location.origin,
                url: location.href,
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
            Framework.Diagnostics?.setLevel("debug");
            Framework.Diagnostics?.log("info", "DebugModeInspector", "inspection-started", { origin: location.origin });
            this.scanStartedAt = Date.now();

            this.scannedAt = new Date().toISOString();

            // Preserve prior analysis stages; new results are appended and deduplicated in the report.

            this.detectedPlatforms = [...(this.detectedPlatforms || [])];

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

            this.requestManagerInstance?.destroy?.();
            this.requestManagerInstance =
                this.createRequestManager();

            // ----------------------------------------------
            // 3. Load platform modules. Generic diagnostics must not depend on
            // successful platform loading or platform fingerprint results.
            await this.loadPlatformModules();

            // ----------------------------------------------
            // 4. Inspection context
            // ----------------------------------------------

            const context = {
                origin: location.origin,
                hostname: location.hostname,
                pathname: location.pathname,
                url: location.href,
                pageContent: this.collectCurrentPageContent(),
                siteIntelligence: Framework.SiteIntelligence
            };

            // ----------------------------------------------
            // 5. Generic diagnostics (always first)
            // SiteIntelligence is consumed read-only by DiagnosticsScanner.
            // It must never discover, crawl, register, update, or remove URLs.
            // ----------------------------------------------

            if (this.diagnosticsScanner) {
                try {
                    const diagnosticResult = await this.diagnosticsScanner.run({
                        ...context,
                        requestManager: this.requestManagerInstance
                    });
                    this.results.push({
                        platform: "Generic Diagnostics",
                        status: diagnosticResult?.metadata?.completed === false ? "Partial" : "Completed",
                        findings: Array.isArray(diagnosticResult?.findings) ? diagnosticResult.findings : [],
                        metadata: diagnosticResult?.metadata || {},
                        error: diagnosticResult?.metadata?.error || null
                    });
                } catch (error) {
                    this.dependencyErrors.push({
                        platform: "Generic Diagnostics",
                        message: error.message
                    });
                }
            }

            // ----------------------------------------------
            // 6. Mandatory framework diagnostic routes
            // This phase runs regardless of platform detection.
            // ----------------------------------------------

            try {
                const frameworkResult = await this.frameworkDiagnostics.run({
                    origin: context.origin,
                    requestManager: this.requestManagerInstance
                });

                this.results.push({
                    platform: "Framework Diagnostics",
                    status: frameworkResult.metadata?.completed === false ? "Partial" : "Completed",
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
            // 7. Detect platforms after generic diagnostics
            // ----------------------------------------------

            this.detectedPlatforms = await this.detectPlatforms(context);

            const selection = this.selectPlatforms(this.detectedPlatforms);

            // ----------------------------------------------
            // 8. Execute platform inspectors
            // Generic diagnostics and mandatory routes have already run;
            // platform probes can no longer starve those phases.
            // ----------------------------------------------

            const platformExecutionOrder = [
                ...selection.platforms,
                ...[...this.loadedPlatforms.keys()].filter(
                    id => !selection.platforms.includes(id)
                )
            ];

            for (const platformId of platformExecutionOrder) {
                const result = await this.executePlatform(platformId, context);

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
            // 9. Passive framework fingerprinting
            // ----------------------------------------------

            const fingerprintResult = this.frameworkFingerprinter.run({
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
            // 10. Additional randomized extension behavior probes
            // ----------------------------------------------

            try {
                const extensionResult = await this.extensionProber.run({
                    origin: context.origin,
                    requestManager: this.requestManagerInstance
                });

                this.results.push({
                    platform: "Extension Prober",
                    status: extensionResult.metadata?.completed === false ? "Partial" : "Completed",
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
            // 12. Centralized 403/404 response-content analysis
            // ----------------------------------------------
            const responseContentFindings = this.requestManagerInstance?.getContentFindings?.() || [];
            if (responseContentFindings.length) {
                this.results.push({
                    platform: "HTTP Error Response Content", status: "Completed",
                    findings: responseContentFindings,
                    metadata: {
                        analyzedResponses: responseContentFindings.length,
                        maxStoredFindings: 300,
                        statuses: [...new Set(responseContentFindings.map(item => item.httpStatus).filter(Boolean))]
                    },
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

            await this.persistAnalysisFindings(this.results);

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
            Framework.Diagnostics?.log("info", "DebugModeInspector", "inspection-completed", { durationMs: this.scanDuration, platformCount: this.detectedPlatforms.length, resultCount: this.results.length });
            this.report.diagnosticLog = Framework.Diagnostics?.snapshot?.() || [];

            return this.report;
        }

        // ==================================================
        // INITIALIZATION
        // ==================================================

        async init() {
            try {
                await this.loadSharedDependencies();
                await this.startMonitoring();
                await this.restorePassiveFindings();
                this.refreshPassiveResult();

                this.initialized = true;
                this.available = true;
                this.error = null;
                Framework.Diagnostics?.log("info", "DebugModeInspector", "passive-monitoring-started", {
                    origin: location.origin,
                    resourceChannel: Boolean(this.resourceUnsubscribe)
                });
                return true;

            } catch (error) {
                this.available = false;
                this.error = error.message;
                Framework.Diagnostics?.log("error", "DebugModeInspector", "initialization-failed", { message: error?.message });

                console.error(
                    "[DebugModeInspector] Initialization failed:",
                    error
                );

                throw error;
            }
        }

        // ==================================================
        // PASSIVE MONITORING
        // ==================================================

        normalizeFindingSite(value = location.hostname) {
            return String(value || "").trim().toLowerCase().replace(/\.$/, "");
        }

        isPersistentSecurityFinding(finding) {
            const allowedTypes = new Set([
                "platform-identification", "framework-version-disclosure",
                "debugger-exposure", "server-exception", "stack-trace",
                "physical-filesystem-path", "source-file-path",
                "response-content-path-disclosure", "debug-error-signature",
                "server-version-disclosure", "dotnet-runtime-version-disclosure",
                "framework-version-fingerprint", "active-platform-finding"
            ]);
            // Keep only findings that describe a security-relevant disclosure.
            // ThinkPHP's detector uses its own explicit disclosure type.
            allowedTypes.add("thinkphp-debug-disclosure");
            return Boolean(finding && typeof finding === "object" && allowedTypes.has(String(finding.type || "")));
        }

        sanitizePersistentFinding(finding) {
            const clean = { ...finding };
            for (const key of ["body", "content", "rawContent", "responseBody", "pageContent", "html", "requestHistory", "resourceData", "responseText", "headers"]) {
                delete clean[key];
            }
            clean.site = this.normalizeFindingSite();
            return clean;
        }

        createFindingId(finding) {
            const identity = {
                site: this.normalizeFindingSite(),
                type: finding.type || "",
                platform: finding.platform || "",
                title: finding.title || "",
                value: finding.value || "",
                exceptionType: finding.exceptionType || finding.exception || "",
                stackTrace: finding.stackTrace || finding.stack || "",
                sourceFile: finding.sourceFile || finding.file || "",
                sourceLine: finding.sourceLine || finding.line || "",
                route: finding.route || "",
                version: finding.version || ""
            };
            const raw = JSON.stringify(identity);
            let hash = 2166136261;
            for (let i = 0; i < raw.length; i++) {
                hash ^= raw.charCodeAt(i);
                hash = Math.imul(hash, 16777619);
            }
            return "debug-" + (hash >>> 0).toString(16);
        }

        async restorePassiveFindings() {
            if (!Framework.Data?.Findings?.getAll) return;
            try {
                const rows = await Framework.Data.Findings.getAll();
                // Merge restored history with any findings observed during startup.
                for (const row of rows || []) {
                    if (row?.ModuleId !== DebugModeInspector.id ||
                        this.normalizeFindingSite(row?.Site) !== this.normalizeFindingSite()) continue;
                    const finding = row.Payload && typeof row.Payload === "object"
                        ? this.sanitizePersistentFinding(row.Payload) : null;
                    if (!finding || !this.isPersistentSecurityFinding(finding)) continue;
                    // Re-key legacy path-scoped records into the domain-level identity
                    // in memory. Existing historical rows remain untouched.
                    finding.id = this.createFindingId(finding);
                    this.passiveFindings.set(finding.id, finding);
                }
                this.refreshPassiveResult();
            } catch (error) {
                console.warn("[DebugModeInspector] Passive findings restore failed.", error);
            }
        }

        refreshPassiveResult() {
            const findings = [...this.passiveFindings.values()];
            const index = this.results.findIndex(item => item.platform === "Saved Findings");
            const result = {
                platform: "Saved Findings",
                status: "Saved",
                findings,
                metadata: { ...this.passiveStats, monitoring: this.monitoring, passive: true, historical: true }
            };
            if (index >= 0) this.results[index] = result;
            else this.results.unshift(result);
            this.passiveStats.findings = findings.length;
            this.report = this.report || {};
            this.report.passiveMonitoring = { ...this.passiveStats, monitoring: this.monitoring };
            window.dispatchEvent(new CustomEvent("aih:debug-findings-change", { detail: { count: findings.length } }));
            window.dispatchEvent(new CustomEvent("aih:menu-refresh"));
        }

        async persistPassiveFinding(finding) {
            if (typeof Framework.Data?.Findings?.save !== "function") {
                throw new Error("Framework.Data.Findings.save is unavailable.");
            }
            const id = finding.id || this.createFindingId(finding);
            finding.id = id;
            const safeFinding = this.sanitizePersistentFinding(finding);
            const record = {
                Id: id,
                Site: this.normalizeFindingSite(),
                ModuleId: DebugModeInspector.id,
                Url: finding.url || location.href,
                Type: finding.type || "debug-observation",
                FoundAt: finding.observedAt || new Date().toISOString(),
                Payload: safeFinding
            };
            this.persistQueue = this.persistQueue.catch(() => {}).then(async () => {
                await Framework.Data.Findings.save(record, id);
                if (typeof Framework.Data.Findings.get === "function") {
                    const stored = await Framework.Data.Findings.get(id);
                    if (!stored) throw new Error("Finding write returned without a readable record: " + id);
                }
                Framework.Diagnostics?.log("info", "DebugModeInspector", "finding-persisted", {
                    id, type: record.Type, site: record.Site, adapter: Framework.Data.getStatus?.()?.provider || null
                });
            });
            await this.persistQueue;
        }

        async persistAnalysisFindings(input = []) {
            const entries = Array.isArray(input) ? input : [];
            // Deep Analyze passes result sections; passive callers may pass findings.
            // Normalize both shapes so we never test a result wrapper as a finding.
            const findings = entries.flatMap(entry =>
                Array.isArray(entry?.findings) ? entry.findings : [entry]
            );
            const pending = [];
            let skipped = 0;
            for (const item of findings) {
                if (!this.isPersistentSecurityFinding(item)) { skipped++; continue; }
                const finding = this.sanitizePersistentFinding({
                    ...item,
                    observedAt: item.observedAt || new Date().toISOString()
                });
                const id = finding.id || this.createFindingId(finding);
                finding.id = id;
                if (this.passiveFindings.has(id)) continue;
                pending.push((async () => {
                    try {
                        await this.persistPassiveFinding(finding);
                        this.passiveFindings.set(id, finding);
                    } catch (error) {
                        Framework.Diagnostics?.log("error", "DebugModeInspector", "analysis-finding-persistence-failed", {
                            id, type: finding.type, message: error?.message || String(error)
                        });
                        console.error("[DebugModeInspector] Analysis finding persistence failed.", error);
                    }
                })());
            }
            if (pending.length) await Promise.all(pending);
            Framework.Diagnostics?.log("info", "DebugModeInspector", "analysis-findings-persistence-summary", {
                inputEntries: entries.length, candidateFindings: findings.length,
                queued: pending.length, skippedNonSecurity: skipped,
                savedInMemory: this.passiveFindings.size
            });
            if (pending.length) this.refreshPassiveResult();
            return pending.length;
        }

        async clearSavedData() {
            await this.persistQueue.catch(() => {});
            if (Framework.Data?.Findings?.getAll && Framework.Data?.Findings?.delete) {
                const rows = await Framework.Data.Findings.getAll();
                for (const row of rows || []) {
                    if (row?.ModuleId !== DebugModeInspector.id ||
                        this.normalizeFindingSite(row?.Site) !== this.normalizeFindingSite()) continue;
                    const key = row.Id || row.Key;
                    if (key !== undefined && key !== null) await Framework.Data.Findings.delete(key);
                }
            }

            // Remove the module's cached snapshots too; otherwise ModuleRunner could
            // restore an older report after the user explicitly clears DebugMode data.
            const storage = Framework.Storage;
            if (storage?.getAllResults && storage?.deleteResult) {
                const records = await storage.getAllResults();
                for (const record of records || []) {
                    if (record?.moduleId !== DebugModeInspector.id) continue;
                    let sameOrigin = false;
                    try { sameOrigin = new URL(record.scope || "/", location.href).origin === location.origin; } catch { }
                    if (sameOrigin && record.resultGuid) await storage.deleteResult(record.resultGuid);
                }
            }
            if (storage?.deleteMetadata) {
                const scope = new URL("/", location.origin).href;
                await storage.deleteMetadata("module:" + DebugModeInspector.id);
                await storage.deleteMetadata(["module-result", DebugModeInspector.id, encodeURIComponent(scope)].join(":"));
            }
            this.passiveFindings.clear();
            this.results = [];
            this.detectedPlatforms = [];
            this.report = null;
            this.vulnerabilityReport = null;
            this.scannedAt = null;
            this.scanDuration = 0;
            this.error = null;
            this.dependencyErrors = [];
            this.passiveStats = { responses: 0, pages: 0, findings: 0, lastObservedAt: null };
            this.refreshPassiveResult();
            Framework.Diagnostics?.log("info", "DebugModeInspector", "saved-data-cleared", { site: location.hostname });
            return true;
        }

        mergeObservedPlatforms(detections, fingerprintResult, response) {
            const merged = new Map((this.detectedPlatforms || []).map(item => [item.id, { ...item, evidence: Array.isArray(item.evidence) ? [...item.evidence] : [] }]));
            const add = item => {
                if (!item || typeof item.id !== "string") return;
                const current = merged.get(item.id) || { id: item.id, confidence: 0, version: null, evidence: [] };
                current.confidence = Math.max(Number(current.confidence) || 0, Number(item.confidence) || 0);
                current.version = item.version || current.version || null;
                for (const evidence of item.evidence || []) {
                    const value = typeof evidence === "string" ? evidence : evidence.value || evidence.type || "";
                    if (value && !current.evidence.some(existing => (typeof existing === "string" ? existing : existing.value || existing.type || "") === value)) current.evidence.push(evidence);
                }
                merged.set(item.id, current);
            };
            for (const item of detections || []) add(item);
            for (const item of fingerprintResult?.metadata?.platforms || []) add(item);
            this.detectedPlatforms = [...merged.values()].sort((a, b) => b.confidence - a.confidence);
            const generatedFindings = Array.isArray(fingerprintResult?.findings) ? fingerprintResult.findings : [];
            const index = this.results.findIndex(item => item.platform === "Platform and Framework Identification");
            const existing = index >= 0 ? this.results[index] : {
                platform: "Platform and Framework Identification", status: "Observed",
                findings: [], metadata: { platforms: [], passiveFingerprinting: true }
            };
            const byKey = new Map((existing.findings || []).map(item => [[item.type, item.platform, item.title, item.value, item.url].join("|"), item]));
            for (const finding of generatedFindings) {
                const enriched = { ...finding, url: finding.url || response.url, source: finding.source || "Observed response" };
                byKey.set([enriched.type, enriched.platform, enriched.title, enriched.value, enriched.url].join("|"), enriched);
            }
            existing.findings = [...byKey.values()];
            existing.metadata = { ...(existing.metadata || {}), platforms: this.detectedPlatforms, passiveFingerprinting: true, lastObservedUrl: response.url || null };
            existing.status = "Observed";
            if (index >= 0) this.results[index] = existing;
            else this.results.push(existing);
            this.report = this.report || {};
            this.report.detectedPlatforms = this.detectedPlatforms;
        }

        async processObservedResponse(response, source = "ResourceScanner") {
            const body = typeof response?.body === "string" ? response.body :
                typeof response?.content === "string" ? response.content : "";
            const headers = response?.headers && typeof response.headers === "object" ? response.headers : {};
            const status = Number(response?.status ?? response?.httpStatus ?? response?.record?.httpStatus) || 0;
            // Even an empty body can carry security-relevant response headers.
            // Every ResourceScanner response event is analyzed, regardless of status/body.
            const normalized = {
                ...response, body: body.slice(0, 1024 * 1024), headers,
                url: response.url || location.href, status,
                method: String(response.method || "GET").toUpperCase(),
                contentType: response.contentType || headers["content-type"] || headers["Content-Type"] || null
            };
            this.passiveStats.responses++;
            this.passiveStats.lastObservedAt = new Date().toISOString();
            const candidates = [];
            try {
                const platformDetections = this.platformDetector?.detectResponse?.({
                    body: normalized.body, headers: normalized.headers, url: normalized.url, status: normalized.status
                }) || [];
                const fingerprintResult = this.frameworkFingerprinter?.run?.({
                    detectedPlatforms: platformDetections,
                    context: { responseContent: normalized.body, responseUrl: normalized.url, responseHeaders: normalized.headers, status: normalized.status }
                }) || null;
                if (platformDetections.length || fingerprintResult?.metadata?.platforms?.length) {
                    this.mergeObservedPlatforms(platformDetections, fingerprintResult, normalized);
                }
                for (const platform of platformDetections) {
                    candidates.push({
                        type: "platform-identification",
                        platform: platform.id || platform.name || "Unknown",
                        title: platform.name || platform.id || "Platform identified",
                        value: platform.version || platform.name || platform.id || "Detected",
                        confidence: platform.confidence || 0.8,
                        severity: "info",
                        url: normalized.url,
                        source: "Passive " + source
                    });
                }
                if (Array.isArray(fingerprintResult?.findings)) candidates.push(...fingerprintResult.findings);
            } catch (error) {
                Framework.Diagnostics?.log("warn", "DebugModeInspector", "passive-platform-analysis-failed", { source, message: error?.message });
            }
            try {
                if (this.errorSignatureAnalyzer?.analyze) candidates.push(...(this.errorSignatureAnalyzer.analyze(normalized, { source: "Passive " + source, url: normalized.url }) || []));
            } catch (error) { Framework.Diagnostics?.log("warn", "DebugModeInspector", "passive-signature-analysis-failed", { source, message: error?.message }); }
            try {
                if (this.responseContentAnalyzer?.analyze) candidates.push(...(this.responseContentAnalyzer.analyze(normalized, { source: "Passive " + source, url: normalized.url }) || []));
            } catch (error) { Framework.Diagnostics?.log("warn", "DebugModeInspector", "passive-content-analysis-failed", { source, message: error?.message }); }
            let added = 0;
            let rejected = 0;
            const localSeen = new Set();
            for (const finding of candidates) {
                if (!this.isPersistentSecurityFinding(finding)) { rejected++; continue; }
                finding.url = finding.url || normalized.url;
                finding.method = finding.method || normalized.method;
                finding.httpStatus = finding.httpStatus || normalized.status || null;
                finding.observedAt = finding.observedAt || this.passiveStats.lastObservedAt;
                finding.source = finding.source || "Passive " + source;
                const signature = [finding.type, finding.platform, finding.title, finding.value, finding.exceptionType, finding.stackTrace, finding.sourceFile, finding.sourceLine].join("|");
                if (localSeen.has(signature)) continue;
                localSeen.add(signature);
                const id = this.createFindingId(finding);
                if (this.passiveFindings.has(id)) continue;
                finding.id = id;
                try {
                    await this.persistPassiveFinding(finding);
                    this.passiveFindings.set(id, finding);
                    added++;
                } catch (error) {
                    Framework.Diagnostics?.log("error", "DebugModeInspector", "finding-persistence-failed", {
                        id, type: finding.type, source, message: error?.message || String(error)
                    });
                    console.error("[DebugModeInspector] Finding persistence failed.", error);
                }
            }
            Framework.Diagnostics?.log("info", "DebugModeInspector", "observed-response-analysis-summary", {
                source, url: normalized.url, status: normalized.status,
                bodyLength: normalized.body.length, candidates: candidates.length,
                rejectedNonSecurity: rejected, persisted: added,
                storageAvailable: typeof Framework.Data?.Findings?.save === "function"
            });
            if (added) this.refreshPassiveResult();
            return added;
        }

        collectCurrentPageContent() {
            const chunks = [], seenRoots = new Set();
            const add = value => { if (typeof value === "string" && value.trim()) chunks.push(value); };
            const walk = root => {
                if (!root || seenRoots.has(root)) return;
                seenRoots.add(root);
                try {
                    if (root.documentElement) {
                        add(root.documentElement.outerHTML);
                        add(root.body?.innerText || root.body?.textContent || "");
                    } else if (root.nodeType === 11) add(root.textContent || "");
                    for (const element of root.querySelectorAll?.("*") || []) {
                        if (element.shadowRoot) walk(element.shadowRoot);
                        if (element.tagName === "IFRAME") {
                            try { if (element.contentDocument?.documentElement) walk(element.contentDocument); } catch { }
                        }
                    }
                } catch { }
            };
            walk(document);
            return chunks.join("\n").slice(0, 1024 * 1024);
        }

        async inspectCurrentPageNow() {
            const body = this.collectCurrentPageContent();
            if (!body) return 0;
            this.passiveStats.pages++;
            let status = 0;
            try { status = Number(performance.getEntriesByType?.("navigation")?.[0]?.responseStatus) || 0; } catch { }
            return this.processObservedResponse({ body, url: location.href, status, method: "GET", contentType: document.contentType || "text/html" }, "CurrentPage");
        }

        async processSiteIntelligenceRecord(record, source = "SiteIntelligence") {
            if (!record || typeof record !== "object") return 0;
            const analysis = record.analysis && typeof record.analysis === "object" ? record.analysis : {};
            const metadata = record.metadata && typeof record.metadata === "object" ? record.metadata : {};
            const body = [record.content, record.body, record.text, record.responseBody, analysis.content, analysis.body, analysis.text, analysis.responseContent, metadata.content, metadata.body, metadata.text]
                .find(value => typeof value === "string" && value.length) || "";
            const headers = record.headers || metadata.headers || {};
            return this.processObservedResponse({
                body, url: record.url || location.href,
                status: Number(record.httpStatus ?? record.status ?? metadata.httpStatus ?? metadata.status) || 0,
                method: record.method || metadata.method || "GET", headers,
                contentType: record.contentType || metadata.contentType || headers["content-type"] || null,
                truncated: record.contentAvailable === false || metadata.truncated === true
            }, source);
        }

        async observeSiteIntelligenceResources() {
            try {
                const resources = await Framework.SiteIntelligence.getAllResources();
                for (const record of Array.isArray(resources) ? resources : []) await this.processSiteIntelligenceRecord(record, "SiteIntelligence snapshot");
                this.passiveStats.siteIntelligenceResources = Array.isArray(resources) ? resources.length : 0;
            } catch (error) {
                Framework.Diagnostics?.log("warn", "DebugModeInspector", "site-intelligence-snapshot-failed", { message: error?.message });
            }
        }

        scheduleCurrentPageInspection() {
            if (this.pageInspectTimer) clearTimeout(this.pageInspectTimer);
            this.pageInspectTimer = setTimeout(() => {
                this.pageInspectTimer = null;
                this.inspectCurrentPageNow().catch(error => console.warn("[DebugModeInspector] Current page analysis failed.", error));
            }, 250);
        }

        async startMonitoring() {
            if (this.monitoring) return true;
            this.monitoring = true;
            this.lastObservedUrl = location.href;
            if (typeof MutationObserver !== "undefined" && document.documentElement) {
                this.pageObserver = new MutationObserver(() => this.scheduleCurrentPageInspection());
                this.pageObserver.observe(document.documentElement, {
                    subtree: true, childList: true, characterData: true,
                    attributes: true, attributeFilter: ["class", "style", "hidden", "aria-hidden", "data-state"]
                });
            }
            window.addEventListener("popstate", this.onPageNavigation);
            window.addEventListener("hashchange", this.onPageNavigation);
            window.addEventListener("pageshow", this.onPageNavigation);
            this.routeCheckTimer = setInterval(() => {
                if (location.href !== this.lastObservedUrl) { this.lastObservedUrl = location.href; this.scheduleCurrentPageInspection(); }
            }, 750);
            // Inspect the live DOM before awaiting any external service subscription
            // or historical SiteIntelligence snapshot.
            try {
                const contentLength = this.collectCurrentPageContent().length;
                const findingsAdded = await this.inspectCurrentPageNow();
                Framework.Diagnostics?.log("info", "DebugModeInspector", "current-page-dom-inspected", {
                    url: location.href,
                    contentLength,
                    findingsAdded,
                    platformDetector: Boolean(this.platformDetector),
                    responseContentAnalyzer: Boolean(this.responseContentAnalyzer)
                });
            } catch (error) {
                Framework.Diagnostics?.log("error", "DebugModeInspector", "current-page-dom-inspection-failed", {
                    message: error?.message || String(error)
                });
            }
            try {
                const unsubscribe = await Framework.ResourceScanner.on("resource:content", event => {
                    const data = event?.data || {};
                    this.processObservedResponse({
                        body: data.content || "", url: data.url || location.href,
                        status: data.status ?? data.httpStatus ?? 0, method: data.method || "GET",
                        headers: data.headers || {}, contentType: data.contentType || null, truncated: data.truncated === true
                    }, data.source || "ResourceScanner").catch(error => console.warn("[DebugModeInspector] Resource response analysis failed.", error));
                });
                if (typeof unsubscribe === "function") this.resourceUnsubscribe = unsubscribe;
            } catch (error) { console.warn("[DebugModeInspector] ResourceScanner subscription failed; CurrentPage monitoring remains active.", error); }

            try {
                const onRegistered = await Framework.SiteIntelligence.on("resource:registered", event => {
                    this.processSiteIntelligenceRecord(event?.data?.record || event?.data, "SiteIntelligence registered").catch(error => console.warn("[DebugModeInspector] SiteIntelligence record analysis failed.", error));
                });
                if (typeof onRegistered === "function") this.siteIntelligenceUnsubscribes.push(onRegistered);
                const onUpdated = await Framework.SiteIntelligence.on("resource:updated", event => {
                    this.processSiteIntelligenceRecord(event?.data?.record || event?.data, "SiteIntelligence updated").catch(error => console.warn("[DebugModeInspector] SiteIntelligence update analysis failed.", error));
                });
                if (typeof onUpdated === "function") this.siteIntelligenceUnsubscribes.push(onUpdated);
                // Snapshot processing is secondary; current DOM inspection must not wait for it.
                this.observeSiteIntelligenceResources().catch(error =>
                    Framework.Diagnostics?.log("warn", "DebugModeInspector", "site-intelligence-snapshot-failed", { message: error?.message })
                );
            } catch (error) { console.warn("[DebugModeInspector] SiteIntelligence subscription failed.", error); }
            if (this.pageInspectTimer) {
                clearTimeout(this.pageInspectTimer);
                this.pageInspectTimer = null;
            }
            this.refreshPassiveResult();
            return true;
        }

        async runDeepAnalysis() {
            this.deepAnalysisRunning = true;
            this.scanStartedAt = Date.now();
            this.scannedAt = new Date().toISOString();
            this.dependencyErrors = [];
            this.vulnerabilityReport = null;
            // Keep the previous report/results visible while this run adds new evidence.
            this.report = this.report || {};
            try {
                await this.inspectCurrentPageNow();
                await this.loadSharedDependencies();
                this.requestManagerInstance?.destroy?.();
                this.requestManagerInstance = this.createRequestManager();

                const context = {
                    origin: location.origin, url: location.href,
                    hostname: location.hostname, pathname: location.pathname,
                    pageContent: this.collectCurrentPageContent()
                };

                // Restore platform/framework identification without platform probes,
                // crawling, extension checks, or vulnerability lookups.
                const platformDetections = await this.detectPlatforms(context);
                const fingerprintResult = this.frameworkFingerprinter?.run({
                    detectedPlatforms: platformDetections, context
                }) || { findings: [], metadata: { platforms: [] } };
                const platformMap = new Map();
                for (const item of platformDetections) {
                    platformMap.set(item.id, { ...item, version: item.version || null, evidence: Array.isArray(item.evidence) ? item.evidence : [] });
                }
                for (const item of fingerprintResult.metadata?.platforms || []) {
                    const current = platformMap.get(item.id) || { id: item.id, confidence: item.confidence || 0.7, evidence: [] };
                    current.version = item.version || current.version || null;
                    current.confidence = Math.max(Number(current.confidence) || 0, Number(item.confidence) || 0);
                    platformMap.set(item.id, current);
                }
                const pageText = String(context.pageContent || "");
                const frameworkVersion = pageText.match(/\.NET Framework Version\s*:\s*([0-9]+(?:\.[0-9]+){1,3})/i)?.[1];
                const aspNetVersion = pageText.match(/ASP\.NET Version\s*:\s*([0-9]+(?:\.[0-9]+){1,3})/i)?.[1];
                if (frameworkVersion || aspNetVersion) {
                    const dotnet = platformMap.get("DotNet") || { id: "DotNet", confidence: 0.99, evidence: [] };
                    dotnet.version = [frameworkVersion ? ".NET Framework " + frameworkVersion : null, aspNetVersion ? "ASP.NET " + aspNetVersion : null].filter(Boolean).join(" | ");
                    platformMap.set("DotNet", dotnet);
                }
                this.detectedPlatforms = [...platformMap.values()];
                // Preserve prior analysis stages; new results are appended and deduplicated in the report.
                this.results.push({
                    platform: "Platform and Framework Identification", status: "Completed",
                    findings: Array.isArray(fingerprintResult.findings) ? fingerprintResult.findings : [],
                    metadata: { platforms: this.detectedPlatforms, passiveFingerprinting: true }
                });

                if (!this.diagnosticsScanner) throw new Error("Controlled DiagnosticsScanner is unavailable.");
                this.diagnosticsScanner.maxProbes = 40;
                this.diagnosticsScanner.randomPathCount = 2;
                const diagnosticResult = await this.diagnosticsScanner.run({
                    ...context, requestManager: this.requestManagerInstance
                });
                const findings = Array.isArray(diagnosticResult?.findings) ? diagnosticResult.findings : [];
                const requestHistory = this.requestManagerInstance?.getHistory?.() || [];
                this.results.push({
                    platform: "Controlled Error Diagnostics",
                    status: diagnosticResult?.metadata?.completed === false ? "Partial" : "Completed",
                    findings,
                    metadata: { ...(diagnosticResult?.metadata || {}), requestHistory },
                    error: diagnosticResult?.metadata?.error || null
                });
                for (const finding of findings) {
                    if (!["platform-identification", "framework-version-disclosure"].includes(finding.type) || !finding.platform) continue;
                    const entry = platformMap.get(finding.platform) || { id: finding.platform, confidence: finding.confidence || 0.9, evidence: [] };
                    if (/version/i.test(finding.type) && finding.value) entry.version = finding.value;
                    entry.evidence.push({ type: finding.type, value: finding.value || finding.title });
                    platformMap.set(finding.platform, entry);
                }
                this.detectedPlatforms = [...platformMap.values()];

                const durableAnalysisFindings = [
                    ...(Array.isArray(fingerprintResult.findings) ? fingerprintResult.findings : []),
                    ...findings,
                    ...this.detectedPlatforms.map(platform => ({
                        type: "platform-identification",
                        platform: platform.id || platform.name || "Unknown",
                        title: platform.name || platform.id || "Platform identified",
                        value: platform.version || platform.name || platform.id || "Detected",
                        confidence: platform.confidence || 0.8,
                        severity: "info",
                        url: location.href,
                        source: "Deep Analyze"
                    }))
                ];
                await this.persistAnalysisFindings(durableAnalysisFindings);
                const analysis = await this.evidenceAnalyzer.analyze({
                    results: this.results, detectedPlatforms: this.detectedPlatforms, context
                });
                this.report = await this.reportBuilder.build({
                    ...analysis, context, scannedAt: this.scannedAt,
                    duration: Date.now() - this.scanStartedAt,
                    detectionMode: "controlled-error-stimulation",
                    detectedPlatforms: this.detectedPlatforms, selectedPlatforms: [],
                    results: this.results, dependencyErrors: this.dependencyErrors,
                    vulnerabilityReport: null
                });
                this.report = this.report && typeof this.report === "object" ? this.report : {};
                this.report.detectionMode = "controlled-error-stimulation";
                this.report.selectedPlatforms = [];
                this.report.requestStatistics = this.requestManagerInstance?.getStatistics?.() || null;
                this.report.dependencyErrors = this.dependencyErrors.slice();
                this.scanDuration = Date.now() - this.scanStartedAt;
                this.initialized = true;
                this.available = true;
                this.error = null;
                return this.report;
            } catch (error) {
                this.error = error?.message || String(error);
                this.dependencyErrors.push({ platform: "Controlled Error Diagnostics", message: this.error });
                throw error;
            } finally {
                this.deepAnalysisRunning = false;
                this.refreshPassiveResult();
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

                diagnosticLog: Framework.Diagnostics?.snapshot?.() || [],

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
            this.refreshPassiveResult();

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
            const root = this.createElement("div", "aih-debug-report");
            const style = this.createElement("style");
            style.textContent = `
                .aih-debug-report{color:inherit;font-size:13px;line-height:1.5}
                .aih-report-summary{padding:16px;border:1px solid rgba(59,130,246,.28);border-left:4px solid #3b82f6;border-radius:10px;background:linear-gradient(120deg,rgba(59,130,246,.10),rgba(128,128,128,.035));margin:4px 0 18px}
                .aih-report-summary h3{display:flex;align-items:center;gap:9px;margin:0 0 7px;font-size:17px}
                .aih-report-summary p{margin:0;opacity:.82;line-height:1.6}
                .aih-report-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:9px;margin-top:15px}
                .aih-report-kpi{padding:10px 11px;border:1px solid rgba(128,128,128,.2);border-radius:8px;background:rgba(128,128,128,.055)}
                .aih-report-kpi strong{display:block;font-size:20px;line-height:1.2}.aih-report-kpi span,.aih-report-muted{opacity:.68;font-size:11px}
                .aih-report-section{margin:18px 0;padding:13px 14px;border:1px solid rgba(128,128,128,.2);border-radius:9px;background:rgba(128,128,128,.025)}
                .aih-report-section h4{display:flex;align-items:center;gap:8px;margin:0 0 10px;padding-bottom:9px;border-bottom:1px solid rgba(128,128,128,.2);font-size:14px}
                .aih-report-row{display:grid;grid-template-columns:minmax(105px,.7fr) minmax(0,2fr) auto;gap:9px;padding:10px 0;border-top:1px solid rgba(128,128,128,.14);align-items:start}
                .aih-report-row:first-of-type{border-top:0}.aih-report-name{font-weight:700}.aih-report-detail{opacity:.82;overflow-wrap:anywhere}.aih-report-version{font:12px monospace;white-space:nowrap}
                .aih-report-finding{padding:12px;margin:9px 0;border:1px solid rgba(128,128,128,.2);border-left:3px solid #64748b;border-radius:7px;background:rgba(128,128,128,.045)}
                .aih-report-finding[data-severity="critical"]{border-left-color:#dc2626;background:rgba(220,38,38,.055)}
                .aih-report-finding[data-severity="high"]{border-left-color:#ea580c;background:rgba(234,88,12,.05)}
                .aih-report-finding[data-severity="info"]{border-left-color:#3b82f6}
                .aih-report-head{display:flex;gap:7px;align-items:center;flex-wrap:wrap;margin-bottom:7px}.aih-report-head strong{font-size:13px}
                .aih-report-pill{border:1px solid rgba(128,128,128,.32);border-radius:999px;padding:2px 8px;font-size:10px;font-weight:650;opacity:.9}
                .aih-report-description{line-height:1.55;opacity:.86}.aih-report-path{display:block;margin-top:8px;padding:8px 10px;border-radius:6px;background:rgba(128,128,128,.10);font:12px/1.5 monospace;overflow-wrap:anywhere}
                .aih-report-sub{margin-top:7px;font-size:11px;opacity:.7;overflow-wrap:anywhere}
                .aih-report-context{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:7px;margin-top:10px;padding-top:9px;border-top:1px dashed rgba(128,128,128,.25)}
                .aih-report-context div{min-width:0;overflow-wrap:anywhere;font-size:11px}.aih-report-context b{display:block;margin-bottom:2px;opacity:.65;font-size:10px;text-transform:uppercase;letter-spacing:.04em}
                .aih-report-log{border-top:1px solid rgba(128,128,128,.25);padding-top:12px;margin-top:20px}
                .aih-report-log summary{cursor:pointer;font-weight:650}.aih-report-log ul{margin:8px 0;padding-left:19px}.aih-report-log li{margin:5px 0;opacity:.72}
                .aih-report-error{color:#d66;margin-top:10px;overflow-wrap:anywhere}
                .aih-debug-button{cursor:pointer;margin-top:12px;padding:8px 13px;border:1px solid rgba(128,128,128,.4);border-radius:7px;background:rgba(128,128,128,.06);color:inherit}
                @media(max-width:520px){.aih-report-row{grid-template-columns:1fr auto}.aih-report-detail{grid-column:1/-1;grid-row:2}.aih-report-context{grid-template-columns:1fr}}
            `;
            root.appendChild(style);

            const findings = this.results.flatMap(result => Array.isArray(result.findings) ? result.findings : []);
            const unique = [];
            const seen = new Set();
            for (const item of findings) {
                const key = [item.id,item.platform,item.url,item.value,item.type].join("|");
                if (!seen.has(key)) { seen.add(key); unique.push(item); }
            }

            const disclosures = unique.filter(item =>
                item.type === "debug-error-disclosure" ||
                item.type === "response-content-path-disclosure" ||
                ["exposed","internal-path-disclosed","debug-details-disclosed","debug-interface-exposed","source-stack-disclosed","configuration-location-disclosed"].includes(String(item.classification || "").toLowerCase())
            );
            const routeSignals = unique.filter(item => item.type === "framework-diagnostic-route");
            const debugEvidence = unique.filter(item => /debug|exception|stack.trace|error.page/i.test([item.type,item.title,item.description].join(" ")));
            const confirmedDisclosure = disclosures.length > 0;
            const status = confirmedDisclosure
                ? "Sensitive information disclosed"
                : routeSignals.length
                    ? "Potential framework route detected"
                    : debugEvidence.length
                        ? "Debug-related indicators detected"
                        : "No confirmed debug exposure";
            const summary = confirmedDisclosure
                ? "A response exposed internal application information. This confirms an information disclosure, not the identity of the framework or that debug mode is globally enabled."
                : routeSignals.length
                    ? "A conventional framework route responded to a metadata-only request. This is a weak signal and does not identify the framework by itself."
                    : debugEvidence.length
                        ? "Potential debug-related signals were observed, but the available evidence does not establish direct information exposure."
                        : "The completed checks did not establish direct debug exposure.";

            const intro = this.createElement("section","aih-report-summary");
            intro.appendChild(this.createElement("h3","","🛡️ " + status));
            intro.appendChild(this.createElement("p","",summary));
            const metrics = this.createElement("div","aih-report-kpis");
            for (const [value,label] of [
                [unique.length,"Actionable findings"],
                [unique.filter(x=>["high","critical"].includes(String(x.severity||"").toLowerCase())).length,"High priority"],
                [this.detectedPlatforms.length,"Identified platforms"],
                [this.scanDuration ? (this.scanDuration/1000).toFixed(1)+"s" : "—","Scan duration"]
            ]) {
                const box=this.createElement("div","aih-report-kpi");
                box.appendChild(this.createElement("strong","",value));
                box.appendChild(this.createElement("span","",label));
                metrics.appendChild(box);
            }
            intro.appendChild(metrics);
            root.appendChild(intro);

            const platformSection=this.createElement("section","aih-report-section");
            platformSection.appendChild(this.createElement("h4","","🧩 Platform and framework identification"));
            const platformMap=new Map();
            for (const platform of this.detectedPlatforms) {
                platformMap.set(platform.id,{id:platform.id,version:platform.version||null,evidence:(platform.evidence||[]).map(item=>item.value||item.type||"Platform fingerprint detected.")});
            }
            for (const result of this.results) {
                if (result.detected !== true || !result.platform || /^(Generic|Other|Extension Prober|Framework Diagnostics)$/i.test(result.platform)) continue;
                if (!platformMap.has(result.platform)) platformMap.set(result.platform,{id:result.platform,version:null,evidence:[]});
            }
            for (const item of unique) {
                const id = item.platform || "";
                if (!id) continue;
                const identifiesPlatform = [
                    "platform-identification",
                    "framework-version-disclosure",
                    "server-identification",
                    "server-version-disclosure"
                ].includes(item.type);
                if (!platformMap.has(id) && identifiesPlatform) {
                    platformMap.set(id, { id, version: null, evidence: [] });
                }
                if (!platformMap.has(id)) continue;
                const entry = platformMap.get(id);
                if (/version/i.test(String(item.type || "")) && item.value) entry.version = item.value;
                if (item.title) entry.evidence.push(item.title);
            }
            if (!platformMap.size) platformSection.appendChild(this.createElement("div","aih-report-muted","No framework fingerprint has been confirmed. Route responses are listed separately as unconfirmed signals."));
            for (const platform of platformMap.values()) {
                const row=this.createElement("div","aih-report-row");
                row.appendChild(this.createElement("div","aih-report-name","✓ " + platform.id));
                row.appendChild(this.createElement("div","aih-report-detail",[...new Set(platform.evidence)].slice(0,3).join("; ")||"Platform fingerprint detected."));
                row.appendChild(this.createElement("div","aih-report-version",platform.version||"Version unknown"));
                platformSection.appendChild(row);
            }
            root.appendChild(platformSection);

            if(routeSignals.length) {
                const routeSection=this.createElement("section","aih-report-section");
                routeSection.appendChild(this.createElement("h4","","🧭 Unconfirmed framework route checks"));
                for(const item of routeSignals) routeSection.appendChild(this.renderFinding(item));
                routeSection.appendChild(this.createElement("div","aih-report-sub","A responding route is not sufficient to identify a framework. Confirmation requires independent framework-specific evidence."));
                root.appendChild(routeSection);
            }

            const actionableItems=unique.filter(item=>
                ["high","critical"].includes(String(item.severity||"").toLowerCase()) &&
                ["debug-error-signature","debugger-exposure","server-exception","stack-trace","response-content-path-disclosure","debug-error-disclosure"].includes(item.type)
            );
            const evidenceSection=this.createElement("section","aih-report-section");
            evidenceSection.appendChild(this.createElement("h4","","🔎 Critical debug and error disclosures"));
            if(!actionableItems.length) evidenceSection.appendChild(this.createElement("div","aih-report-muted","No critical debug interface, detailed exception, stack trace, or internal path disclosure was confirmed."));
            for(const item of actionableItems) evidenceSection.appendChild(this.renderFinding(item));
            root.appendChild(evidenceSection);

            if(this.vulnerabilityReport) root.appendChild(this.renderVulnerabilityReport(this.vulnerabilityReport));

            const log=this.createElement("details","aih-report-log");
            log.appendChild(this.createElement("summary","","📋 Inspection log ("+this.results.length+" stages)"));
            const list=this.createElement("ul");
            for(const result of this.results) {
                const meta=result.metadata||{},count=Array.isArray(result.findings)?result.findings.length:0;
                const requests=Number(meta.probes??meta.probeCount??meta.tested);
                const parts=[result.platform||"Inspection"];
                if(Number.isFinite(requests)) parts.push(requests+" requests");
                if(count) parts.push(count+" findings");
                if(result.status==="Partial"||result.error) parts.push("partial");
                list.appendChild(this.createElement("li","",parts.join(" · ")));
            }
            log.appendChild(list);
            root.appendChild(log);

            if(this.dependencyErrors.length||this.error) {
                root.appendChild(this.createElement("div","aih-report-error",[this.error,...this.dependencyErrors.map(x=>x.platform+": "+x.message)].filter(Boolean).join(" | ")));
            }
            const deepButton = this.createButton(this.deepAnalysisRunning ? "⏳ Deep Analyze running..." : "🔬 Deep Analyze", async () => {
                if (this.deepAnalysisRunning) return;
                deepButton.disabled = true;
                deepButton.textContent = "⏳ Deep Analyze running...";
                try {
                    await this.runDeepAnalysis();
                } catch (error) {
                    this.error = error?.message || String(error);
                }
                const replacement = this.render();
                root.replaceWith(replacement);
            });
            deepButton.disabled = this.deepAnalysisRunning;
            root.appendChild(deepButton);
            root.appendChild(this.createButton("🗑 Clear Debug Data", async () => {
                if (!window.confirm("Clear all saved DebugMode findings and analysis results for this site? This cannot be undone.")) return;
                try {
                    await this.clearSavedData();
                    root.replaceWith(this.render());
                } catch (error) {
                    this.error = "Unable to clear DebugMode data: " + (error?.message || String(error));
                    root.replaceWith(this.render());
                }
            }));
            root.appendChild(this.createButton("📄 Copy full report",()=>Framework.copy(JSON.stringify(this.getResult(),null,2))));
            return root;
        }

        renderFinding(finding) {
            const severity=String(finding.severity||"info").toLowerCase();
            const item=this.createElement("article","aih-report-finding");
            item.dataset.severity=severity;
            const head=this.createElement("div","aih-report-head");
            head.appendChild(this.createElement("strong","",finding.title||finding.type||finding.id||"Finding"));
            head.appendChild(this.createElement("span","aih-report-pill",severity.toUpperCase()));
            if(finding.classification) head.appendChild(this.createElement("span","aih-report-pill",String(finding.classification).replace(/-/g," ")));
            if(finding.confidence!==undefined) head.appendChild(this.createElement("span","aih-report-pill",Math.round((Number(finding.confidence)||0)*100)+"% confidence"));
            item.appendChild(head);
            if(finding.description) item.appendChild(this.createElement("div","aih-report-description",finding.description));

            if(Array.isArray(finding.candidates)) {
                for(const candidate of finding.candidates) {
                    const path=this.createElement("code","aih-report-path",candidate.path);
                    path.title=candidate.evidence||candidate.path;
                    item.appendChild(path);
                    const candidateDetails = [
                        candidate.type || "Candidate",
                        candidate.line ? "line " + candidate.line : null,
                        Math.round((Number(candidate.confidence)||0)*100) + "% confidence"
                    ].filter(Boolean).join(" · ");
                    item.appendChild(this.createElement("div","aih-report-sub",candidateDetails));
                }
            } else {
                const value=finding.location||finding.path||finding.value;
                if(value) item.appendChild(this.createElement("code","aih-report-path",value));
            }

            const context=this.createElement("div","aih-report-context");
            const addContext=(label,value)=>{
                if(value===undefined||value===null||value==="") return;
                const cell=this.createElement("div","");
                cell.appendChild(this.createElement("b","",label));
                cell.appendChild(this.createElement("span","",value));
                context.appendChild(cell);
            };
            addContext("Response URL",finding.url);
            addContext("Request path",finding.requestPath || finding.url && (() => { try { const u = new URL(finding.url); return u.pathname + u.search; } catch { return null; } })());
            addContext("Exception type",finding.exceptionType || finding.exception || finding.exceptionClass || (finding.type==="server-exception" ? finding.value : null));
            addContext("Route",finding.route || finding.routeName || finding.requestRoute);
            addContext("Request URI",finding.requestUri || finding.uri);
            addContext("Allowed methods",Array.isArray(finding.allowedMethods) ? finding.allowedMethods.join(", ") : finding.allowedMethods);
            addContext("Source file",finding.sourceFile || finding.file);
            addContext("Source line",finding.line || finding.lineNumber);
            addContext("Repeated observations",Number(finding.occurrences) > 1 ? finding.occurrences + " matching responses (grouped)" : null);
            if (Array.isArray(finding.observedUrls) && finding.observedUrls.length > 1) addContext("Other response URLs",finding.observedUrls.slice(1).join(", "));
            addContext("Request method",finding.method||(finding.type==="framework-diagnostic-route"?"HEAD":null));
            addContext("Test / probe",finding.probe||(finding.type==="framework-diagnostic-route"?"Conventional route metadata check":null));
            addContext("HTTP status",finding.httpStatus?"HTTP "+finding.httpStatus:(finding.type==="framework-diagnostic-route"?finding.value:null));
            addContext("Evidence source",finding.source);
            if(finding.responseHeaders) {
                const headers=finding.responseHeaders;
                addContext("Server header",headers.server);
                addContext("Content type",headers.contentType);
            }
            if(context.childNodes.length) item.appendChild(context);
            return item;
        }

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
            this.monitoring = false;
            if (this.pageObserver) this.pageObserver.disconnect();
            this.pageObserver = null;
            window.removeEventListener("popstate", this.onPageNavigation);
            window.removeEventListener("hashchange", this.onPageNavigation);
            window.removeEventListener("pageshow", this.onPageNavigation);
            if (this.routeCheckTimer) clearInterval(this.routeCheckTimer);
            this.routeCheckTimer = null;
            if (this.pageInspectTimer) clearTimeout(this.pageInspectTimer);
            this.pageInspectTimer = null;
            if (typeof this.resourceUnsubscribe === "function") this.resourceUnsubscribe();
            this.resourceUnsubscribe = null;
            for (const unsubscribe of this.siteIntelligenceUnsubscribes.splice(0)) {
                try { unsubscribe(); } catch { }
            }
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