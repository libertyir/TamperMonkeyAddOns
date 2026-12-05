class AssetVersionsUI extends Framework.BaseSettings {
    static get id() { return "AssetVersionsUI"; }
    static get title() { return "Asset Versions"; }
    static get description() { return "Compare server and local asset versions"; }
    static get icon() { return "⇅"; }

    constructor() {
        super();
        this.available = true;
    }

    element(tag, attributes = {}) {
        return Framework.createElement(tag, attributes);
    }

    render() {
        const container = this.element("div", {
            style: "max-width:900px;"
        });
        const alert = this.element("div", {
            style: "display:none;margin:12px 0;padding:12px;border:1px solid #a34b42;border-left:4px solid #ff6b5f;border-radius:6px;background:#38201f;color:#ffd2ce;font-size:13px;font-weight:bold;line-height:1.7;"
        });
        const summary = this.element("div", {
            style: "margin:12px 0;padding:12px;background:#202020;border:1px solid #444;border-radius:6px;color:#ddd;font-size:12px;line-height:1.8;"
        });
        const status = this.element("div", {
            style: "margin:8px 0;color:#aaa;font-size:12px;"
        });
        const refresh = this.element("button", {
            type: "button",
            textContent: "Check Server Again",
            style: "padding:8px 12px;border:1px solid #555;border-radius:5px;background:#303030;color:#fff;cursor:pointer;"
        });
        const list = this.element("div", {
            style: "max-height:520px;overflow:auto;margin-top:12px;border-top:1px solid #383838;"
        });

        container.append(
            this.element("div", {
                textContent: "Asset Versions",
                style: "font-size:17px;font-weight:bold;color:#fff;margin-bottom:6px;display:flex;align-items:center;gap:8px;"
            }),
            this.element("div", {
                textContent: "This view compares the latest server manifest with the versions stored in GM cache. Checking does not download asset files.",
                style: "font-size:12px;color:#aaa;line-height:1.6;margin-bottom:12px;"
            }),
            alert, summary, refresh, status, list
        );

        const cachePrefix = "aih_asset_manager_v1:asset:";
        const manifestUrl = "https://libertyir.github.io/TamperMonkeyAddOns/AnonymousInspectorHub/AssetManifest.json";

        const fetchServerManifest = () => new Promise((resolve, reject) => {
            if (typeof GM_xmlhttpRequest !== "function") {
                reject(new Error("GM_xmlhttpRequest is unavailable in this settings context."));
                return;
            }
            GM_xmlhttpRequest({
                method: "GET",
                url: manifestUrl + "?_aih=" + Date.now(),
                responseType: "text",
                headers: {
                    "Cache-Control": "no-cache, no-store",
                    "Pragma": "no-cache"
                },
                onload: response => {
                    if (response.status < 200 || response.status >= 300) {
                        reject(new Error("Manifest request failed: HTTP " + response.status));
                        return;
                    }
                    try {
                        resolve(JSON.parse(response.responseText));
                    } catch (error) {
                        reject(new Error("Server manifest is not valid JSON: " + error.message));
                    }
                },
                onerror: () => reject(new Error("Could not reach the server manifest.")),
                ontimeout: () => reject(new Error("Server manifest request timed out."))
            });
        });

        const validateManifest = manifest => {
            if (!manifest || !Array.isArray(manifest.Assets)) {
                throw new Error("Invalid server manifest structure.");
            }
            const paths = new Set();
            for (const asset of manifest.Assets) {
                if (!asset || typeof asset.path !== "string" ||
                    typeof asset.version !== "string" || !asset.version.trim()) {
                    throw new Error("Invalid asset entry in server manifest.");
                }
                if (paths.has(asset.path)) {
                    throw new Error("Duplicate asset path: " + asset.path);
                }
                paths.add(asset.path);
            }
            return manifest;
        };

        const draw = async manifest => {
            if (!manifest || !Array.isArray(manifest.Assets)) {
                throw new Error("Invalid server manifest.");
            }
            if (typeof GM_getValue !== "function") {
                throw new Error("GM Storage is unavailable in this settings context.");
            }

            const rows = await Promise.all(manifest.Assets.map(async asset => {
                let cached = null;
                try {
                    const value = await GM_getValue(
                        cachePrefix + encodeURIComponent(asset.path), null
                    );
                    cached = typeof value === "string" ? JSON.parse(value) : value;
                } catch (error) {
                    console.warn("[AIH Asset Versions] Cache read failed:", asset.path, error);
                }

                const local = typeof cached?.version === "string" ? cached.version : null;
                let label = "Missing locally";
                let color = "#ff9999";
                if (local === asset.version) {
                    label = "Current · cached";
                    color = "#8bcf91";
                } else if (local) {
                    label = "⬆ Update available";
                    color = "#ffb84d";
                }

                return { path: asset.path, server: asset.version, local: local || "—", label, color };
            }));

            // Show every mismatch (outdated or missing) first, alphabetically by asset path.
            // Keep matching assets below them, also alphabetically.
            rows.sort((a, b) => {
                const priority = row => row.label.includes("Update available") ? 0 :
                    row.label === "Missing locally" ? 1 : 2;
                const difference = priority(a) - priority(b);
                if (difference) return difference;
                return a.path.localeCompare(b.path, undefined, {
                    numeric: true,
                    sensitivity: "base"
                });
            });

            const current = rows.filter(row => row.local === row.server).length;
            const outdated = rows.filter(row => row.local !== "—" && row.local !== row.server).length;
            const missing = rows.filter(row => row.local === "—").length;

            const mismatchCount = rows.length - current;
            alert.replaceChildren();
            if (mismatchCount > 0) {
                alert.style.display = "block";
                alert.style.borderColor = "#a34b42";
                alert.style.borderLeftColor = "#ff6b5f";
                alert.style.background = "#38201f";
                alert.style.color = "#ffd2ce";
                alert.append(
                    this.element("span", {
                        textContent: "⚠ " + mismatchCount + " asset version mismatch(es) detected. Refresh this page to load the updated assets.",
                        style: "display:block;margin-bottom:8px;"
                    }),
                    this.element("button", {
                        type: "button",
                        textContent: "Refresh page now",
                        style: "padding:7px 11px;border:1px solid #b75b52;border-radius:4px;background:#542b28;color:#fff;cursor:pointer;"
                    })
                );
                alert.lastChild.addEventListener("click", () => location.reload());
            } else {
                alert.style.display = "block";
                alert.style.borderColor = "#416b48";
                alert.style.borderLeftColor = "#72c77d";
                alert.style.background = "#1f3022";
                alert.style.color = "#bfe8c4";
                alert.textContent = "✓ All cached asset versions match the server manifest.";
            }

            const updateTitle = container.firstChild;
            const updateCount = outdated;
            updateTitle.append(this.element("span", {
                textContent: updateCount ? "⬆ " + updateCount + " Update Available" + (updateCount === 1 ? "" : "s") : "✓ Up to date",
                style: "font-size:11px;font-weight:bold;color:" + (updateCount ? "#ffb84d" : "#8bcf91") +
                    ";padding:3px 7px;border:1px solid " + (updateCount ? "#9a6b2e" : "#416b48") +
                    ";border-radius:10px;background:" + (updateCount ? "#382b1b" : "#1f3022") + ";"
            }));

            summary.textContent =
                "Manifest: " + (manifest.Version || "unknown") +
                " | Assets: " + rows.length +
                " | Current: " + current +
                " | Updates: " + outdated +
                " | Missing: " + missing +
                " | ForceLoad: " + (manifest.ForceLoad === true ? "true" : "false");

            list.replaceChildren();
            const header = this.element("div", {
                style: "display:grid;grid-template-columns:minmax(0,2fr) 65px 65px minmax(140px,1.3fr);gap:8px;padding:8px 4px;color:#aaa;font-size:11px;font-weight:bold;position:sticky;top:0;background:#181818;"
            });
            for (const label of ["File", "Server", "Local", "Status"]) {
                header.append(this.element("span", { textContent: label }));
            }
            list.append(header);

            for (const rowData of rows) {
                const isUpdateAvailable = rowData.label.includes("Update available");
                const row = this.element("div", {
                    style: "display:grid;grid-template-columns:minmax(0,2fr) 65px 65px minmax(140px,1.3fr);gap:8px;padding:7px 4px;border-top:1px solid " +
                        (isUpdateAvailable ? "#8a642f" : "#303030") + ";border-left:3px solid " +
                        (isUpdateAvailable ? "#ffb84d" : "transparent") +
                        ";background:" + (isUpdateAvailable ? "rgba(255,184,77,.07)" : "transparent") +
                        ";font-size:11px;align-items:start;"
                });
                row.append(
                    this.element("span", {
                        textContent: rowData.path,
                        title: rowData.path,
                        style: "color:#ddd;overflow-wrap:anywhere;"
                    }),
                    this.element("span", {
                        textContent: rowData.server,
                        style: "color:#ddd;font-family:monospace;"
                    }),
                    this.element("span", {
                        textContent: rowData.local,
                        style: "color:#ddd;font-family:monospace;"
                    }),
                    this.element("span", {
                        textContent: rowData.label,
                        style: "color:" + rowData.color + ";overflow-wrap:anywhere;"
                    })
                );
                list.append(row);
            }
        };

        const check = async fetchServer => {
            refresh.disabled = true;
            status.style.color = "#aaa";
            status.textContent = "Fetching server manifest and reading local cache…";
            try {
                const manifest = validateManifest(await fetchServerManifest());
                await draw(manifest);
                status.style.color = "#8bcf91";
                status.textContent = "Last checked: " + new Date().toLocaleString();
            } catch (error) {
                status.style.color = "#ff9999";
                status.textContent = "Version check failed: " + error.message;
                console.error("[AIH Asset Versions]", error);
            } finally {
                refresh.disabled = false;
            }
        };

        refresh.addEventListener("click", () => check(true));
        check(true);
        return container;
    }
}

Framework.registerSettings("AssetVersionsUI", AssetVersionsUI);
