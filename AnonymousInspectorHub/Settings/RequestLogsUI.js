class RequestLogsUI extends Framework.BaseSettings {
    static get id() { return "RequestLogsUI"; }
    static get title() { return "Application & HTTP Logs"; }
    static get description() { return "Application lifecycle, scanner diagnostics and HTTP requests"; }
    static get icon() { return "≋"; }

    constructor() { super(); this.available = true; }

    render() {
        Framework.Diagnostics?.log("info", "RequestLogsUI", "log-viewer-opened", { level: Framework.Diagnostics?.getLevel?.() || "info" });
        const el = (tag, attrs = {}, children = []) => Framework.createElement(tag, attrs, children);
        const container = el("div", { style: "max-width:1100px;color:#ddd;" });
        const summary = el("div", { style: "margin:10px 0;padding:10px;background:#202020;border:1px solid #444;border-radius:5px;font-size:12px;" });
        const controls = el("div", { style: "display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:10px 0;" });
        const search = el("input", { type: "search", placeholder: "Search scope, event, module, URL, status or error...", ariaLabel: "Search application logs", style: "flex:1;min-width:220px;padding:8px 10px;border:1px solid #555;border-radius:4px;background:#181818;color:#fff;" });
        const source = el("select", { style: "padding:7px;background:#181818;color:#fff;border:1px solid #555;border-radius:4px;" }, [
            el("option", { value: "all", textContent: "All logs" }),
            el("option", { value: "app", textContent: "Application" }),
            el("option", { value: "http", textContent: "HTTP requests" })
        ]);
        const level = el("select", { style: "padding:7px;background:#181818;color:#fff;border:1px solid #555;border-radius:4px;" }, [
            el("option", { value: "all", textContent: "All levels" }),
            el("option", { value: "debug", textContent: "Debug" }),
            el("option", { value: "info", textContent: "Info" }),
            el("option", { value: "warn", textContent: "Warning" }),
            el("option", { value: "error", textContent: "Error" })
        ]);
        const clear = el("button", { type: "button", textContent: "Clear logs", style: "padding:7px 11px;border:1px solid #555;border-radius:4px;background:#303030;color:#fff;cursor:pointer;" });
        const list = el("div", { style: "height:560px;max-height:68vh;overflow:auto;border-top:1px solid #383838;contain:content;" });
        const pagination = el("div", { style: "display:flex;align-items:center;justify-content:center;gap:12px;padding:10px 0;border-top:1px solid #383838;" });
        const previous = el("button", { type: "button", textContent: "← Previous", style: "padding:6px 10px;border:1px solid #555;border-radius:4px;background:#303030;color:#fff;cursor:pointer;" });
        const pageLabel = el("span", { style: "font-size:12px;color:#bbb;min-width:90px;text-align:center;" });
        const next = el("button", { type: "button", textContent: "Next →", style: "padding:6px 10px;border:1px solid #555;border-radius:4px;background:#303030;color:#fff;cursor:pointer;" });
        controls.append(search, source, level, clear);
        pagination.append(previous, pageLabel, next);
        container.append(
            el("div", { textContent: "Application diagnostics and HTTP request history", style: "font-size:16px;font-weight:bold;color:#fff;" }),
            el("div", { textContent: "Developer debug entries use a separate short-lived in-memory buffer and are shown only when Level is set to Debug. They are never persisted. Standard application diagnostics use a separate bounded buffer; HTTP request records remain in GM storage. Request and response bodies are not copied into this viewer.", style: "font-size:12px;color:#aaa;line-height:1.6;margin-top:6px;" }),
            controls, summary, list, pagination
        );

        const httpKey = "aih_resource_scanner_http_logs_v1", pageSize = 50;
        let currentPage = 0, disposed = false;
        const setButtonState = (button, disabled) => { button.disabled = disabled; button.style.opacity = disabled ? "0.4" : "1"; button.style.cursor = disabled ? "default" : "pointer"; };
        const readHttp = async () => {
            if (typeof GM_getValue !== "function") return [];
            const value = await GM_getValue(httpKey, []);
            return Array.isArray(value) ? value.slice(-1000).reverse().map(item => ({ ...item, kind: "http", level: item.error || (item.status >= 400) ? "error" : "info", event: "HTTP " + (item.method || "request"), scope: "ResourceScanner" })) : [];
        };
        const readAll = async () => {
            const [http] = await Promise.all([readHttp()]);
            const app = Framework.Diagnostics?.snapshot?.({ includeDebug: level.value === "debug" }) || [];
            return [...http, ...app.map(item => ({ ...item, kind: "app" }))].sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
        };
        const renderLogs = async () => {
            if (disposed) return;
            const all = await readAll();
            const query = String(search.value || "").trim().toLocaleLowerCase();
            const filtered = all.filter(item => {
                if (source.value !== "all" && item.kind !== source.value) return false;
                if (level.value !== "all" && item.level !== level.value) return false;
                return !query || JSON.stringify(item).toLocaleLowerCase().includes(query);
            });
            const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
            currentPage = Math.min(Math.max(0, currentPage), pages - 1);
            const visible = filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
            summary.textContent = filtered.length + " matching / " + all.length + " events · " + pageSize + " per page · newest first · Level: " + (Framework.Diagnostics?.getLevel?.() || "info") + " · Separate developer buffer: " + (Framework.Diagnostics?.snapshot?.({ level: "debug" }).length || 0) + "/250";
            pageLabel.textContent = "Page " + (currentPage + 1) + " / " + pages;
            setButtonState(previous, currentPage === 0);
            setButtonState(next, currentPage >= pages - 1);
            list.replaceChildren();
            if (!visible.length) {
                list.append(el("div", { textContent: "No log entries match the current filters.", style: "padding:16px;color:#999;font-size:12px;" }));
                return;
            }
            for (const item of visible) {
                const card = el("div", { style: "padding:10px 6px;border-bottom:1px solid #303030;font-size:11px;line-height:1.6;" });
                const top = el("div", { style: "display:flex;flex-wrap:wrap;gap:8px;align-items:center;" });
                const color = item.level === "error" ? "#ff8888" : item.level === "warn" ? "#e7bd72" : item.level === "debug" ? "#a99bdf" : "#8bcf91";
                top.append(
                    el("span", { textContent: item.timestamp || "", style: "color:#999;" }),
                    el("span", { textContent: String(item.level || "info").toUpperCase(), style: "font-weight:bold;color:" + color }),
                    el("span", { textContent: item.kind === "http" ? "HTTP" : "APP", style: "color:#8fc7ff;" }),
                    el("span", { textContent: item.scope || item.origin || "", style: "color:#aaa;overflow-wrap:anywhere;" }),
                    el("span", { textContent: item.event || "", style: "color:#ddd;font-weight:bold;" })
                );
                const details = el("pre", { textContent: JSON.stringify(item.details || {
                    method: item.method, path: item.path, status: item.status,
                    requestHeaders: item.requestHeaders, responseHeaders: item.responseHeaders, error: item.error
                }, null, 2), style: "white-space:pre-wrap;overflow-wrap:anywhere;color:#aaa;background:#181818;padding:7px;border-radius:4px;margin:6px 0 0;" });
                card.append(top, details);
                list.append(card);
            }
        };
        const refresh = () => { currentPage = 0; Framework.Diagnostics?.log("debug", "RequestLogsUI", "log-viewer-filter-changed", { source: source.value, level: level.value, hasSearch: Boolean(search.value) }); renderLogs().catch(error => summary.textContent = "Could not load logs: " + error.message); };
        const onDiagnostic = () => { if (!disposed && source.value !== "http") renderLogs().catch(() => {}); };
        search.addEventListener("input", refresh);
        source.addEventListener("change", refresh);
        level.addEventListener("change", refresh);
        previous.addEventListener("click", () => { if (currentPage > 0) currentPage--; renderLogs().catch(() => {}); });
        next.addEventListener("click", () => { currentPage++; renderLogs().catch(() => {}); });
        clear.addEventListener("click", async () => {
            Framework.Diagnostics?.log("info", "RequestLogsUI", "log-viewer-cleared");
            Framework.Diagnostics?.clear?.();
            if (typeof GM_setValue === "function") await GM_setValue(httpKey, []);
            refresh();
        });
        globalThis.addEventListener("aih:diagnostic", onDiagnostic);
        renderLogs().catch(error => summary.textContent = "Could not load logs: " + error.message);
        const observer = new MutationObserver(() => { if (!container.isConnected) { disposed = true; globalThis.removeEventListener("aih:diagnostic", onDiagnostic); observer.disconnect(); } });
        observer.observe(document.documentElement, { childList: true, subtree: true });
        return container;
    }
}
Framework.registerSettings("RequestLogsUI", RequestLogsUI);
