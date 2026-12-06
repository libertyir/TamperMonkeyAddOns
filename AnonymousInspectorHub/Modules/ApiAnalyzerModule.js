(function (Framework) {
    "use strict";

    class ApiAnalyzerModule extends Framework.BaseModule {
        static id = "ApiAnalyzerModule";
        static title = "API Analyzer";
        static description = "Monitor and inspect same-site API and network exchanges, including subdomains";
        static icon = "🔌";
        static alwaysInitialize = true;
        static menuVisibility = "dynamic";

        static async hasCachedMenuData() {
            try {
                const saved = await Framework.Storage.getMetadata(
                    "api-analyzer-network:" + location.origin
                );
                return Array.isArray(saved?.endpoints) && saved.endpoints.length > 0;
            } catch {
                return false;
            }
        }

        constructor() {
            super();
            this.available = false;
            this.monitor = null;
            this.search = "";
            this.kindFilter = "all";
            this.onMenuRefresh = () => window.dispatchEvent(new Event("aih:menu-refresh"));
            this.onRecord = () => {
                const wasAvailable = this.available;
                this.available = true;
                // Throttle UI work under high-frequency API/WebSocket traffic.
                if (!this.refreshTimer) {
                    this.refreshTimer = setTimeout(() => {
                        this.refreshTimer = null;
                        this.refreshView();
                    }, 300);
                }
                if (!wasAvailable) this.onMenuRefresh();
            };
        }

        async init() {
            this.available = false;
            const assetId = "Modules_ApiAnalyzerModule_APIAnalyzer.NetworkMonitor";
            const source = Framework.getAssetTextById(assetId);
            if (typeof source !== "string" || !source.trim()) {
                throw new Error("API Analyzer network monitor is unavailable.");
            }
            new Function("Framework", source + "\n//# sourceURL=asset://" + assetId)(Framework);

            const Monitor = globalThis.AnonymousInspectorAPIAnalyzer?.NetworkMonitor;
            if (typeof Monitor !== "function") {
                throw new Error("API Analyzer NetworkMonitor was not registered.");
            }

            this.monitor = new Monitor(Framework, this.onRecord);
            await this.monitor.initialize();
            this.available = true;
            this.refreshView();
            if (this.monitor.getEndpoints().length) this.onMenuRefresh();
        }

        shouldShowInMenu() {
            return Boolean(this.monitor && this.monitor.getEndpoints().length);
        }

        getMetadata() {
            return {
                id: ApiAnalyzerModule.id,
                title: ApiAnalyzerModule.title,
                description: ApiAnalyzerModule.description,
                icon: ApiAnalyzerModule.icon
            };
        }

        render() {
            const root = document.createElement("div");
            root.style.cssText = "padding:12px;max-height:75vh;overflow:auto;color:inherit;font:13px/1.5 Arial,sans-serif;";
            const heading = document.createElement("h2");
            heading.textContent = "API Analyzer";
            root.appendChild(heading);

            const summary = document.createElement("div");
            summary.dataset.apiSummary = "1";
            summary.textContent = this.monitor
                ? this.monitor.getRecords().length + " exchange(s) · " +
                    this.monitor.getEndpoints().length + " endpoint(s) · " + location.origin
                : "Initializing API monitor...";
            summary.style.cssText = "opacity:.75;margin:8px 0 12px;";
            root.appendChild(summary);

            const toolbar = document.createElement("div");
            toolbar.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;";
            const search = document.createElement("input");
            search.type = "search";
            search.placeholder = "Search URL, method, parameters...";
            search.value = this.search;
            search.style.cssText = "flex:1;min-width:180px;padding:7px;background:transparent;color:inherit;border:1px solid #888;border-radius:5px;";
            search.addEventListener("input", () => {
                this.search = search.value;
                this.refreshView();
            });
            const filter = document.createElement("select");
            filter.style.cssText = "padding:7px;background:transparent;color:inherit;border:1px solid #888;border-radius:5px;";
            for (const [value, label] of [["all", "All"], ["fetch", "Fetch"], ["xhr", "XHR"], ["form", "Forms"], ["websocket", "WebSocket"], ["eventsource", "EventSource"], ["beacon", "Beacon"]]) {
                const option = document.createElement("option");
                option.value = value;
                option.textContent = label;
                filter.appendChild(option);
            }
            filter.value = this.kindFilter;
            filter.addEventListener("change", () => {
                this.kindFilter = filter.value;
                this.refreshView();
            });
            toolbar.append(search, filter);
            root.appendChild(toolbar);

            const list = document.createElement("div");
            list.dataset.apiList = "1";
            root.appendChild(list);
            this.renderRows(list);
            this.rootElement = root;
            return root;
        }

        refreshView() {
            if (!this.rootElement) return;
            const list = this.rootElement.querySelector("[data-api-list]");
            if (list) this.renderRows(list);
            const summary = this.rootElement.querySelector("[data-api-summary]");
            if (summary) summary.textContent = this.monitor
                ? this.monitor.getRecords().length + " exchange(s) · " +
                    this.monitor.getEndpoints().length + " endpoint(s) · " + location.origin
                : "Initializing API monitor...";
        }

        renderRows(container) {
            container.replaceChildren();
            if (!this.monitor) {
                const loading = document.createElement("p");
                loading.textContent = "Initializing API monitor...";
                loading.style.opacity = ".7";
                container.appendChild(loading);
                return;
            }
            const records = this.monitor.getRecords().filter(record => {
                if (this.kindFilter !== "all" && record.kind !== this.kindFilter) return false;
                if (!this.search) return true;
                return (record.url + " " + record.method + " " +
                    JSON.stringify(record.query || []) + " " +
                    JSON.stringify(record.requestBody || "")).toLowerCase().includes(this.search.toLowerCase());
            });

            if (!records.length) {
                const empty = document.createElement("p");
                empty.textContent = "No matching network exchanges.";
                empty.style.opacity = ".7";
                container.appendChild(empty);
                return;
            }

            for (const record of records) {
                const card = document.createElement("details");
                card.style.cssText = "margin:8px 0;padding:9px;border:1px solid rgba(128,128,128,.35);border-radius:6px;overflow-wrap:anywhere;";
                const summary = document.createElement("summary");
                summary.style.cssText = "cursor:pointer;display:flex;gap:8px;flex-wrap:wrap;align-items:center;";
                const method = document.createElement("strong");
                method.textContent = record.method;
                const url = document.createElement("code");
                url.textContent = record.url;
                const status = document.createElement("span");
                status.textContent = record.status === null ? "Pending / unknown" : "HTTP " + record.status;
                status.style.opacity = ".7";
                summary.append(method, url, status);
                card.appendChild(summary);

                const meta = document.createElement("div");
                meta.style.cssText = "margin-top:8px;opacity:.75;";
                meta.textContent = record.kind + " · " + record.initiator + " · " + record.timestamp +
                    (record.durationMs !== null ? " · " + Math.round(record.durationMs) + " ms" : "");
                card.appendChild(meta);

                for (const [label, value] of [
                    ["Query parameters", record.query],
                    ["Request body", record.requestBody],
                    ["Request headers", record.requestHeaders],
                    ["Response type", record.responseType],
                    ["Error", record.error]
                ]) {
                    if (value === null || value === undefined || value === "" ||
                        (Array.isArray(value) && !value.length)) continue;
                    const section = document.createElement("pre");
                    section.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere;padding:7px;background:rgba(128,128,128,.08);border-radius:4px;";
                    section.textContent = label + ":\n" + (typeof value === "string" ? value : JSON.stringify(value, null, 2));
                    card.appendChild(section);
                }
                container.appendChild(card);
            }
        }

        async resetForRefresh() {
            if (this.monitor) await this.monitor.clear();
            this.refreshView();
        }

        destroy() {
            clearTimeout(this.refreshTimer);
            this.refreshTimer = null;
            this.monitor?.destroy();
            this.monitor = null;
            this.rootElement = null;
            this.available = false;
        }
    }

    Framework.register(ApiAnalyzerModule.id, ApiAnalyzerModule);
})(Framework);
