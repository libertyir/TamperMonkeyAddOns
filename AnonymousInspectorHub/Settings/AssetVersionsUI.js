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
        const versionBadge = this.element("span", {
            style: "font-size:11px;font-weight:bold;padding:3px 7px;border:1px solid #416b48;border-radius:10px;background:#1f3022;color:#8bcf91;"
        });
        const refresh = this.element("button", {
            type: "button",
            textContent: "Recheck Cached Versions",
            style: "padding:8px 12px;border:1px solid #555;border-radius:5px;background:#303030;color:#fff;cursor:pointer;"
        });
        const list = this.element("div", {
            style: "max-height:520px;overflow:auto;margin-top:12px;border-top:1px solid #383838;"
        });

        container.append(
            (() => {
                const heading = this.element("div", {
                    textContent: "Asset Versions",
                    style: "font-size:17px;font-weight:bold;color:#fff;margin-bottom:6px;display:flex;align-items:center;gap:8px;"
                });
                heading.append(versionBadge);
                return heading;
            })(),
            this.element("div", {
                textContent: "This view compares the latest server manifest with the versions stored in GM cache. Checking does not download asset files.",
                style: "font-size:12px;color:#aaa;line-height:1.6;margin-bottom:12px;"
            }),
            alert, summary, refresh, status, list
        );

        const draw = async manifest => {
            if (!manifest || !Array.isArray(manifest.Assets)) {
                throw new Error("AssetManager version report is unavailable.");
            }

            const rows = manifest.Assets.map(asset => {
                const local = asset.local;
                let label = "Missing locally";
                let color = "#ff9999";
                if (local === asset.server) {
                    label = "Current · cached";
                    color = "#8bcf91";
                } else if (local) {
                    label = "⬆ Update available";
                    color = "#ffb84d";
                }
                return {
                    path: asset.path || asset.id,
                    server: asset.server,
                    local: local || "—",
                    label,
                    color
                };
            });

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

            const updateCount = outdated;
            versionBadge.textContent = updateCount
                ? "⬆ " + updateCount + " Update Available" + (updateCount === 1 ? "" : "s")
                : "✓ Up to date";
            versionBadge.style.color = updateCount ? "#ffb84d" : "#8bcf91";
            versionBadge.style.borderColor = updateCount ? "#9a6b2e" : "#416b48";
            versionBadge.style.background = updateCount ? "#382b1b" : "#1f3022";

            summary.textContent =
                "Manifest: " + (manifest.Version || "unknown") +
                " | Assets: " + rows.length +
                " | Current: " + current +
                " | Updates: " + outdated +
                " | Missing: " + missing +
                " | ForceLoad: " + (manifest.ForceLoad === true ? "true" : "false") +
                " | Checked: " + new Date(manifest.CheckedAt || Date.now()).toLocaleString();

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

        const check = async () => {
            refresh.disabled = true;
            status.style.color = "#aaa";
            status.textContent = "Reading AssetManager manifest and local cache…";
            try {
                const report = await Framework.getAssetVersionReport();
                await draw(report);
                status.style.color = "#8bcf91";
                status.textContent = "Last checked: " + new Date(report.CheckedAt || Date.now()).toLocaleString() +
                    " · Server manifest fetched successfully.";
            } catch (error) {
                status.style.color = "#ff9999";
                status.textContent = "Version check failed: " + error.message;
                console.error("[AIH Asset Versions]", error);
            } finally {
                refresh.disabled = false;
            }
        };

        refresh.addEventListener("click", () => check());
        check();
        return container;
    }
}

Framework.registerSettings("AssetVersionsUI", AssetVersionsUI);
