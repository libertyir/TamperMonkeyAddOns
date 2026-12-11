
(function (root) {
    "use strict";

    class UIManager {
        constructor(options = {}) {
            this.version = options.version || "1.0.0";

            this.createElement =
                options.createElement || this.defaultCreateElement.bind(this);

            this.onOpenSettings =
                options.onOpenSettings || (() => { });

            this.onCloseModule = options.onCloseModule || (() => {});

            this.getModules =
                options.getModules || (() => []);

            this.getSettings =
                options.getSettings || (() => []);

            this.getSettingsStatus =
                options.getSettingsStatus || (() => ({
                    loaded: true,
                    loading: false
                }));

            this.onPlayScan = options.onPlayScan || (() => {});
            this.onStopScan = options.onStopScan || (() => {});
            this.onRefreshScan = options.onRefreshScan || (() => {});
            this.getScanStatus = options.getScanStatus || (() => ({
                status: "idle"
            }));

            this.root = null;
            this.menu = null;
            this.panel = null;
            this.panelContent = null;
            this.progress = null;
            this.progressLabel = null;
            this.progressBar = null;
            this.mainButton = null;
            this.webAPIConnectionState = "unknown";
            this.webAPIConnectionProvider = "webapi";
            this.webAPIConnectionDetail = null;
            this.boundStorageConnectionState = this.handleStorageConnectionState.bind(this);

            this.panelMode = null;
            this.activeSettingsId = null;

            this.initialized = false;
            this.destroyed = false;

            this.boundKeydown = this.handleKeydown.bind(this);
            this.boundDocumentClick =
                this.handleDocumentClick.bind(this);
        }

        // --------------------------------------------------
        // DOM HELPER
        // --------------------------------------------------

        defaultCreateElement(tag, attributes = {}, children = []) {
            const element = document.createElement(tag);

            for (const [key, value] of Object.entries(attributes)) {
                if (key === "className") {
                    element.className = value;
                } else if (key === "textContent") {
                    element.textContent = value;
                } else if (key === "innerHTML") {
                    element.innerHTML = value;
                } else if (
                    key.startsWith("on") &&
                    typeof value === "function"
                ) {
                    element.addEventListener(
                        key.slice(2).toLowerCase(),
                        value
                    );
                } else if (
                    value !== null &&
                    value !== undefined
                ) {
                    element.setAttribute(key, value);
                }
            }

            for (const child of children) {
                if (child instanceof Node) {
                    element.appendChild(child);
                } else if (
                    child !== null &&
                    child !== undefined
                ) {
                    element.appendChild(
                        document.createTextNode(String(child))
                    );
                }
            }

            return element;
        }

        // --------------------------------------------------
        // STYLES
        // --------------------------------------------------

        injectStyles() {
            if (document.getElementById("aih-styles")) {
                return;
            }

            const style = this.createElement("style", {
                id: "aih-styles",
                textContent: `
                    #aih-root {
                        position: fixed;
                        right: 20px;
                        bottom: 20px;
                        z-index: 2147483647;
                        display: flex;
                        flex-direction: row-reverse;
                        align-items: flex-end;
                        gap: 10px;
                        width: max-content;
                        font-family: Arial, sans-serif !important;
                        color: #eee !important;
                        direction: ltr !important;
                        text-align: left !important;
                        color-scheme: dark;
                        unicode-bidi: isolate;
                    }

                    #aih-button {
                        flex: 0 0 48px;
                        width: 48px;
                        height: 48px;
                        border: 1px solid #555;
                        border-radius: 50%;
                        background: #171717 !important;
                        color: #fff !important;
                        font-size: 25px;
                        font-family: inherit !important;
                        direction: ltr !important;
                        cursor: pointer;
                        box-shadow: 0 3px 12px rgba(0,0,0,.45);
                    }

                    #aih-button.aih-storage-offline {
                        background: #7f1d1d !important;
                        border: 2px solid #ef4444 !important;
                        color: #fff !important;
                        box-shadow: 0 0 0 3px rgba(239,68,68,.22), 0 3px 14px rgba(239,68,68,.55);
                        animation: aih-storage-warning 1.4s ease-in-out infinite;
                    }

                    #aih-menu.aih-storage-offline {
                        border: 2px solid #ef4444;
                        border-radius: 4px;
                        box-shadow: 0 0 0 2px rgba(239,68,68,.16), 0 5px 20px rgba(0,0,0,.5);
                    }

                    .aih-storage-warning-banner {
                        display: flex;
                        align-items: flex-start;
                        gap: 9px;
                        padding: 11px 12px;
                        background: #5f1717;
                        border-bottom: 1px solid #ef4444;
                        color: #fff;
                        font-size: 12px;
                        line-height: 1.5;
                    }

                    .aih-storage-warning-banner strong {
                        display: block;
                        margin-bottom: 2px;
                        color: #fecaca;
                        font-size: 12px;
                    }

                    @keyframes aih-storage-warning {
                        0%, 100% { box-shadow: 0 0 0 2px rgba(239,68,68,.16), 0 3px 12px rgba(239,68,68,.35); }
                        50% { box-shadow: 0 0 0 5px rgba(239,68,68,.28), 0 3px 18px rgba(239,68,68,.65); }
                    }

                    #aih-button.aih-scanning {
                        animation: aih-scan-spin 1s linear infinite;
                    }

                    @keyframes aih-scan-spin {
                        to {
                            transform: rotate(360deg);
                        }
                    }

                    #aih-menu {
                        display: none;
                        position: absolute;
                        right: 0;
                        bottom: 58px;
                        width: 280px;
                        max-height: 65vh;
                        overflow-y: auto;
                        background: #171717 !important;
                        color: #eee !important;
                        border: 1px solid #444;
                        border-radius: 8px;
                        box-shadow: 0 5px 20px rgba(0,0,0,.5);
                    }

                    .aih-menu-item {
                        display: flex;
                        align-items: center;
                        gap: 12px;
                        width: 100%;
                        padding: 12px;
                        border: 0;
                        border-bottom: 1px solid #333;
                        background: transparent;
                        color: #eee !important;
                        font-family: inherit !important;
                        direction: ltr !important;
                        text-align: left !important;
                        cursor: pointer;
                    }

                    .aih-menu-item:hover {
                        background: #292929;
                    }

                    .aih-menu-icon {
                        width: 28px;
                        font-size: 21px;
                        text-align: center;
                    }

                    .aih-menu-details {
                        flex: 1;
                        min-width: 0;
                    }

                    .aih-menu-title {
                        font-size: 13px;
                        font-weight: bold;
                    }

                    .aih-menu-description {
                        margin-top: 4px;
                        color: #aaa;
                        font-size: 11px;
                    }

                    .aih-menu-divider {
                        height: 1px;
                        background: #444;
                    }

                    .aih-scan-controls {
                        display: flex;
                        gap: 7px;
                        padding: 10px;
                        background: #202020;
                        border-top: 1px solid #444;
                    }

                    .aih-scan-button {
                        flex: 1;
                        min-width: 0;
                        padding: 8px 5px;
                        border: 1px solid #555;
                        border-radius: 5px;
                        background: #292929;
                        color: #eee !important;
                        font-family: inherit !important;
                        font-size: 11px;
                        cursor: pointer;
                    }

                    .aih-scan-button:hover {
                        background: #3a3a3a;
                    }

                    .aih-scan-button:active {
                        background: #444;
                    }

                    #aih-progress {
                        position: relative;
                        right: auto;
                        bottom: auto;
                        display: flex;
                        flex: 0 1 380px;
                        align-items: center;
                        gap: 12px;
                        width: 380px;
                        max-width: calc(100vw - 78px);
                        min-width: 180px;
                        height: 48px;
                        max-height: 48px;
                        box-sizing: border-box;
                        overflow: hidden;
                        padding: 0 12px;
                        background: #171717 !important;
                        color: #eee !important;
                        border: 1px solid #444;
                        border-radius: 8px;
                        box-shadow: 0 5px 20px rgba(0,0,0,.5);
                        pointer-events: none;
                    }

                    #aih-progress-label {
                        flex: 0 1 auto;
                        min-width: 0;
                        max-width: 65%;
                        margin: 0;
                        overflow: hidden;
                        color: #ddd;
                        font-size: 12px;
                        line-height: 16px;
                        white-space: nowrap;
                        text-overflow: ellipsis;
                    }

                    #aih-progress-track {
                        flex: 1 1 auto;
                        min-width: 40px;
                        height: 5px;
                        overflow: hidden;
                        background: #333;
                        border-radius: 5px;
                    }

                    #aih-progress-bar {
                        width: 0%;
                        height: 100%;
                        background: #4caf50;
                        transition: width .2s ease;
                    }

                    #aih-panel {
                        display: none;
                        position: fixed;
                        inset: 5%;
                        z-index: 2147483647;
                        overflow: auto;
                        padding: 20px;
                        background: #171717 !important;
                        color: #eee !important;
                        font-family: Arial, sans-serif !important;
                        direction: ltr !important;
                        text-align: left !important;
                        color-scheme: dark;
                        unicode-bidi: isolate;
                        border: 1px solid #555;
                        border-radius: 8px;
                        box-shadow: 0 5px 30px rgba(0,0,0,.7);
                    }

                    #aih-panel-close {
                        position: sticky;
                        top: 0;
                        float: right;
                        padding: 7px 12px;
                        border: 1px solid #555;
                        border-radius: 5px;
                        background: #333;
                        color: #fff;
                        cursor: pointer;
                        z-index: 2;
                    }

                    #aih-panel-content {
                        clear: both;
                        padding-top: 15px;
                    }

                    .aih-settings-header {
                        margin: 0 0 15px;
                        font-size: 20px;
                    }

                    .aih-settings-layout {
                        display: flex;
                        gap: 20px;
                        min-height: 300px;
                    }

                    .aih-settings-nav {
                        flex: 0 0 190px;
                        border-right: 1px solid #444;
                        padding-right: 12px;
                    }

                    .aih-settings-nav button {
                        display: block;
                        width: 100%;
                        padding: 10px;
                        margin-bottom: 5px;
                        border: 0;
                        border-radius: 5px;
                        background: transparent;
                        color: #ddd;
                        text-align: left;
                        cursor: pointer;
                    }

                    .aih-settings-nav button:hover,
                    .aih-settings-nav button.active {
                        background: #303030;
                    }

                    .aih-settings-view {
                        flex: 1;
                        min-width: 0;
                    }

                    .aih-settings-empty {
                        padding: 20px;
                        color: #aaa;
                        font-size: 13px;
                    }

                    #aih-root *,
                    #aih-panel * {
                        font-family: Arial, sans-serif !important;
                        direction: ltr !important;
                    }

                    #aih-panel input,
                    #aih-panel select,
                    #aih-panel textarea {
                        box-sizing: border-box;
                        color-scheme: dark;
                        background-color: #222 !important;
                        color: #eee !important;
                        border-color: #555 !important;
                    }

                    #aih-panel select option {
                        background: #222 !important;
                        color: #eee !important;
                    }

                    #aih-panel button {
                        font-family: Arial, sans-serif !important;
                        direction: ltr !important;
                    }

                    @media (max-width: 600px) {
                        #aih-panel {
                            inset: 2%;
                            padding: 12px;
                        }

                        .aih-settings-layout {
                            flex-direction: column;
                        }

                        .aih-settings-nav {
                            flex: none;
                            border-right: 0;
                            border-bottom: 1px solid #444;
                            padding: 0 0 10px;
                        }
                    }
                `
            });

            document.head.appendChild(style);
        }

        // --------------------------------------------------
        // INITIALIZATION
        // --------------------------------------------------

        async initialize() {
            if (this.initialized) {
                return this;
            }

            if (this.destroyed) {
                throw new Error("UIManager has been destroyed.");
            }

            this.injectStyles();
            this.createUI();
            root.addEventListener("aih:storage-connection-state", this.boundStorageConnectionState);

            document.addEventListener(
                "keydown",
                this.boundKeydown
            );

            document.addEventListener(
                "click",
                this.boundDocumentClick
            );

            this.initialized = true;

            this.refreshMenu();

            return this;
        }

        createUI() {
            this.root = this.createElement("div", {
                id: "aih-root"
            });

            // Adopt the button created by the bootstrap.
            let button = document.getElementById("aih-button");
            const bootstrapButtonExists = !!button;

            if (!button) {
                button = this.createElement("button", {
                    id: "aih-button",
                    type: "button",
                    title: "Anonymous Inspector",
                    textContent: "☰"
                });

                // Standalone fallback when no bootstrap button exists.
                button.addEventListener("click", () => {
                    this.toggleMenu();
                });
            }

            this.menu = this.createElement("div", {
                id: "aih-menu"
            });

            this.progress = this.createElement("div", {
                id: "aih-progress"
            });

            this.progressLabel = this.createElement("div", {
                id: "aih-progress-label",
                textContent: "Initializing..."
            });

            const progressTrack = this.createElement("div", {
                id: "aih-progress-track"
            });

            this.progressBar = this.createElement("div", {
                id: "aih-progress-bar"
            });

            progressTrack.appendChild(this.progressBar);

            this.progress.append(
                this.progressLabel,
                progressTrack
            );

            this.panel = this.createElement("div", {
                id: "aih-panel"
            });

            const closeButton = this.createElement("button", {
                id: "aih-panel-close",
                type: "button",
                textContent: "Close"
            });

            this.panelContent = this.createElement("div", {
                id: "aih-panel-content"
            });

            closeButton.addEventListener(
                "click",
                () => this.closePanel()
            );

            this.panel.append(
                closeButton,
                this.panelContent
            );

            this.mainButton = button;

            this.root.append(
                button,
                this.menu,
                this.progress
            );

            document.body.append(
                this.root,
                this.panel
            );

            // Bootstrap styles are no longer needed.
            if (bootstrapButtonExists) {
                const bootstrapStyles =
                    document.getElementById("aih-bootstrap-styles");

                if (bootstrapStyles) {
                    bootstrapStyles.remove();
                }
            }
        }

        // --------------------------------------------------
        // MENU
        // --------------------------------------------------

        toggleMenu() {
            if (!this.menu) return;

            this.menu.style.display =
                this.menu.style.display === "block"
                    ? "none"
                    : "block";
        }

        closeMenu() {
            if (this.menu) {
                this.menu.style.display = "none";
            }
        }

        refreshMenu(options = {}) {
            if (!this.menu) return;

            this.menu.replaceChildren();

            if (this.webAPIConnectionState === "offline") {
                const warning = this.createElement("div", {
                    className: "aih-storage-warning-banner"
                }, [
                    this.createElement("span", { textContent: "⚠" }),
                    this.createElement("div", {}, [
                        this.createElement("strong", { textContent: "WebAPI connection lost" }),
                        "Operational data cannot currently be read or saved. Check the Agent/API connection."
                    ])
                ]);
                this.menu.appendChild(warning);
            }

            const settingsButton = this.createElement("button", {
                className: "aih-menu-item",
                type: "button"
            });

            settingsButton.append(
                this.createElement("span", {
                    className: "aih-menu-icon",
                    textContent: "⚙"
                }),
                this.createElement("div", {
                    className: "aih-menu-details"
                }, [
                    this.createElement("div", {
                        className: "aih-menu-title",
                        textContent: "Settings"
                    }),
                    this.createElement("div", {
                        className: "aih-menu-description",
                        textContent: "Configure Anonymous Inspector"
                    })
                ])
            );

            settingsButton.addEventListener(
                "click",
                () => {
                    this.onOpenSettings();
                    this.closeMenu();
                }
            );

            this.menu.appendChild(settingsButton);

            const modules = this.getModules() || [];

            // Settings remains a permanent top section, even before modules
            // have been started or when no module is currently eligible.
            this.menu.appendChild(
                this.createElement("div", {
                    className: "aih-menu-divider"
                })
            );

            for (const module of modules) {
                const metadata = module.getMetadata();

                const item = this.createElement("button", {
                    className: "aih-menu-item",
                    type: "button"
                });

                const icon = this.createElement("span", {
                    className: "aih-menu-icon",
                    textContent: metadata.icon || "◉"
                });

                const details = this.createElement("div", {
                    className: "aih-menu-details"
                });

                details.append(
                    this.createElement("div", {
                        className: "aih-menu-title",
                        textContent: metadata.title || metadata.id
                    }),
                    this.createElement("div", {
                        className: "aih-menu-description",
                        textContent: metadata.description || ""
                    })
                );

                item.append(icon, details);

                item.addEventListener("click", async () => {
                    try {
                        const isLazyViewer = typeof module.open === "function";
                        const instance = isLazyViewer
                            ? await module.open()
                            : module;

                        if (instance) {
                            if (!isLazyViewer) {
                                await this.onCloseModule();
                            }
                            this.showModule(instance);
                        }
                    } catch (error) {
                        console.error(
                            "[Anonymous Inspector] Viewer activation failed:",
                            metadata.id,
                            error
                        );
                    }
                });

                this.menu.appendChild(item);
            }

            this.menu.appendChild(
                this.createElement("div", {
                    className: "aih-menu-divider"
                })
            );

            const scanControls = this.createElement("div", {
                className: "aih-scan-controls"
            });

            const scanActions = [
                {
                    label: "▶ Play",
                    title: "Continue website scanning",
                    callback: this.onPlayScan
                },
                {
                    label: "■ Stop",
                    title: "Pause website scanning",
                    callback: this.onStopScan
                },
                {
                    label: "↻ Refresh",
                    title: "Clear this website's cache and scan again",
                    callback: this.onRefreshScan
                }
            ];

            for (const action of scanActions) {
                const button = this.createElement("button", {
                    className: "aih-scan-button",
                    type: "button",
                    textContent: action.label,
                    title: action.title
                });

                button.addEventListener("click", async () => {
                    try {
                        await action.callback();
                    } catch (error) {
                        console.error(
                            "[Anonymous Inspector] Scan control failed:",
                            error
                        );
                    }
                });

                scanControls.appendChild(button);
            }

            this.menu.appendChild(scanControls);

            // Rebuilding the settings panel replaces its DOM and invalidates
            // in-flight handlers inside the active settings instance.
            // Callers that only change module state can preserve the live panel;
            // the settings instance then updates its own view after persistence.
            if (
                options.refreshSettingsPanel !== false &&
                this.panelMode === "settings" &&
                this.panel &&
                this.panel.style.display === "block"
            ) {
                this.refreshSettingsPanel();
            }
        }

        // --------------------------------------------------
        // MODULE PANEL
        // --------------------------------------------------

        renderInstance(instance, target) {
            target.replaceChildren();

            try {
                const result = instance.render();

                if (result === null || result === undefined) {
                    return;
                }

                if (result instanceof Node) {
                    target.appendChild(result);
                } else {
                    target.textContent = String(result);
                }
            } catch (error) {
                target.textContent =
                    "Rendering failed: " + error.message;
            }
        }

        showModule(module) {
            if (!this.panelContent || !this.panel) return;

            this.panelMode = "module";

            this.renderInstance(module, this.panelContent);

            this.panel.style.display = "block";
            this.closeMenu();
        }

        closePanel() {
            if (this.panel) {
                this.panel.style.display = "none";
            }

            if (this.panelContent) {
                this.panelContent.replaceChildren();
            }

            if (this.panelMode === "module") {
                this.onCloseModule();
            }

            this.panelMode = null;
            this.activeSettingsId = null;
        }

        // --------------------------------------------------
        // SETTINGS PANEL
        // --------------------------------------------------

        openSettings() {
            if (!this.panel || !this.panelContent) return;

            this.panelMode = "settings";
            this.panel.style.display = "block";
            this.closeMenu();

            this.refreshSettingsPanel();
        }

        refreshSettingsPanel() {
            if (
                this.panelMode !== "settings" ||
                !this.panelContent ||
                !this.panel
            ) {
                return;
            }

            this.panelContent.replaceChildren();

            this.panelContent.appendChild(
                this.createElement("h2", {
                    className: "aih-settings-header",
                    textContent: "Anonymous Inspector Settings"
                })
            );

            const status = this.getSettingsStatus() || {};

            if (status.loading || !status.loaded) {
                this.panelContent.appendChild(
                    this.createElement("div", {
                        className: "aih-settings-empty",
                        textContent: "Loading settings modules..."
                    })
                );

                return;
            }

            const settings = this.getSettings() || [];

            if (!settings.length) {
                this.panelContent.appendChild(
                    this.createElement("div", {
                        className: "aih-settings-empty",
                        textContent: "No settings modules are available."
                    })
                );

                return;
            }

            const layout = this.createElement("div", {
                className: "aih-settings-layout"
            });

            const nav = this.createElement("div", {
                className: "aih-settings-nav"
            });

            const view = this.createElement("div", {
                className: "aih-settings-view"
            });

            layout.append(nav, view);
            this.panelContent.appendChild(layout);

            let selectedButton = null;
            let firstButton = null;

            settings.forEach((instance, index) => {
                const metadata = instance.getMetadata();

                const button = this.createElement("button", {
                    type: "button",
                    textContent:
                        (metadata.icon ? metadata.icon + "  " : "") +
                        (metadata.title || metadata.id)
                });

                button.addEventListener("click", () => {
                    this.showSettingsInstance(
                        instance,
                        button,
                        nav,
                        view
                    );
                });

                nav.appendChild(button);

                if (index === 0) {
                    firstButton = button;
                }

                if (metadata.id === this.activeSettingsId) {
                    selectedButton = button;
                }
            });

            // Preserve the selected settings tab when the menu or module
            // configuration refreshes. Do not jump back to the first tab.
            const targetButton = selectedButton || firstButton;
            if (targetButton) {
                const targetInstance = settings.find(instance =>
                    instance.getMetadata().id === this.activeSettingsId
                ) || settings[0];

                this.showSettingsInstance(
                    targetInstance,
                    targetButton,
                    nav,
                    view
                );
            }
        }

        showSettingsInstance(instance, button, nav, view) {
            this.activeSettingsId = instance?.getMetadata?.().id || null;

            nav.querySelectorAll("button").forEach(item => {
                item.classList.remove("active");
            });

            button.classList.add("active");

            this.renderInstance(instance, view);
        }

        // --------------------------------------------------
        // PROGRESS
        // --------------------------------------------------

        handleStorageConnectionState(event) {
            const detail = event?.detail || {};
            if (!["webapi", "websocket"].includes(detail.provider)) return;

            this.webAPIConnectionProvider = detail.provider;
            this.webAPIConnectionState = detail.state || "unknown";
            this.webAPIConnectionDetail = detail;

            const providerLabel = detail.provider === "websocket" ? "WebSocket" : "WebAPI";
            const offline = this.webAPIConnectionState === "offline" || this.webAPIConnectionState === "disconnected";
            if (this.mainButton) {
                this.mainButton.classList.toggle("aih-storage-offline", offline);
                this.mainButton.title = offline
                    ? providerLabel + " connection lost - operational storage unavailable"
                    : "Anonymous Inspector";
                this.mainButton.setAttribute(
                    "aria-label",
                    offline ? "Warning: " + providerLabel + " connection lost" : "Open menu"
                );
            }

            if (this.menu) {
                this.menu.classList.toggle("aih-storage-offline", offline);
                if (this.menu.style.display === "block") this.refreshMenu();
            }

            if (!offline && detail.state === "online" && detail.failures === 0) {
                console.info("[Anonymous Inspector] " + providerLabel + " connection is available.");
            }
        }

        setScanState(state = {}) {
            const status = state.status || "idle";
            if (this.lastDiagnosticScanStatus !== status) {
                root.AnonymousInspectorDiagnostics?.log("info", "UIManager", "scan-state-changed", { previous: this.lastDiagnosticScanStatus || "unknown", status });
                this.lastDiagnosticScanStatus = status;
            }
            if (!this.mainButton) {
                return;
            }

            const scanning = [
                "running",
                "refreshing"
            ].includes(status);

            this.mainButton.classList.toggle(
                "aih-scanning",
                scanning
            );

            const storageOffline = ["offline", "disconnected"].includes(this.webAPIConnectionState);
            const storageProviderLabel = this.webAPIConnectionProvider === "websocket" ? "WebSocket" : "WebAPI";
            this.mainButton.title = storageOffline
                ? storageProviderLabel + " connection lost - operational storage unavailable"
                : scanning
                    ? "Website scanning in progress"
                    : "Anonymous Inspector";

            this.mainButton.setAttribute(
                "aria-label",
                storageOffline
                    ? "Warning: " + storageProviderLabel + " connection lost"
                    : scanning
                        ? "Website scanning in progress"
                        : "Open menu"
            );
        }

        setProgress(progress = {}) {
            if (!this.progressLabel || !this.progressBar) {
                return;
            }

            const total = Math.max(
                0,
                Number(progress.total) || 0
            );

            const completed = Math.max(
                0,
                Math.min(total, Number(progress.completed) || 0)
            );

            const failed = Math.max(
                0,
                Number(progress.failed) || 0
            );

            const percent = total
                ? Math.round(completed / total * 100)
                : 100;

            const currentModule =
                typeof progress.id === "string"
                    ? progress.id
                    : "";

            const phase = progress.phase || "";
            if (phase) root.AnonymousInspectorDiagnostics?.log("debug", "UIManager", "scan-progress", { total, completed, failed, moduleId: currentModule, phase, percent });

            let message =
                "Scanning modules: " +
                completed + " / " + total +
                " (" + percent + "%)";

            if (currentModule && phase === "started") {
                message += " | Running: " + currentModule;
            } else if (currentModule && phase === "completed") {
                message += " | Completed: " + currentModule;
            }

            if (failed) {
                message += " | Failed: " + failed;
            }

            this.progressLabel.textContent = message;
            this.progressBar.style.width = percent + "%";

            this.progress.style.display =
                completed >= total ? "none" : "flex";
        }

        showProgress(message = "Initializing...") {
            if (!this.progress) return;

            this.progressLabel.textContent = message;
            this.progressBar.style.width = "0%";
            this.progress.style.display = "flex";
        }

        hideProgress() {
            if (this.progress) {
                this.progress.style.display = "none";
            }
        }

        // --------------------------------------------------
        // DOCUMENT EVENTS
        // --------------------------------------------------

        handleKeydown(event) {
            if (event.key === "Escape") {
                this.closePanel();
                this.closeMenu();
            }
        }

        handleDocumentClick(event) {
            if (
                this.root &&
                this.panel &&
                !this.root.contains(event.target) &&
                !this.panel.contains(event.target)
            ) {
                this.closeMenu();
            }
        }

        // --------------------------------------------------
        // STATUS
        // --------------------------------------------------

        getStatus() {
            return {
                initialized: this.initialized,
                destroyed: this.destroyed,
                visiblePanel:
                    !!this.panel &&
                    this.panel.style.display === "block",
                panelMode: this.panelMode,
                menuVisible:
                    !!this.menu &&
                    this.menu.style.display === "block"
            };
        }

        // --------------------------------------------------
        // DESTRUCTION
        // --------------------------------------------------

        async destroy() {
            if (this.destroyed) return;

            document.removeEventListener(
                "keydown",
                this.boundKeydown
            );

            document.removeEventListener(
                "click",
                this.boundDocumentClick
            );
            root.removeEventListener("aih:storage-connection-state", this.boundStorageConnectionState);

            if (this.root) {
                this.root.remove();
            }

            if (this.panel) {
                this.panel.remove();
            }

            const styles = document.getElementById("aih-styles");

            if (styles) {
                styles.remove();
            }

            this.root = null;
            this.menu = null;
            this.panel = null;
            this.panelContent = null;
            this.progress = null;
            this.progressLabel = null;
            this.progressBar = null;
            this.mainButton = null;
            this.webAPIConnectionState = "unknown";
            this.webAPIConnectionDetail = null;
            this.panelMode = null;

            this.initialized = false;
            this.destroyed = true;
        }
    }

    root.AnonymousInspectorUIManager = UIManager;

})(globalThis);
