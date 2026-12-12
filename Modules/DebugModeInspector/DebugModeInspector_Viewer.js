(function (Framework) {
    "use strict";
    class DebugModeInspector_Viewer extends Framework.BaseModule {
        static id = "DebugModeInspector_Viewer";
        static title = "Debug Mode Inspector";
        static description = "View persisted DebugMode findings for this domain.";
        static icon = "🔍";
        static providerId = "DebugModeInspector_Provider";
        static resourceScope = "global";
        static alwaysVisible = true;
        static showInMenu = true;

        constructor(...args) {
            super(...args);
            this.provider = null;
            this.business = null;
            this.findings = [];
            this.results = [];
            this.detectedPlatforms = [];
            this.vulnerabilityReport = null;
            this.scanDuration = 0;
            this.dependencyErrors = [];
            this.scannedAt = null;
            this.site = location.hostname;
            this.error = null;
            this.root = null;
            this.operationStatus = "";
            this.operationBusy = false;
            this.onOperation = event => {
                const detail = event?.detail || {};
                if (detail.status === "started") {
                    this.operationBusy = true;
                    this.operationStatus = detail.action === "deep-analyze" ? "Deep analysis is running..." : "Clearing saved findings...";
                } else {
                    this.operationBusy = false;
                    this.operationStatus = detail.status === "completed" ? "Operation completed." : (detail.message || "Operation failed.");
                    this.reload().then(() => {
                        if (this.root?.isConnected) {
                            const next = this.render();
                            this.root.replaceWith(next);
                            this.root = next;
                        }
                    }).catch(error => { this.error = error?.message || String(error); });
                }
                if (this.root?.isConnected) {
                    const status = this.root.querySelector("[data-debug-operation-status]");
                    if (status) status.textContent = this.operationStatus;
                    this.root.querySelectorAll("[data-debug-command]").forEach(button => { button.disabled = this.operationBusy; });
                }
            };
            this.onFindingsChanged = () => {
                this.reload().then(() => {
                    if (this.root?.isConnected) {
                        const next = this.render();
                        this.root.replaceWith(next);
                        this.root = next;
                    }
                }).catch(error => { this.error = error?.message || String(error); });
            };
        }

        static getMetadata() {
            return { id: this.id, title: this.title, description: this.description, icon: this.icon };
        }

        async init(context = {}) {
            this.provider = Framework.Providers?.get(DebugModeInspector_Viewer.providerId, "DebugModeInspector") || null;
            this.business = globalThis.AnonymousInspectorDebugMode?.business || null;
            if (!this.business || typeof this.business.execute !== "function") {
                throw new Error("DebugModeInspector_Business is required by Viewer but is not initialized.");
            }
            if (!this.provider || typeof this.provider.getResult !== "function") {
                throw new Error("DebugModeInspector_Provider is unavailable.");
            }
            window.addEventListener("aih:debug-findings-change", this.onFindingsChanged);
            window.addEventListener("aih:debugmode:operation", this.onOperation);
            await this.reload(context.result);
            this.available = true;
            return true;
        }

        async executeCommand(action) {
            if (this.operationBusy) return false;

            const business = this.business;
            if (!business || typeof business.execute !== "function") {
                this.operationStatus = "DebugMode Business is not initialized.";
                const status = this.root?.querySelector("[data-debug-operation-status]");
                if (status) status.textContent = this.operationStatus;
                return false;
            }

            this.operationBusy = true;
            this.operationStatus = action === "deep-analyze"
                ? "Sending Deep Analyze command..."
                : "Sending Clear Data command.";

            if (this.root?.isConnected) {
                const status = this.root.querySelector("[data-debug-operation-status]");
                if (status) status.textContent = this.operationStatus;
                this.root.querySelectorAll("[data-debug-command]").forEach(button => { button.disabled = true; });
            }

            try {
                return await business.execute(action);
            } catch (error) {
                this.operationBusy = false;
                this.operationStatus = error?.message || String(error);
                const status = this.root?.querySelector("[data-debug-operation-status]");
                if (status) status.textContent = this.operationStatus;
                this.root?.querySelectorAll("[data-debug-command]").forEach(button => { button.disabled = false; });
                return false;
            }
        }

        async reload() {
            const result = await this.provider.getResult({ site: this.site });
            this.findings = Array.isArray(result?.findings) ? result.findings : [];
            this.scannedAt = result?.scannedAt || null;
            this.scanDuration = 0;
            this.vulnerabilityReport = null;
            this.dependencyErrors = [];
            const platforms = new Map();
            for (const finding of this.findings) {
                if (!finding.platform) continue;
                const current = platforms.get(finding.platform) || {
                    id: finding.platform, version: null,
                    confidence: Number(finding.confidence) || 0, evidence: []
                };
                const findingType = String(finding.type || "");
                const explicitVersion = finding.version ||
                    (/version/i.test(findingType) ? finding.value : null) ||
                    (findingType === "platform-identification" &&
                        finding.value &&
                        ![finding.platform, finding.title, "Detected", "Unknown"].includes(String(finding.value).trim())
                        ? finding.value
                        : null);
                if (explicitVersion && !current.version) current.version = explicitVersion;
                if (finding.title) current.evidence.push(finding.title);
                platforms.set(finding.platform, current);
            }
            this.detectedPlatforms = [...platforms.values()];
            this.results = [{
                platform: "Saved Findings", status: "Saved",
                findings: this.findings,
                metadata: { historical: true, passive: true }
            }];
            this.error = null;
            return result;
        }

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
                .aih-debug-controls{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:0 0 14px}.aih-debug-button{cursor:pointer;padding:8px 13px;border:1px solid rgba(128,128,128,.4);border-radius:7px;background:rgba(128,128,128,.06);color:inherit}.aih-debug-button:disabled{opacity:.5;cursor:wait}
                @media(max-width:520px){.aih-report-row{grid-template-columns:1fr auto}.aih-report-detail{grid-column:1/-1;grid-row:2}.aih-report-context{grid-template-columns:1fr}}
            `;
            root.appendChild(style);

            const controls = this.createElement("div", "aih-debug-controls");
            const deepButton = this.createElement("button", "aih-debug-button", "Deep Analyze");
            deepButton.type = "button";
            deepButton.dataset.debugCommand = "deep-analyze";
            deepButton.disabled = this.operationBusy;
            deepButton.addEventListener("click", () => this.executeCommand("deep-analyze"));
            const clearButton = this.createElement("button", "aih-debug-button", "Clear Data");
            clearButton.type = "button";
            clearButton.dataset.debugCommand = "clear-data";
            clearButton.disabled = this.operationBusy;
            clearButton.addEventListener("click", () => {
                if (window.confirm("Clear all saved DebugMode findings for this domain?")) {
                    this.executeCommand("clear-data");
                }
            });
            controls.append(deepButton, clearButton);
            const operationStatus = this.createElement("div", "aih-report-sub", this.operationStatus);
            operationStatus.dataset.debugOperationStatus = "true";
            controls.appendChild(operationStatus);
            root.appendChild(controls);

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
            this.root = root;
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

        getMetadata() {
            return DebugModeInspector_Viewer.getMetadata();
        }

        destroy() {
            window.removeEventListener("aih:debug-findings-change", this.onFindingsChanged);
            window.removeEventListener("aih:debugmode:operation", this.onOperation);
            this.provider = null;
            this.root = null;
        }
    }

    Framework.register(DebugModeInspector_Viewer.id, DebugModeInspector_Viewer);
})(Framework);
