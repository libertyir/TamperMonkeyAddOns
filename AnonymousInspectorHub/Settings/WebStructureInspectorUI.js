class WebStructureInspectorUI extends Framework.BaseSettings {
    static get id() {
        return "WebStructureInspectorUI";
    }

    static get title() {
        return "Web Structure Inspector";
    }

    static get description() {
        return "Web resource discovery and directory explorer settings";
    }

    static get icon() {
        return "📁";
    }

    constructor() {
        super();

        this.available = true;

        this.settings = {
            sensitiveScope: "both",
            sensitivePathScope: "both",
            grabberScope: "same-origin",
            sensitiveDetection: "both"
        };
        this.sensitivePaths = this.constructorDefaults();
        this.settingsLoaded = false;
        this.settingsLoadPromise = null;
    }

    async init() {
        this.available = true;
    }

    async loadSettings() {
        if (this.settingsLoaded) return;
        if (this.settingsLoadPromise) return this.settingsLoadPromise;

        this.settingsLoadPromise = (async () => {
            const saved = await Framework.Storage.getMetadata(
                "web-structure-settings:" + location.origin
            );
            if (saved && typeof saved === "object") {
                this.settings = { ...this.settings, ...saved };
            }

            const globalPaths = await Framework.Storage.getMetadata("web-structure-sensitive-paths");
            if (Array.isArray(globalPaths)) this.sensitivePaths = this.normalizePaths(globalPaths);

            this.settings.sensitiveScope = ["current", "root", "both"].includes(this.settings.sensitiveScope) ? this.settings.sensitiveScope : "both";
            this.settings.sensitivePathScope = ["root", "current", "both"].includes(this.settings.sensitivePathScope) ? this.settings.sensitivePathScope : "both";
            this.settings.grabberScope = ["same-origin", "subdomain"].includes(this.settings.grabberScope) ? this.settings.grabberScope : "same-origin";
            this.settings.sensitiveDetection = ["extension-name", "content", "both"].includes(this.settings.sensitiveDetection) ? this.settings.sensitiveDetection : "both";
            this.settingsLoaded = true;
        })();

        try { await this.settingsLoadPromise; }
        finally { this.settingsLoadPromise = null; }
    }

    constructorDefaults() {
        return [
    "/.env",
    "/.env.*",
    "/.git/config",
    "/.git-credentials",
    "/.htpasswd",
    "/.npmrc",
    "/.pypirc",
    "/.DS_Store",
    "/id_rsa",
    "/id_ed25519",
    "/wp-config.php",
    "/web.config",
    "/appsettings*.json",
    "/config.php",
    "/config.ini",
    "/database.yml",
    "/local_settings.py",
    "/credentials.json",
    "/secrets.json",
    "/secrets.yml",
    "/backup.sql",
    "/database.sql",
    "/dump.sql",
    "/backup.zip",
    "/site-backup.zip",
    "/backup.tar.gz",
    "/error.log",
    "/debug.log",
    "/laravel.log",
    "/php_error.log"
];
    }

    normalizePaths(paths) {
        return [...new Set(
            (Array.isArray(paths) ? paths : [])
                .map(value => String(value || "").trim().replace(/\\\\/g, "/"))
                .filter(value => value && !value.includes(".."))
                .map(value => value.replace(/^\.\//, ""))
        )];
    }

    createElement(tag, attributes = {}, text = null) {
        const element = Framework.createElement(tag, attributes);

        if (text !== null) {
            element.textContent = String(text);
        }

        return element;
    }

    createField(title, description, control) {
        const wrapper = this.createElement("div", {
            style: "padding:13px 0;border-bottom:1px solid rgba(128,128,128,.25);"
        });

        wrapper.append(
            this.createElement("div", {
                style: "font-weight:600;margin-bottom:5px;"
            }, title),
            this.createElement("div", {
                style: "font-size:12px;opacity:.7;margin-bottom:9px;"
            }, description),
            control
        );

        return wrapper;
    }

    createSelect(value, options) {
        const select = this.createElement("select", {
            style: `
                min-width:220px;
                max-width:100%;
                padding:8px;
                border:1px solid #777;
                border-radius:5px;
                background:transparent;
                color:inherit;
            `
        });

        for (const optionData of options) {
            const option = this.createElement("option", {
                value: optionData.value
            }, optionData.label);

            option.selected = value === optionData.value;
            select.appendChild(option);
        }

        return select;
    }

    render() {
        const container = this.createElement("div", {
            style: "max-width:650px;"
        });

        const status = this.createElement("div", {
            style: "margin-top:12px;font-size:12px;"
        });

        const sensitiveScope = this.createSelect(
            this.settings.sensitiveScope,
            [
                { value: "current", label: "Current Directory" },
                { value: "root", label: "Website Root" },
                { value: "both", label: "Both" }
            ]
        );

        const sensitivePathScope = this.createSelect(
            this.settings.sensitivePathScope,
            [
                { value: "root", label: "Root Only" },
                { value: "current", label: "Current Folder Only" },
                { value: "both", label: "Both (Recommended)" }
            ]
        );

        const grabberScope = this.createSelect(
            this.settings.grabberScope,
            [
                { value: "same-origin", label: "Same Origin" },
                { value: "subdomain", label: "Same Host and Subdomains" }
            ]
        );

        const sensitiveDetection = this.createSelect(
            this.settings.sensitiveDetection,
            [
                { value: "extension-name", label: "Filename and Extension Only" },
                { value: "content", label: "Content Analysis Only" },
                { value: "both", label: "Filename, Extension and Content" }
            ]
        );

        const pathsEditor = this.createElement("textarea", {
            spellcheck: "false",
            style: "width:100%;min-height:190px;box-sizing:border-box;padding:9px;border:1px solid #777;border-radius:5px;background:transparent;color:inherit;font:12px monospace;resize:vertical;"
        });
        pathsEditor.value = this.sensitivePaths.join("\n");
        const pathsFile = this.createElement("input", {
            type: "file", accept: ".json,.txt,application/json,text/plain", style: "max-width:100%;"
        });
        const pathActions = this.createElement("div", {
            style: "display:flex;flex-wrap:wrap;gap:8px;margin-top:9px;"
        });
        const action = (label, callback) => {
            const button = this.createElement("button", {
                type: "button", textContent: label,
                style: "padding:7px 11px;border:1px solid #777;border-radius:5px;background:rgba(128,128,128,.15);color:inherit;cursor:pointer;"
            });
            button.addEventListener("click", callback);
            return button;
        };
        pathActions.append(
            action("Import File", async () => {
                const file = pathsFile.files && pathsFile.files[0];
                if (!file) { status.textContent = "Select a .json or .txt file first."; return; }
                try {
                    const content = await file.text();
                    let entries;
                    if (/\\.json$/i.test(file.name)) {
                        const parsed = JSON.parse(content);
                        entries = Array.isArray(parsed) ? parsed : parsed.paths;
                    } else entries = content.split(/\r?\n/);
                    if (!Array.isArray(entries)) throw new Error("File must contain a path list.");
                    pathsEditor.value = this.normalizePaths(entries).join("\n");
                    status.textContent = "File loaded. Save settings to apply globally.";
                    pathsFile.value = "";
                } catch (error) { status.textContent = "Import failed: " + error.message; }
            }),
            action("Export File", () => {
                const blob = new Blob([JSON.stringify(this.normalizePaths(pathsEditor.value.split(/\r?\n/)), null, 2)], {type:"application/json"});
                const url = URL.createObjectURL(blob);
                const link = this.createElement("a", {href:url, download:"AIH-Sensitive-Paths.json"});
                document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
            }),
            action("Restore Defaults", () => { pathsEditor.value = this.constructorDefaults().join("\n"); })
        );

        const saveButton = this.createElement("button", {
            type: "button",
            textContent: "Save Settings",
            style: `
                margin-top:18px;
                padding:9px 15px;
                border:1px solid #777;
                border-radius:5px;
                background:rgba(128,128,128,.15);
                color:inherit;
                cursor:pointer;
            `
        });

        const controls = [sensitiveScope, sensitivePathScope, grabberScope, sensitiveDetection, pathsEditor, pathsFile, saveButton];
        controls.forEach(control => { control.disabled = true; });
        status.textContent = "Loading saved settings...";

        this.loadSettings().then(() => {
            sensitiveScope.value = this.settings.sensitiveScope;
            sensitivePathScope.value = this.settings.sensitivePathScope;
            grabberScope.value = this.settings.grabberScope;
            sensitiveDetection.value = this.settings.sensitiveDetection;
            pathsEditor.value = this.sensitivePaths.join("\n");
            controls.forEach(control => { control.disabled = false; });
            status.textContent = "";
        }).catch(error => {
            status.style.color = "#e77";
            status.textContent = "Unable to load settings: " + error.message;
        });

        saveButton.addEventListener("click", async () => {
            const settings = {
                sensitiveScope: sensitiveScope.value,
                sensitivePathScope: sensitivePathScope.value,
                grabberScope: grabberScope.value,
                sensitiveDetection: sensitiveDetection.value
            };

            try {
                await Framework.Storage.saveMetadata(
                    "web-structure-settings:" + location.origin,
                    settings
                );
                const paths = this.normalizePaths(pathsEditor.value.split(/\r?\n/));
                await Framework.Storage.saveMetadata("web-structure-sensitive-paths", paths);
                this.sensitivePaths = paths;
                this.settings = settings;

                status.style.color = "#72bd82";
                status.textContent = "Settings saved successfully.";

            } catch (error) {
                status.style.color = "#e77";
                status.textContent =
                    "Unable to save settings: " + error.message;
            }
        });

        container.append(
            this.createElement("h3", {}, "Web Structure Inspector"),
            this.createField(
                "Sensitive Search Scope",
                "Select where the Sensitive Search action checks known sensitive filenames.",
                sensitiveScope
            ),
            this.createField(
                "Sensitive Path Scope",
                "Absolute paths beginning with / are checked at the website root. Relative paths are resolved from the selected folder.",
                sensitivePathScope
            ),
            this.createField(
                "Grabber Scope",
                "Choose whether the Grabber is restricted to the current origin or may visit subdomains.",
                grabberScope
            ),
            this.createField(
                "Sensitive Detection",
                "Choose whether sensitive tagging uses filename patterns, content inspection, or both.",
                sensitiveDetection
            ),
            this.createField(
                "Global Sensitive Files and Paths",
                "One root-relative path or wildcard per line. Shared across all websites. Examples: /.git/config, /.env.*, /backup/*.sql",
                (() => { const wrapper = this.createElement("div", {}); wrapper.append(pathsEditor, pathsFile, pathActions); return wrapper; })()
            ),
            this.createField(
                "Tree Persistence",
                "Resource tree data is always stored permanently for this origin.",
                this.createElement("div", {
                    style: "font-size:12px;color:#75bd83;"
                }, "Permanent — Always Enabled")
            ),
            saveButton,
            status
        );

        return container;
    }
}

Framework.registerSettings(
    "WebStructureInspectorUI",
    WebStructureInspectorUI
);