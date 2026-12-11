/* Client-to-server transport. No database or backend assumptions. */
(function (root) {
    "use strict";

    class RestSyncAdapter {
        constructor(options = {}) {
            this.request = options.request || null;
            this.timeout = Number(options.timeout) || 30000;
        }

        normalizeBaseUrl(value) {
            const url = new URL(String(value || "").trim());
            if (url.protocol !== "https:" && url.hostname !== "localhost") {
                throw new Error("Sync endpoint must use HTTPS.");
            }
            if (url.username || url.password || url.search || url.hash) {
                throw new Error("Base URL must not contain credentials, query, or fragment.");
            }
            return url.href.replace(/\/+$/, "");
        }

        send(method, url, token, body) {
            if (typeof this.request !== "function") {
                return Promise.reject(new Error("GM_xmlhttpRequest is unavailable."));
            }
            return new Promise((resolve, reject) => {
                const headers = { Accept: "application/json" };
                if (token) headers.Authorization = "Bearer " + token;
                if (body !== undefined) headers["Content-Type"] = "application/json";
                this.request({
                    method,
                    url,
                    headers,
                    data: body === undefined ? undefined : JSON.stringify(body),
                    timeout: this.timeout,
                    onload: response => {
                        if (response.status < 200 || response.status >= 300) {
                            reject(new Error("HTTP " + response.status + ": " + String(response.responseText || "").slice(0, 500)));
                            return;
                        }
                        let payload = {};
                        try { payload = response.responseText ? JSON.parse(response.responseText) : {}; }
                        catch { reject(new Error("Server returned invalid JSON.")); return; }
                        resolve(payload);
                    },
                    onerror: () => reject(new Error("Network request failed.")),
                    ontimeout: () => reject(new Error("Request timed out."))
                });
            });
        }

        health(config) {
            const base = this.normalizeBaseUrl(config.endpoint);
            return this.send("GET", base + "/health", config.token || "");
        }

        ingest(config, clientId, records) {
            const base = this.normalizeBaseUrl(config.endpoint);
            return this.send("POST", base + "/ingest", config.token || "", {
                clientId,
                records
            });
        }
    }

    root.AnonymousInspectorRestSyncAdapter = RestSyncAdapter;
})(globalThis);
