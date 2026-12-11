(function (Framework) {
    "use strict";

    const ns = globalThis.AnonymousInspectorSensitiveData =
        globalThis.AnonymousInspectorSensitiveData || {};
    ns.instances = ns.instances || new Map();

    class SensitiveData_Scanner extends Framework.BaseModule {
        static id = "SensitiveData_Scanner";
        static showInMenu = false;
        static title = "Sensitive Data Scanner";
        static autoInitialize = true;
        static initializeOnStartup = true;
        static keepAliveAfterScan = true;
        static scanPolicy = { scope: "origin-root", defaultTTL: "always" };

        constructor() {
            super();
            this.findingsByPage = new Map();
            this.maxFindings = 2000;
            this.maxTextLength = 4 * 1024 * 1024;
            this.unsubscribeContent = null;
            this.monitorStartPromise = null;
            this.restorePromise = null;
            this.persistPromise = Promise.resolve();
            this.running = false;
            this.storageKey = "sensitive-findings:" + location.origin;
            this.resourceEvents = 0;
            this.analyzedCharacters = 0;
            this.pageObserver = null;
            this.pageScanTimer = null;
            this.lastPageSnapshot = "";
            this.lastPageUrl = "";
            this.pageScanCount = 0;
            this.onPageInput = () => this.scheduleCurrentPageInspection();
        }

        render() { return null; }

        async init() {
            await this.ensureFindingsRestored();
            await this.startMonitoring();
            this.available = true;
        }

        async ensureFindingsRestored() {
            if (!this.restorePromise) {
                this.restorePromise = this.restoreFindings();
            }
            return this.restorePromise;
        }

        async startMonitoring() {
            if (this.running) return true;
            if (this.monitorStartPromise) return this.monitorStartPromise;

            this.monitorStartPromise = (async () => {
                // Current-page inspection is independent of ResourceScanner.
                this.running = true;
                this.startCurrentPageMonitoring();

                const resourceScanner = Framework.ResourceScanner;
                if (!resourceScanner || typeof resourceScanner.on !== "function") {
                    console.warn("[SensitiveDataInspector] ResourceScanner channel is unavailable; CurrentPage monitoring remains active.");
                    this.notifyViewer();
                    return true;
                }

                try {
                    const unsubscribe = await resourceScanner.on("resource:content", event => {
                        const data = event?.data || {};
                        this.resourceEvents++;
                        const before = this.getFindingCount();
                        const changed = this.inspectResourceContent(data);
                        if (this.resourceEvents <= 10 || this.resourceEvents % 25 === 0 || changed) {
                            console.info("[SensitiveDataInspector] Resource content received.", {
                                resourceEvents: this.resourceEvents,
                                url: data.url,
                                source: data.source || null,
                                contentType: data.contentType || null,
                                contentLength: data.content?.length || 0,
                                truncated: data.truncated === true,
                                newFindings: this.getFindingCount() - before
                            });
                        }
                    });
                    if (typeof unsubscribe === "function") {
                        this.unsubscribeContent = unsubscribe;
                        console.info("[SensitiveDataInspector] Attached to ResourceScanner resource:content channel.");
                    } else {
                        console.warn("[SensitiveDataInspector] ResourceScanner returned no unsubscribe function.");
                    }
                } catch (error) {
                    // Failure of the shared resource channel must never stop
                    // inspection of the currently displayed document.
                    console.warn("[SensitiveDataInspector] ResourceScanner attachment failed; CurrentPage monitoring remains active.", error);
                }

                this.notifyViewer();
                return true;
            })();

            try {
                return await this.monitorStartPromise;
            } finally {
                this.monitorStartPromise = null;
            }
        }

        startCurrentPageMonitoring() {
            if (!this.running || this.pageObserver) return;
            const root = document.documentElement || document.body;
            if (root && typeof MutationObserver !== "undefined") {
                this.pageObserver = new MutationObserver(() => this.scheduleCurrentPageInspection());
                this.pageObserver.observe(root, {
                    subtree: true,
                    childList: true,
                    characterData: true,
                    attributes: true,
                    attributeFilter: ["value", "content", "data"]
                });
            }
            document.addEventListener("input", this.onPageInput, true);
            document.addEventListener("change", this.onPageInput, true);
            this.inspectCurrentPage();
            console.info("[SensitiveDataInspector] CurrentPage watcher started.");
        }

        getCurrentPageContent() {
            const type = String(document.contentType || "").toLowerCase();
            const isHtml = /html/i.test(type) || Boolean(document.documentElement?.querySelector);
            let content = "";
            if (isHtml) {
                content = document.documentElement?.outerHTML || document.body?.innerText || "";
                // Live form values are not necessarily reflected in outerHTML.
                const liveValues = [];
                for (const element of document.querySelectorAll("input,textarea,select")) {
                    const value = String(element.value || "");
                    if (value) liveValues.push(
                        "[form-value name=" + (element.name || element.id || element.type || element.tagName) + "] " + value
                    );
                }
                if (liveValues.length) content += "\n" + liveValues.join("\n");
            } else {
                content = document.body?.innerText || document.body?.textContent ||
                    document.documentElement?.innerText || document.documentElement?.textContent || "";
            }
            return content.slice(0, this.maxTextLength);
        }

        inspectCurrentPage() {
            if (!this.running) return false;
            const content = this.getCurrentPageContent();
            const pageUrl = location.href;
            if (!content || (pageUrl === this.lastPageUrl && content === this.lastPageSnapshot)) return false;
            this.lastPageSnapshot = content;
            this.lastPageUrl = pageUrl;
            this.pageScanCount++;
            const changed = this.inspectContent({
                url: pageUrl,
                source: "CurrentPage",
                contentType: document.contentType || "text/html",
                content,
                truncated: content.length >= this.maxTextLength
            });
            if (this.pageScanCount <= 3 || changed) {
                console.info("[SensitiveDataInspector] CurrentPage inspected.", {
                    url: location.href,
                    contentType: document.contentType || null,
                    contentLength: content.length,
                    pageScanCount: this.pageScanCount,
                    detectorCount: this.lastDetectorStats?.detectorCount || 0,
                    detectorIds: this.lastDetectorStats?.detectorIds || [],
                    detectorErrors: this.lastDetectorStats?.errors || [],
                    newFindings: changed
                });
            }
            return changed;
        }

        scanPage() {
            this.lastPageSnapshot = "";
            return this.inspectCurrentPage();
        }

        scheduleCurrentPageInspection() {
            if (!this.running || this.pageScanTimer !== null) return;
            this.pageScanTimer = setTimeout(() => {
                this.pageScanTimer = null;
                this.inspectCurrentPage();
            }, 350);
        }

                stopMonitoring() {
            this.running = false;
            if (typeof this.unsubscribeContent === "function") {
                this.unsubscribeContent();
                this.unsubscribeContent = null;
            }
            if (this.pageObserver) {
                this.pageObserver.disconnect();
                this.pageObserver = null;
            }
            document.removeEventListener("input", this.onPageInput, true);
            document.removeEventListener("change", this.onPageInput, true);
            if (this.pageScanTimer !== null) {
                clearTimeout(this.pageScanTimer);
                this.pageScanTimer = null;
            }
            this.lastPageSnapshot = "";
            this.lastPageUrl = "";
            this.notifyViewer();
        }

        onNavigation() {
            // Findings are keyed by the actual resource URL, not by the
            // currently displayed document. The passive listener stays active.
        }

        isTextContent(contentType, url, content) {
            const type = String(contentType || "").toLowerCase();
            const path = String(url || "").split(/[?#]/, 1)[0].toLowerCase();

            if (/(?:text\/css|image\/|audio\/|video\/|font\/|application\/octet-stream)/i.test(type)) {
                return false;
            }
            if (/\.(?:png|jpe?g|gif|webp|ico|woff2?|ttf|otf|eot|mp[34]|pdf|zip|gz|wasm)$/i.test(path)) {
                return false;
            }
            if (type && !/(?:text\/|json|javascript|ecmascript|xml|html|x-www-form-urlencoded|graphql)/i.test(type)) {
                return false;
            }
            if (!type && /[\u0000-\u0008\u000E-\u001F]/.test(content.slice(0, 2048))) {
                return false;
            }
            return true;
        }

        runDetectors(content, emit, context) {
            const detectors = ns.detectors instanceof Map ? [...ns.detectors.entries()] : [];
            const detectorIds = [];
            const errors = [];
            for (const [detectorId, detector] of detectors) {
                if (!detector || typeof detector.detect !== "function") continue;
                detectorIds.push(detectorId);
                try {
                    detector.detect(content, emit, context);
                } catch (error) {
                    errors.push(detectorId);
                    console.warn("[SensitiveDataInspector] Detector failed:", detectorId, error);
                }
            }
            return {
                detectorCount: detectorIds.length,
                detectorIds,
                errors
            };
        }

        isPlaceholder(value) {
            const text = String(value || "").trim();
            return !text ||
                /^(?:true|false|null|undefined|none|example|sample|changeme|change_me|placeholder|your[_ -].*|<.*>|[*]{2,}|x+)$/i.test(text) ||
                /^(?:password|secret|token|api[_ -]?key)$/i.test(text);
        }

        getLocation(content, offset) {
            const before = content.slice(0, Math.max(0, offset));
            const line = (before.match(/\n/g) || []).length + 1;
            const lastBreak = before.lastIndexOf("\n");
            return { line, column: offset - lastBreak };
        }

        addFinding(resourceUrl, findingMap, finding) {
            const key = finding.type + "\0" + finding.value;
            if (findingMap.has(key)) return false;
            findingMap.set(key, finding);
            while (this.getFindingCount() > this.maxFindings) {
                const firstPage = this.findingsByPage.keys().next().value;
                if (!firstPage) break;
                const firstMap = this.findingsByPage.get(firstPage);
                const firstKey = firstMap?.keys().next().value;
                if (firstKey !== undefined) firstMap.delete(firstKey);
                if (!firstMap?.size) this.findingsByPage.delete(firstPage);
            }
            return true;
        }

        getFindingCount() {
            let count = 0;
            for (const records of this.findingsByPage.values()) count += records.size;
            return count;
        }

        inspectResourceContent(data) {
            return this.inspectContent(data);
        }

        inspectContent(data) {
            if (!this.running || typeof data?.url !== "string" || typeof data.content !== "string") return false;

            let resourceUrl;
            try {
                const parsed = new URL(data.url, location.href);
                if (!["http:", "https:"].includes(parsed.protocol)) return false;
                parsed.hash = "";
                resourceUrl = parsed.href;
            } catch {
                return false;
            }

            const rawContent = data.content;
            if (!rawContent || !this.isTextContent(data.contentType, resourceUrl, rawContent)) return false;

            const content = rawContent.slice(0, this.maxTextLength);
            const source = String(data.source || "Internal ResourceScanner");
            const contentType = String(data.contentType || "");
            let findings = this.findingsByPage.get(resourceUrl);
            if (!findings) {
                findings = new Map();
                this.findingsByPage.set(resourceUrl, findings);
            }

            this.analyzedCharacters += content.length;
            let changed = false;

            const emit = (type, category, confidence, value, offset, matchLength) => {
                value = String(value || "");
                if (value.length < 6 || value.length > 32768 || this.isPlaceholder(value)) return;
                const position = this.getLocation(content, offset);
                const contextStart = Math.max(0, offset - 120);
                const contextEnd = Math.min(content.length, offset + matchLength + 120);
                const excerpt = content.slice(contextStart, contextEnd)
                    .replace(value, "[SENSITIVE VALUE]")
                    .replace(/\\s+/g, " ")
                    .trim();
                const finding = {
                    type: category + " / " + type,
                    category, confidence, source, resourceUrl, contentType, value, excerpt,
                    line: position.line, column: position.column, offset,
                    truncated: data.truncated === true || rawContent.length > content.length,
                    foundAt: new Date().toISOString()
                };
                changed = this.addFinding(resourceUrl, findings, finding) || changed;
            };

            const detectorStats = this.runDetectors(content, emit, {
                url: resourceUrl,
                source,
                contentType
            });
            this.lastDetectorStats = detectorStats;
            if (detectorStats.detectorCount === 0) {
                console.error("[SensitiveDataInspector] No detectors are registered; content was received but not analyzed.", {
                    source,
                    url: resourceUrl,
                    contentLength: content.length
                });
            }

            if (changed) {
                this.persistFindings();
                this.notifyViewer();
            }
            return changed;
        }

                async restoreFindings() {
            try {
                const stored = await Framework.Storage.getMetadata(this.storageKey);
                if (!stored?.encrypted) return;
                const data = await Framework.Crypto.decrypt(stored.encrypted);
                if (!data || data.version !== 1 || data.origin !== location.origin || !Array.isArray(data.pages)) return;

                this.findingsByPage.clear();
                for (const page of data.pages) {
                    if (typeof page?.url !== "string" || !Array.isArray(page.findings)) continue;
                    const records = new Map();
                    for (const item of page.findings.slice(0, this.maxFindings)) {
                        if (!item || typeof item.type !== "string" || typeof item.value !== "string") continue;
                        records.set(item.type + "\0" + item.value, item);
                    }
                    if (records.size) this.findingsByPage.set(page.url, records);
                }
            } catch (error) {
                console.warn("[SensitiveDataInspector] Stored findings could not be restored:", error);
            }
        }

        persistFindings() {
            const snapshot = {
                version: 1,
                origin: location.origin,
                updatedAt: new Date().toISOString(),
                pages: [...this.findingsByPage.entries()].map(([url, records]) => ({
                    url,
                    findings: [...records.values()]
                }))
            };
            this.persistPromise = this.persistPromise
                .catch(() => {})
                .then(async () => {
                    const encrypted = await Framework.Crypto.encrypt(snapshot);
                    await Framework.Storage.saveMetadata(this.storageKey, {
                        version: 1,
                        encrypted,
                        updatedAt: snapshot.updatedAt
                    });
                })
                .catch(error => console.error("[SensitiveDataInspector] Finding persistence failed:", error));
            return this.persistPromise;
        }

        notifyViewer() {
            window.dispatchEvent(new CustomEvent("aih:sensitive-findings-change", {
                detail: {
                    origin: location.origin,
                    running: this.running,
                    resourceEvents: this.resourceEvents,
                    pageScanCount: this.pageScanCount,
                    findingCount: this.getFindingCount()
                }
            }));
        }

        getResult(context = {}) {
            return {
                directoryUrl: context.directoryUrl || context.scope || location.origin + "/",
                page: location.href,
                scannedAt: new Date().toISOString(),
                monitoring: this.running,
                resourceEvents: this.resourceEvents,
                analyzedCharacters: this.analyzedCharacters,
                pages: [...this.findingsByPage.entries()].map(([url, records]) => ({
                    url,
                    findings: [...records.values()]
                }))
            };
        }

        async scan(context = {}) {
            // Passive observer only: wait until the shared fetch-content event
            // listener is genuinely attached before the scanner queue advances.
            await this.ensureFindingsRestored();
            await this.startMonitoring();
            await this.persistPromise.catch(() => {});
            const result = this.getResult(context);
            this.available = true;
            result.monitoring = this.running;
            result.monitoringStatus = this.running ? "listening" : "stopped";
            result.message = "Monitoring CurrentPage changes and listening to the shared ResourceScanner content channel. No independent network requests are issued.";
            return result;
        }

        async resetForRefresh() {
            await this.persistPromise.catch(() => {});
            this.findingsByPage.clear();
            this.resourceEvents = 0;
            this.analyzedCharacters = 0;
            this.lastPageSnapshot = "";
            this.lastPageUrl = "";
            await Framework.Storage.deleteMetadata(this.storageKey);
            this.notifyViewer();
            return true;
        }

        async clearFindings() {
            await this.resetForRefresh();
            return true;
        }

        destroy() {
            this.stopMonitoring();
            this.persistFindings();
            this.findingsByPage.clear();
        }
    }

    const originalInit = SensitiveData_Scanner.prototype.init;
    SensitiveData_Scanner.prototype.init = async function (...args) {
        ns.instances.set(location.origin, this);
        return originalInit.apply(this, args);
    };

    const originalDestroy = SensitiveData_Scanner.prototype.destroy;
    SensitiveData_Scanner.prototype.destroy = function (...args) {
        const result = originalDestroy.apply(this, args);
        if (ns.instances.get(location.origin) === this) ns.instances.delete(location.origin);
        return result;
    };

    ns.Scanner = SensitiveData_Scanner;
    Framework.register(SensitiveData_Scanner.id, SensitiveData_Scanner);
})(Framework);
