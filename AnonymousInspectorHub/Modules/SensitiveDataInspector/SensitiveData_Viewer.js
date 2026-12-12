(function(Framework){"use strict";const ns=globalThis.AnonymousInspectorSensitiveData=globalThis.AnonymousInspectorSensitiveData||{};class SensitiveData_Viewer extends Framework.BaseModule{static id="SensitiveData_Viewer";static alwaysVisible=true;static title="Sensitive Data Inspector";static providerId="SensitiveData_Provider";static resourceScope="global";constructor(...a){super(...a);this.scanner=ns.instances?.get(location.origin)||null;this.findingsByPage=new Map();this.panelRoot=null;this.onFindingsChanged=e=>{if(e.detail?.origin!==location.origin)return;this.scanner=ns.instances?.get(location.origin)||this.scanner;this.refreshPanel();};window.addEventListener("aih:sensitive-findings-change",this.onFindingsChanged);}async init(context={}){const result=context?.result?.data||context?.result||null;if(result&&Array.isArray(result.pages))this.restoreResult(result);this.scanner=ns.instances?.get(location.origin)||this.scanner;if(!this.scanner){try{const [dataRows,sourceRows]=await Promise.all([Framework.Data.SensitiveData.getAll(),Framework.Data.SensitiveDataSources.getAll()]);const byId=new Map((dataRows||[]).map(x=>[x.Id,x]));this.findingsByPage.clear();for(const src of sourceRows||[]){if(!this.isCurrentSiteSource(src))continue;const item=byId.get(src.SensitiveDataId);if(!item)continue;const url=src.Url||"unknown://source";let records=this.findingsByPage.get(url);if(!records)this.findingsByPage.set(url,records=new Map());records.set(item.Key+"\\0"+item.Value,{type:item.Key,value:item.Value,source:src.SourceType||"Unknown"});}}catch(error){console.warn("[SensitiveDataInspector] Viewer database load failed:",error);}}this.available=true;}isCurrentSiteSource(source){const current=String(location.hostname||"").toLowerCase().replace(/\\.$/,"");const recorded=String(source?.Site||"").trim().toLowerCase().replace(/\\.$/,"");if(recorded)return recorded===current;try{return new URL(source?.Url).hostname.toLowerCase().replace(/\\.$/,"")===current;}catch{return false;}}isCurrentSiteUrl(value){try{return new URL(value,location.href).hostname.toLowerCase().replace(/\\.$/,"")===String(location.hostname||"").toLowerCase().replace(/\\.$/,"");}catch{return false;}}restoreResult(data){if(!Array.isArray(data?.pages))return false;this.findingsByPage.clear();for(const page of data.pages){if(typeof page?.url!=="string"||!this.isCurrentSiteUrl(page.url)||!Array.isArray(page.findings))continue;const records=new Map();for(const item of page.findings){if(!item||typeof item.type!=="string"||typeof item.value!=="string")continue;records.set(item.type+"\\0"+item.value,item);}if(records.size)this.findingsByPage.set(page.url,records);}this.available=this.findingsByPage.size>0;return true;}get pages(){return this.scanner?.findingsByPage?.size?this.scanner.findingsByPage:this.findingsByPage;}get running(){return Boolean(this.scanner?.running);}stopMonitoring(){this.scanner?.stopMonitoring();}startMonitoring(){this.scanner?.startMonitoring();}maskValue(value){if(value.length<=12)return"•".repeat(value.length);return value.slice(0,4)+"•".repeat(Math.min(24,value.length-8))+value.slice(-4);}
        render() {
            // Render inside Shadow DOM so host-page styles (including
            // global color, button, font and background rules) cannot leak in.
            const root = document.createElement("section");
            root.id = "aih-sensitive-inspector";
            root.style.cssText = [
                "all:initial",
                "display:block",
                "color-scheme:dark",
                "background:#111827",
                "color:#e5e7eb",
                "font:13px/1.5 Arial,sans-serif",
                "max-height:70vh",
                "overflow:auto",
                "contain:content",
                "isolation:isolate"
            ].join(";");
            const shadow = root.attachShadow({ mode: "open" });
            const style = document.createElement("style");
            style.textContent = `
                :host {
                    all: initial !important;
                    display: block !important;
                    color-scheme: dark !important;
                    background: #111827 !important;
                    color: #e5e7eb !important;
                    font: 13px/1.5 Arial, sans-serif !important;
                    max-height: 70vh !important;
                    overflow: auto !important;
                    contain: content !important;
                    isolation: isolate !important;
                }
                *, *::before, *::after {
                    box-sizing: border-box !important;
                    font-family: Arial, sans-serif !important;
                    color: #e5e7eb !important;
                    text-shadow: none !important;
                }
                button {
                    appearance: none !important;
                    background: #374151 !important;
                    color: #ffffff !important;
                    border: 1px solid #6b7280 !important;
                    border-radius: 5px !important;
                    padding: 6px 10px !important;
                    font: 13px/1.4 Arial, sans-serif !important;
                    cursor: pointer !important;
                }
                button:hover { background: #4b5563 !important; }
                button:focus-visible {
                    outline: 2px solid #60a5fa !important;
                    outline-offset: 2px !important;
                }
                details, summary, p, div, span, code {
                    color: #e5e7eb !important;
                }
                details {
                    background: #1f2937 !important;
                    border: 1px solid #4b5563 !important;
                    border-radius: 5px !important;
                    padding: 8px !important;
                    margin: 8px !important;
                }
                summary { cursor: pointer !important; }
                code {
                    display: block !important;
                    background: #030712 !important;
                    border: 1px solid #374151 !important;
                    border-radius: 4px !important;
                    padding: 8px !important;
                    margin-top: 6px !important;
                    white-space: pre-wrap !important;
                    overflow-wrap: anywhere !important;
                }
            `;
            shadow.appendChild(style);
            const panel = document.createElement("div");
            panel.style.cssText = "display:block!important;background:#111827!important;color:#e5e7eb!important;padding:8px!important;font:13px/1.5 Arial,sans-serif!important;";
            shadow.appendChild(panel);
            const header = Framework.createElement("div", {
                style: "display:flex;align-items:center;gap:10px;position:sticky;top:0;background:#181818;padding:10px;z-index:2"
            });
            const state = Framework.createElement("span");
            state.textContent = Boolean(this.scanner?.running) ? "Monitoring current page" : "Monitoring paused";
            const toggle = Framework.createElement("button", {
                type: "button",
                textContent: Boolean(this.scanner?.running) ? "Stop monitoring" : "Resume monitoring"
            });
            toggle.addEventListener("click", () => {
                if (Boolean(this.scanner?.running)) this.scanner?.stopMonitoring();
                else this.scanner?.startMonitoring();
                state.textContent = Boolean(this.scanner?.running) ? "Monitoring current page" : "Monitoring paused";
                toggle.textContent = Boolean(this.scanner?.running) ? "Stop monitoring" : "Resume monitoring";
                this.refreshPanel();
            });
            const clear = Framework.createElement("button", {
                type: "button",
                textContent: "Clear results"
            });
            clear.addEventListener("click", async () => {
                if (this.scanner?.clearFindings) await this.scanner.clearFindings();
                else this.pages.clear();
                this.refreshPanel();
                if (Boolean(this.scanner?.running)) this.scanner?.scanPage();
            });
            header.append(state, toggle, clear);
            panel.appendChild(header);

            const total = [...this.pages.values()]
                .reduce((sum, records) => sum + records.size, 0);
            const summary = Framework.createElement("p", {
                textContent: total
                    ? total + " sensitive finding(s). Values are hidden until clicked."
                    : "No matching secrets or credentials found on this page yet."
            });
            summary.style.padding = "0 10px";
            panel.appendChild(summary);

            const gitUrls = [];
            for (const [pageUrl, records] of this.pages.entries()) {
                for (const finding of records.values()) {
                    if (finding.Key === "GitUrl" || finding.type === "Git Repositories / GitUrl") gitUrls.push({ ...finding, pageUrl });
                }
            }
            const gitSection = Framework.createElement("details", { open: true });
            gitSection.style.cssText = "margin:8px;border:1px solid #2563eb;border-radius:5px;padding:8px;overflow-wrap:anywhere";
            gitSection.appendChild(Framework.createElement("summary", { textContent: "GitUrl · " + gitUrls.length + " URL(s) saved" }));
            if (!gitUrls.length) gitSection.appendChild(Framework.createElement("p", { textContent: "No Git repository URLs found in configuration data." }));
            for (const finding of gitUrls) {
                const row = Framework.createElement("div", { style: "padding:9px;margin:8px 0;background:#202020;border-radius:4px" });
                row.appendChild(Framework.createElement("div", { textContent: (finding.source || "Unknown source") + " · " + finding.pageUrl }));
                const value = Framework.createElement("code", { textContent: this.maskValue(finding.value) });
                const reveal = Framework.createElement("button", { type: "button", textContent: "Reveal" });
                reveal.addEventListener("click", () => {
                    const showing = reveal.textContent === "Hide";
                    value.textContent = showing ? this.maskValue(finding.value) : finding.value;
                    reveal.textContent = showing ? "Reveal" : "Hide";
                });
                row.append(value, reveal);
                gitSection.appendChild(row);
            }
            panel.appendChild(gitSection);

            for (const [pageUrl, records] of [...this.pages.entries()].reverse()) {
                const group = Framework.createElement("details", {
                    open: pageUrl === location.href
                });
                group.style.cssText = "margin:8px;border:1px solid #444;border-radius:5px;padding:8px;overflow-wrap:anywhere";
                const title = Framework.createElement("summary", {
                    textContent: pageUrl + " · " + records.size + " finding(s)"
                });
                group.appendChild(title);

                for (const finding of records.values()) {
                    const row = Framework.createElement("div", {
                        style: "padding:9px;margin:8px 0;background:#202020;border-radius:4px"
                    });
                    const meta = Framework.createElement("div", {
                        textContent: finding.type + " · " + finding.source
                    });
                    const value = Framework.createElement("code", {
                        textContent: this.maskValue(finding.value),
                        style: "display:block;margin-top:6px;white-space:pre-wrap;overflow-wrap:anywhere"
                    });
                    const reveal = Framework.createElement("button", {
                        type: "button",
                        textContent: "Reveal"
                    });
                    reveal.style.marginTop = "6px";
                    reveal.addEventListener("click", () => {
                        const showing = reveal.textContent === "Hide";
                        value.textContent = showing
                            ? this.maskValue(finding.value)
                            : finding.value;
                        reveal.textContent = showing ? "Reveal" : "Hide";
                    });
                    row.append(meta, value, reveal);
                    group.appendChild(row);
                }
                panel.appendChild(group);
            }
            this.panelRoot = root;
            return root;
        }
refreshPanel(){if(!this.panelRoot?.isConnected)return;const fresh=this.render();this.panelRoot.replaceWith(fresh);this.panelRoot=fresh;}destroy(){window.removeEventListener("aih:sensitive-findings-change",this.onFindingsChanged);this.panelRoot=null;this.scanner=null;}}ns.Viewer=SensitiveData_Viewer;Framework.register(SensitiveData_Viewer.id,SensitiveData_Viewer);})(Framework);