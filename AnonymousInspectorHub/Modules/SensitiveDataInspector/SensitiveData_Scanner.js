(function(Framework){"use strict";const ns=globalThis.AnonymousInspectorSensitiveData=globalThis.AnonymousInspectorSensitiveData||{};ns.instances=ns.instances||new Map();class SensitiveData_Scanner extends Framework.BaseModule{static id="SensitiveData_Scanner";static showInMenu=false;static title="Sensitive Data Scanner";static autoInitialize=true;static keepAliveAfterScan=true;static scanPolicy={scope:"origin-root",defaultTTL:"always"};render(){return null;}onNavigation=()=>this.scheduleScan();        constructor() {
            super();
            this.findingsByPage = new Map();
            this.observer = null;
            this.scanTimer = null;
            this.running = false;
            this.maxFindings = 500;
            this.maxTextLength = 2 * 1024 * 1024;
            this.unsubscribeContent = null;
            this.persistPromise = Promise.resolve();
            this.storageKey = "sensitive-findings:" + location.origin;
        }

        async init() {
            this.available = true;
            await this.restoreFindings();

            this.unsubscribeContent = await Framework.ResourceScanner?.on?.(
                "resource:content",
                event => {
                    if (!this.running) return;
                    const data = event?.data || {};
                    this.inspectResourceContent(data);
                }
            ) || null;

            this.running = true;
            this.scanPage();
            this.observer = new MutationObserver(records => {
                const pageChanged = records.some(record => {
                    if (record.type === "characterData") {
                        return !record.target.parentElement?.closest(
                            "#aih-sensitive-inspector"
                        );
                    }
                    return [...record.addedNodes, ...record.removedNodes].some(node =>
                        !(node.nodeType === Node.ELEMENT_NODE &&
                            (node.matches("#aih-sensitive-inspector") ||
                                node.querySelector("#aih-sensitive-inspector")))
                    );
                });
                if (pageChanged) {
                    this.scheduleScan();
                }
            });
            this.observer.observe(document.documentElement, {
                subtree: true,
                childList: true,
                characterData: true
            });
            window.addEventListener("popstate", this.onNavigation);
            window.addEventListener("hashchange", this.onNavigation);
        }

        scheduleScan() {
            if (!this.running) return;
            clearTimeout(this.scanTimer);
            this.scanTimer = setTimeout(() => this.scanPage(), 700);
        }

        scanPage() {
            if (!this.running || !document.documentElement) return;
            const pageUrl = location.href;
            let pageFindings = this.findingsByPage.get(pageUrl);
            if (!pageFindings) {
                pageFindings = new Map();
                this.findingsByPage.set(pageUrl, pageFindings);
            }

            const walker = document.createTreeWalker(
                document.documentElement,
                NodeFilter.SHOW_TEXT | NodeFilter.SHOW_COMMENT
            );
            let node;
            let scanned = 0;
            while ((node = walker.nextNode()) && scanned < this.maxTextLength) {
                if (node.parentElement?.closest("#aih-sensitive-inspector")) continue;
                const content = String(node.nodeValue || "");
                if (!content.trim()) continue;
                scanned += content.length;
                const source = node.nodeType === Node.COMMENT_NODE
                    ? "HTML comment"
                    : node.parentElement?.tagName === "SCRIPT"
                        ? "Inline script"
                        : node.parentElement?.tagName === "STYLE"
                            ? "Inline style"
                            : "Page text";
                if (this.inspectText(content, source, pageFindings)) {
                    this.persistFindings();
                }
                if (pageFindings.size >= this.maxFindings) break;
            }
            this.notifyViewer();
        }

        async restoreFindings() {
            try {
                const stored = await Framework.Storage.getMetadata(this.storageKey);
                if (!stored?.encrypted) return;

                const data = await Framework.Crypto.decrypt(stored.encrypted);
                if (
                    !data ||
                    data.version !== 1 ||
                    data.origin !== location.origin ||
                    !Array.isArray(data.pages)
                ) return;

                this.findingsByPage.clear();
                let removedLegacyFalsePositives = false;
                for (const page of data.pages) {
                    if (
                        typeof page?.url !== "string" ||
                        !Array.isArray(page.findings)
                    ) continue;

                    const findings = new Map();
                    for (const item of page.findings.slice(0, this.maxFindings)) {
                        if (
                            !item ||
                            typeof item.value !== "string" ||
                            typeof item.type !== "string"
                        ) continue;
                        // Purge legacy false-positive credential fragments
                        // when restoring previously persisted findings.
                        if (
                            item.type === "Credential assignment" &&
                            !this.isPlausibleCredentialValue(item.value)
                        ) {
                            removedLegacyFalsePositives = true;
                            continue;
                        }
                        findings.set(item.type + "\0" + item.value, item);
                    }
                    if (findings.size) this.findingsByPage.set(page.url, findings);
                }

                // Persist the cleaned snapshot so rejected legacy entries do
                // not reappear on the next page load.
                if (removedLegacyFalsePositives) await this.persistFindings();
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
                .catch(error => {
                    console.error("[SensitiveDataInspector] Finding persistence failed:", error);
                });

            return this.persistPromise;
        }

        inspectResourceContent(data) {
            if (
                !this.running ||
                typeof data?.url !== "string" ||
                typeof data.content !== "string"
            ) return;

            const contentType = String(data.contentType || "").toLowerCase();
            let resourcePath = "";
            try {
                resourcePath = new URL(data.url).pathname.toLowerCase();
            } catch {
                return;
            }

            // Stylesheets contain ordinary declarations such as
            // ::before { content: "..."; } and are not credential stores.
            if (
                /(?:text\/css|stylesheet)/i.test(contentType) ||
                /\.css$/i.test(resourcePath)
            ) return;

            if (
                contentType &&
                !/(?:text\/|json|javascript|xml|html|x-www-form-urlencoded)/i.test(contentType)
            ) return;

            const url = data.url;
            let findings = this.findingsByPage.get(url);
            if (!findings) {
                findings = new Map();
                this.findingsByPage.set(url, findings);
            }

            const content = data.content.slice(0, this.maxTextLength);
            if (this.inspectText(content, data.source || "Managed resource", findings)) {
                this.persistFindings();
                this.notifyViewer();
            }
        }

        isPlausibleCredentialValue(value) {
            if (typeof value !== "string") return false;
            const candidate = value.trim();

            // Reject CSS/JS fragments, markup, URLs, placeholders and
            // low-information words that are not usable credentials.
            if (
                candidate.length < 12 ||
                candidate.length > 512 ||
                /[{}<>()[\]\\;:,]/.test(candidate) ||
                /^(?:true|false|null|undefined|none|content|inherit|initial|unset|auto|before|after|example|changeme|placeholder|password|secret)$/i.test(candidate) ||
                /^(?:https?:|data:|var\(|url\()/i.test(candidate)
            ) return false;

            const hasLetter = /[A-Za-z]/.test(candidate);
            const hasDigit = /\d/.test(candidate);
            return hasLetter && hasDigit;
        }

        inspectText(text, source, findings) {
            let changed = false;
            const rules = [
                { type: "Private key", regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----[\s\S]{20,4096}?-----END (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g },
                { type: "GitHub token", regex: /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g },
                { type: "AWS access key", regex: /\bAKIA[0-9A-Z]{16}\b/g },
                { type: "Slack token", regex: /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/g },
                { type: "Stripe secret key", regex: /\b(?:sk_live|rk_live)_[A-Za-z0-9]{16,}\b/g },
                { type: "JWT", regex: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g },
                { type: "Credential assignment", regex: /\b(?:password|passwd|secret|client_secret|api[_-]?key|access[_-]?token|auth[_-]?token)\b\s*[:=]\s*["']?([^\s"'<>;,]{8,})/gi, group: 1 }
            ];

            for (const rule of rules) {
                rule.regex.lastIndex = 0;
                let match;
                while ((match = rule.regex.exec(text)) !== null) {
                    const value = match[rule.group || 0];
                    if (!value || value.length < 8 || value.length > 8192) continue;

                    if (
                        rule.type === "Credential assignment" &&
                        !this.isPlausibleCredentialValue(value)
                    ) continue;

                    const key = rule.type + "\0" + value;
                    if (!findings.has(key)) {
                        findings.set(key, {
                            type: rule.type,
                            source,
                            value,
                            foundAt: new Date().toISOString()
                        });
                        changed = true;
                    }
                    if (!match[0].length) rule.regex.lastIndex++;
                }
            }

            return changed;
        }

        async resetForRefresh() {
            // Drain pending writes first so an older snapshot cannot be
            // recreated after its metadata key has been deleted.
            await this.persistPromise.catch(() => {});
            this.findingsByPage.clear();
            await Framework.Storage.deleteMetadata(this.storageKey);

            if (this.running) {
                this.scanPage();
            } else {
                this.notifyViewer();
            }

            await this.persistPromise.catch(() => {});
            return true;
        }

        startMonitoring() {
            if (this.running) return;
            this.running = true;
            this.scanPage();
            this.observer?.observe(document.documentElement, {
                subtree: true,
                childList: true,
                characterData: true
            });
        }

        stopMonitoring() {
            this.running = false;
            clearTimeout(this.scanTimer);
            this.observer?.disconnect();
        }

        destroy() {
            this.stopMonitoring();
            if (typeof this.unsubscribeContent === "function") {
                this.unsubscribeContent();
                this.unsubscribeContent = null;
            }
            this.persistFindings();
            window.removeEventListener("popstate", this.onNavigation);
            window.removeEventListener("hashchange", this.onNavigation);
            this.findingsByPage.clear();
        }
notifyViewer(){window.dispatchEvent(new CustomEvent("aih:sensitive-findings-change",{detail:{origin:location.origin}}));}
getResult(context={}){return{directoryUrl:context.directoryUrl||context.scope||location.origin+"/",page:location.href,scannedAt:new Date().toISOString(),pages:[...this.findingsByPage.entries()].map(([url,records])=>({url,findings:[...records.values()]}))};}
async scan(context={}){if(!this.running)await this.init();this.scanPage();await this.persistPromise.catch(()=>{});const result=this.getResult(context);this.available=result.pages.some(p=>p.findings.length>0);return result;}
async clearFindings(){await this.persistPromise.catch(()=>{});this.findingsByPage.clear();await Framework.Storage.deleteMetadata(this.storageKey);this.notifyViewer();}}
const init=SensitiveData_Scanner.prototype.init;SensitiveData_Scanner.prototype.init=async function(...a){ns.instances.set(location.origin,this);return init.apply(this,a);};const destroy=SensitiveData_Scanner.prototype.destroy;SensitiveData_Scanner.prototype.destroy=function(...a){const r=destroy.apply(this,a);if(ns.instances.get(location.origin)===this)ns.instances.delete(location.origin);return r;};ns.Scanner=SensitiveData_Scanner;Framework.register(SensitiveData_Scanner.id,SensitiveData_Scanner);})(Framework);