(function (Framework) {
    "use strict";

    // ==================================================
    // MODULE
    // ==================================================

    class DebugModeInspector_Scanner extends Framework.BaseModule {
        static parentId = "DebugModeInspector";

        static id = "DebugModeInspector_Scanner";

        static title = "Debug Mode Scanner";

        static description =
            "Detect exposed debugging interfaces, development error pages and known platform vulnerabilities.";

        static icon = "🔍";
        static autoInitialize = true;
        static showInMenu = false;
        static initializeOnStartup = true;
        static alwaysInitialize = true;
        static keepAliveAfterScan = true;
        static passiveOnly = true;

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
            this.provider = null;
            this.currentPageContent = "";
            this.onObservedResponse = event => {
                const detail = event?.detail || {};
                if (detail.source === "CurrentPage") { this.currentPageContent = String(detail.response?.body || ""); this.passiveStats.pages++; }
                this.processObservedResponse(detail.response || {}, detail.source || "Watcher").catch(error => Framework.Diagnostics?.log("error","DebugModeInspector_Scanner","observed-response-failed",{message:error?.message||String(error)}));
            };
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
                id: DebugModeInspector_Scanner.id,
                title: DebugModeInspector_Scanner.title,
                description: DebugModeInspector_Scanner.description,
                icon: DebugModeInspector_Scanner.icon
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
            for (const assetId of DebugModeInspector_Scanner.sharedDependencies) {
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

            Framework.Diagnostics?.log("info", "DebugModeInspector_Scanner", "passive-analyzers-ready", {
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
                DebugModeInspector_Scanner.platformModules
            ) {
                const assetId =
                    DebugModeInspector_Scanner.platformAssetIds[platformId];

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
                        "[DebugModeInspector_Scanner] Platform loading failed:",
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
                    DebugModeInspector_Scanner.requestTimeout,

                maxRequests:
                    DebugModeInspector_Scanner.maxRequests,

                maxResponseSize:
                    DebugModeInspector_Scanner.maxResponseSize,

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
                DebugModeInspector_Scanner.confidenceThreshold;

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
                    "[DebugModeInspector_Scanner] Platform execution failed:",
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
                    "[DebugModeInspector_Scanner] Vulnerability inspection failed:",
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
            Framework.Diagnostics?.log("info", "DebugModeInspector_Scanner", "inspection-started", { origin: location.origin });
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
                pageContent: (this.currentPageContent || ""),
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
            Framework.Diagnostics?.log("info", "DebugModeInspector_Scanner", "inspection-completed", { durationMs: this.scanDuration, platformCount: this.detectedPlatforms.length, resultCount: this.results.length });

            return this.report;
        }

        // ==================================================
        // INITIALIZATION
        // ==================================================

        async loadPassiveDependencies() {
            const namespace = this.getNamespace();
            const assets = [
                "Modules_File_Modules_DebugModeInspector_DebugModeInspector_PlatformDetector",
                "Modules_File_Modules_DebugModeInspector_DebugModeInspector_ErrorSignatureAnalyzer",
                "Modules_File_Modules_DebugModeInspector_DebugModeInspector_ResponseContentAnalyzer",
                "Modules_File_Modules_DebugModeInspector_DebugModeInspector_FrameworkFingerprinter"
            ];
            const failures = [];
            for (const assetId of assets) {
                try { await this.loadScript(assetId); }
                catch (error) { failures.push({ assetId, message: error?.message || String(error) }); }
            }
            const construct = (name, ...args) => {
                try { return typeof namespace[name] === "function" ? new namespace[name](...args) : null; }
                catch (error) { failures.push({ assetId: name, message: error?.message || String(error) }); return null; }
            };
            this.platformDetector = construct("PlatformDetector");
            this.errorSignatureAnalyzer = construct("ErrorSignatureAnalyzer");
            this.responseContentAnalyzer = construct("ResponseContentAnalyzer", {
                maxBodyLength: 1024 * 1024,
                maxCandidates: 100
            });
            this.frameworkFingerprinter = construct("FrameworkFingerprinter");
            this.dependencyErrors = failures.map(item => ({ platform: "Passive Analyzer", message: item.assetId + ": " + item.message }));
            Framework.Diagnostics?.log("info", "DebugModeInspector_Scanner", "passive-dependencies-ready", {
                platformDetector: Boolean(this.platformDetector),
                errorSignatureAnalyzer: Boolean(this.errorSignatureAnalyzer),
                responseContentAnalyzer: Boolean(this.responseContentAnalyzer),
                frameworkFingerprinter: Boolean(this.frameworkFingerprinter),
                failures: failures.length
            });
            return true;
        }

        async init() {
            await this.loadPassiveDependencies();
            const providerId = "DebugModeInspector_Provider";
            const ownerId = "DebugModeInspector";
            const providerCandidates = [
                Framework.Providers?.get(ownerId + "::" + providerId),
                Framework.Providers?.get(providerId, ownerId),
                Framework.Providers?.get(providerId)
            ];
            this.provider = providerCandidates.find(provider =>
                provider &&
                typeof provider.getFindings === "function" &&
                typeof provider.saveFinding === "function" &&
                typeof provider.clearSite === "function"
            ) || null;
            if (!this.provider) {
                throw new Error("DebugModeInspector_Provider is unavailable or has an incompatible registration.");
            }
            window.addEventListener("aih:debugmode:observed-response",this.onObservedResponse);
            const namespace = globalThis.AnonymousInspectorDebugMode = globalThis.AnonymousInspectorDebugMode || {};
            namespace.analyzer = this;
            await this.restorePassiveFindings();this.initialized=true;this.available=true;this.error=null;
            Framework.Diagnostics?.log("info","DebugModeInspector_Scanner","scanner-ready",{provider:true,platformDetector:Boolean(this.platformDetector),responseContentAnalyzer:Boolean(this.responseContentAnalyzer)});return true;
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
            if(!this.provider?.getFindings)throw new Error("Provider getFindings is unavailable.");const findings=await this.provider.getFindings();this.passiveFindings.clear();for(const f of findings||[]){if(!this.isPersistentSecurityFinding(f))continue;const id=f.id||this.createFindingId(f);f.id=id;this.passiveFindings.set(id,f);}this.refreshPassiveResult();return this.passiveFindings.size;
        }
        refreshPassiveResult() {
            const findings = [...this.passiveFindings.values()];
            const index = this.results.findIndex(item => item.platform === "Saved Findings");
            const result = {
                platform: "Saved Findings",
                status: "Saved",
                findings,
                metadata: { ...this.passiveStats, passive: true, historical: true }
            };
            if (index >= 0) this.results[index] = result;
            else this.results.unshift(result);
            this.passiveStats.findings = findings.length;
            this.report = this.report || {};
            this.report.passiveMonitoring = { ...this.passiveStats, passive: true };
            window.dispatchEvent(new CustomEvent("aih:debug-findings-change", { detail: { count: findings.length } }));
            window.dispatchEvent(new CustomEvent("aih:menu-refresh"));
        }

        async persistPassiveFinding(finding) {
            if(!this.provider?.saveFinding)throw new Error("Provider saveFinding is unavailable.");const id=finding.id||this.createFindingId(finding);finding.id=id;await this.provider.saveFinding(this.sanitizePersistentFinding(finding));return id;
        }
        async persistAnalysisFindings(input = []) {
            const entries=Array.isArray(input)?input:[],findings=entries.flatMap(x=>Array.isArray(x?.findings)?x.findings:[x]);let saved=0,skipped=0;for(const item of findings){if(!this.isPersistentSecurityFinding(item)){skipped++;continue;}const f=this.sanitizePersistentFinding({...item,observedAt:item.observedAt||new Date().toISOString()}),id=f.id||this.createFindingId(f);f.id=id;if(this.passiveFindings.has(id))continue;try{await this.persistPassiveFinding(f);this.passiveFindings.set(id,f);saved++;}catch(error){Framework.Diagnostics?.log("error","DebugModeInspector_Scanner","analysis-finding-persistence-failed",{id,type:f.type,message:error?.message||String(error)});}}Framework.Diagnostics?.log("info","DebugModeInspector_Scanner","analysis-findings-persistence-summary",{inputEntries:entries.length,candidateFindings:findings.length,saved,skippedNonSecurity:skipped});if(saved)this.refreshPassiveResult();return saved;
        }
        async clearSavedData() {
            if(!this.provider?.clearSite)throw new Error("Provider clearSite is unavailable.");await this.provider.clearSite();this.passiveFindings.clear();this.results=[];this.detectedPlatforms=[];this.report=null;this.vulnerabilityReport=null;this.scannedAt=null;this.scanDuration=0;this.error=null;this.dependencyErrors=[];this.passiveStats={responses:0,pages:0,findings:0,lastObservedAt:null};this.refreshPassiveResult();return true;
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
                        version: platform.version || null,
                        confidence: platform.confidence || 0.8,
                        severity: "info",
                        url: normalized.url,
                        source: "Passive " + source
                    });
                }
                if (Array.isArray(fingerprintResult?.findings)) candidates.push(...fingerprintResult.findings);
            } catch (error) {
                Framework.Diagnostics?.log("warn", "DebugModeInspector_Scanner", "passive-platform-analysis-failed", { source, message: error?.message });
            }
            try {
                if (this.errorSignatureAnalyzer?.analyze) candidates.push(...(this.errorSignatureAnalyzer.analyze(normalized, { source: "Passive " + source, url: normalized.url }) || []));
            } catch (error) { Framework.Diagnostics?.log("warn", "DebugModeInspector_Scanner", "passive-signature-analysis-failed", { source, message: error?.message }); }
            try {
                if (this.responseContentAnalyzer?.analyze) candidates.push(...(this.responseContentAnalyzer.analyze(normalized, { source: "Passive " + source, url: normalized.url }) || []));
            } catch (error) { Framework.Diagnostics?.log("warn", "DebugModeInspector_Scanner", "passive-content-analysis-failed", { source, message: error?.message }); }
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
                    Framework.Diagnostics?.log("error", "DebugModeInspector_Scanner", "finding-persistence-failed", {
                        id, type: finding.type, source, message: error?.message || String(error)
                    });
                    console.error("[DebugModeInspector_Scanner] Finding persistence failed.", error);
                }
            }
            Framework.Diagnostics?.log("info", "DebugModeInspector_Scanner", "observed-response-analysis-summary", {
                source, url: normalized.url, status: normalized.status,
                bodyLength: normalized.body.length, candidates: candidates.length,
                rejectedNonSecurity: rejected, persisted: added,
                providerAvailable: typeof this.provider?.saveFinding === "function"
            });
            if (added) this.refreshPassiveResult();
            return added;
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
                const watcher=globalThis.AnonymousInspectorDebugMode?.watcher;if(watcher?.inspectCurrentPageNow)await watcher.inspectCurrentPageNow();
                await this.loadSharedDependencies();
                this.requestManagerInstance?.destroy?.();
                this.requestManagerInstance = this.createRequestManager();

                const context = {
                    origin: location.origin, url: location.href,
                    hostname: location.hostname, pathname: location.pathname,
                    pageContent: (this.currentPageContent || "")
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
                    if (![
                        "platform-identification",
                        "framework-version-disclosure",
                        "server-version-disclosure",
                        "dotnet-runtime-version-disclosure",
                        "framework-version-fingerprint"
                    ].includes(finding.type) || !finding.platform) continue;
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

        async getResult(){return this.provider?.getResult?this.provider.getResult():{available:false,site:location.hostname,findings:[]};}
        // ==================================================
        // RESTORE RESULT
        // ==================================================

        async restoreResult(){await this.restorePassiveFindings();return true;}
        // ==================================================
        // DOM HELPERS
        // ==================================================

        render(){return null;}

        destroy(){if(globalThis.AnonymousInspectorDebugMode?.analyzer===this)delete globalThis.AnonymousInspectorDebugMode.analyzer;window.removeEventListener("aih:debugmode:observed-response",this.onObservedResponse);if(this.requestManagerInstance?.destroy)this.requestManagerInstance.destroy();this.requestManagerInstance=null;this.initialized=false;}    }

    // ==================================================
    // REGISTER MODULE
    // ==================================================

    Framework.register(
        DebugModeInspector_Scanner.id,
        DebugModeInspector_Scanner
    );

})(Framework);