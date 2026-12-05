class RequestLogsUI extends Framework.BaseSettings {
    static get id() { return "RequestLogsUI"; }
    static get title() { return "HTTP Request Logs"; }
    static get description() { return "Recent requests processed by ResourceScanner"; }
    static get icon() { return "≋"; }

    constructor() {
        super();
        this.available = true;
    }

    render() {
        const container = Framework.createElement("div", {
            style: "max-width:1000px;color:#ddd;"
        });
        const summary = Framework.createElement("div", {
            style: "margin:10px 0;padding:10px;background:#202020;border:1px solid #444;border-radius:5px;font-size:12px;"
        });
        const actions = Framework.createElement("div", {
            style: "display:flex;gap:8px;margin:10px 0;"
        });
        const clear = Framework.createElement("button", {
            type: "button",
            textContent: "Clear logs",
            style: "padding:7px 11px;border:1px solid #555;border-radius:4px;background:#303030;color:#fff;cursor:pointer;"
        });
        const list = Framework.createElement("div", {
            style: "max-height:620px;overflow:auto;border-top:1px solid #383838;"
        });
        container.append(
            Framework.createElement("div", {
                textContent: "Last 1,000 HTTP requests",
                style: "font-size:16px;font-weight:bold;color:#fff;"
            }),
            Framework.createElement("div", {
                textContent: "Global GM Storage log. Shared across websites and tabs. Only URL path, method, headers and HTTP status are stored; request/response bodies are never logged. Authorization and cookie headers are redacted.",
                style: "font-size:12px;color:#aaa;line-height:1.6;margin-top:6px;"
            }),
            summary, actions, list
        );
        actions.append(clear);

        const key = "aih_resource_scanner_http_logs_v1";
        const readLogs = async () => {
            if (typeof GM_getValue !== "function") throw new Error("GM Storage is unavailable.");
            const value = await GM_getValue(key, []);
            return Array.isArray(value) ? value.slice(-1000).reverse() : [];
        };
        const renderLogs = async () => {
            const logs = await readLogs();
            summary.textContent = logs.length + " / 1,000 records · newest first";
            list.replaceChildren();
            if (!logs.length) {
                list.append(Framework.createElement("div", {
                    textContent: "No ResourceScanner HTTP requests logged yet.",
                    style: "padding:16px;color:#999;font-size:12px;"
                }));
                return;
            }
            for (const item of logs) {
                const card = Framework.createElement("div", {
                    style: "padding:10px 6px;border-bottom:1px solid #303030;font-size:11px;line-height:1.6;"
                });
                const top = Framework.createElement("div", {
                    style: "display:flex;flex-wrap:wrap;gap:8px;align-items:center;"
                });
                const method = Framework.createElement("span", {
                    textContent: item.method || "—",
                    style: "font-weight:bold;color:#8fc7ff;"
                });
                const status = Framework.createElement("span", {
                    textContent: item.status == null ? (item.error ? "Failed" : "Pending") : "HTTP " + item.status,
                    style: "color:" + (item.status >= 200 && item.status < 400 ? "#8bcf91" : "#e7bd72")
                });
                top.append(
                    Framework.createElement("span", { textContent: item.timestamp || "" , style: "color:#999;" }),
                    method, status,
                    Framework.createElement("span", { textContent: item.origin || "", style: "color:#aaa;overflow-wrap:anywhere;" })
                );
                const path = Framework.createElement("div", {
                    textContent: item.path || "",
                    title: item.path || "",
                    style: "color:#ddd;font-family:monospace;overflow-wrap:anywhere;margin:4px 0;"
                });
                const headers = Framework.createElement("pre", {
                    textContent: "Request headers: " + JSON.stringify(item.requestHeaders || {}) +
                        "\nResponse headers: " + JSON.stringify(item.responseHeaders || {}) +
                        (item.error ? "\nError: " + item.error : ""),
                    style: "white-space:pre-wrap;overflow-wrap:anywhere;color:#aaa;background:#181818;padding:7px;border-radius:4px;margin:4px 0 0;"
                });
                card.append(top, path, headers);
                list.append(card);
            }
        };

        clear.addEventListener("click", async () => {
            if (typeof GM_setValue !== "function") return;
            await GM_setValue(key, []);
            await renderLogs();
        });
        renderLogs().catch(error => {
            summary.textContent = "Could not load logs: " + error.message;
        });
        return container;
    }
}

Framework.registerSettings("RequestLogsUI", RequestLogsUI);
