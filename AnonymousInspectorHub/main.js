(function (root) {
    "use strict";

    const KERNEL_URL =
        "https://libertyir.github.io/TamperMonkeyAddOns/AnonymousInspectorHub/Core/Kernel.js";

    let kernel = null;
    let loading = null;
    let settingsRequested = false;
    let pendingButtonClick = false;
    let bootstrapButton = null;

    // --------------------------------------------------
    // TAMPERMONKEY API
    // --------------------------------------------------

    // TEMPORARY MEMORY ISOLATION TEST:
    // AssetManager has its own direct GM bindings in AssetManager.js.
    // Every other project component receives inert GM stubs.
    const DIAGNOSTIC_ISOLATION_MODE = true;

    const gmAPI = DIAGNOSTIC_ISOLATION_MODE
        ? {
            getValue: (_key, fallback) => fallback,
            setValue: () => undefined,
            deleteValue: () => undefined,
            listValues: () => [],
            xmlHttpRequest: null,
            setClipboard: null,
            registerMenuCommand: null
        }
        : {
            getValue:
                typeof GM_getValue === "function"
                    ? GM_getValue
                    : null,

            setValue:
                typeof GM_setValue === "function"
                    ? GM_setValue
                    : null,

            deleteValue:
                typeof GM_deleteValue === "function"
                    ? GM_deleteValue
                    : null,

            listValues:
                typeof GM_listValues === "function"
                    ? GM_listValues
                    : null,

            xmlHttpRequest:
                typeof GM_xmlhttpRequest === "function"
                    ? GM_xmlhttpRequest
                    : null,

            setClipboard:
                typeof GM_setClipboard === "function"
                    ? GM_setClipboard
                    : null,

            registerMenuCommand:
                typeof GM_registerMenuCommand === "function"
                    ? GM_registerMenuCommand
                    : null
        };

    // --------------------------------------------------
    // IMMEDIATE FLOATING BUTTON
    // --------------------------------------------------

    function createBootstrapButton() {
        if (bootstrapButton || !document.body) return;

        const style = document.createElement("style");

        style.id = "aih-bootstrap-styles";
        style.textContent = `
            #aih-button {
                position: fixed;
                right: 20px;
                bottom: 20px;
                z-index: 2147483646;
                width: 44px;
                height: 44px;
                display: flex;
                align-items: center;
                justify-content: center;
                border: 1px solid #555;
                border-radius: 50%;
                background: #222;
                color: #fff;
                font-size: 22px;
                font-family: Arial, sans-serif !important;
                direction: ltr !important;
                text-align: center !important;
                color-scheme: dark;
                cursor: pointer;
                box-shadow: 0 2px 10px rgba(0,0,0,.4);
            }
        `;

        document.head.appendChild(style);

        bootstrapButton = document.createElement("button");

        bootstrapButton.id = "aih-button";
        bootstrapButton.type = "button";
        bootstrapButton.title = "Anonymous Inspector";
        bootstrapButton.textContent = "☰";
        bootstrapButton.setAttribute("aria-label", "Open menu");

        bootstrapButton.addEventListener("click", () => {
            if (
                kernel &&
                kernel.uiManager &&
                kernel.uiManager.initialized
            ) {
                kernel.uiManager.toggleMenu();
                return;
            }

            pendingButtonClick = true;
        });

        document.body.appendChild(bootstrapButton);
    }

    if (document.body) {
        createBootstrapButton();
    } else {
        document.addEventListener(
            "DOMContentLoaded",
            createBootstrapButton,
            { once: true }
        );
    }

    // --------------------------------------------------
    // SETTINGS COMMAND
    // --------------------------------------------------

    function openSettingsWhenReady() {
        if (!kernel) return;

        if (
            kernel.uiManager &&
            kernel.uiManager.initialized
        ) {
            if (settingsRequested) {
                settingsRequested = false;
                kernel.uiManager.openSettings();
                return;
            }

            if (pendingButtonClick && kernel.state === "running") {
                pendingButtonClick = false;
                kernel.uiManager.toggleMenu();
            }
        }
    }

    function requestSettings() {
        settingsRequested = true;

        if (
            kernel &&
            kernel.uiManager &&
            kernel.uiManager.initialized
        ) {
            openSettingsWhenReady();
            return;
        }

        startApplication().catch(error => {
            console.error(
                "[Anonymous Inspector] Settings initialization failed:",
                error
            );
        });
    }

    // Register Settings immediately.
    if (gmAPI.registerMenuCommand) {
        gmAPI.registerMenuCommand(
            "Anonymous Inspector Hub - Settings",
            requestSettings
        );

        gmAPI.registerMenuCommand = null;
    }

    // --------------------------------------------------
    // KERNEL LOADER
    // --------------------------------------------------

    async function loadKernel() {
        if (kernel) return kernel;
        if (loading) return loading;

        loading = Promise.resolve().then(() => {
            const assetManager = root.AnonymousInspectorAssetManager;

            if (
                !assetManager ||
                !assetManager.initialized ||
                typeof assetManager.getText !== "function"
            ) {
                throw new Error("AssetManager is not initialized.");
            }

            const source = assetManager.getText("Core/Kernel.js");

            if (typeof source !== "string" || !source.trim()) {
                throw new Error("Kernel.js is missing from the asset cache.");
            }

            const KernelClass = new Function(
                source +
                "\nreturn globalThis.AnonymousInspectorKernel;" +
                "\n//# sourceURL=" + KERNEL_URL
            )();

            if (typeof KernelClass !== "function") {
                throw new Error("Kernel class could not be loaded.");
            }

            kernel = new KernelClass({
                version: "2.0.0",
                gm: gmAPI,
                assetManager
            });

            kernel.onUIReady = openSettingsWhenReady;
            root.AIHKernel = kernel;

            return kernel;
        });

        try {
            return await loading;
        } catch (error) {
            loading = null;
            throw error;
        }
    }

    // --------------------------------------------------
    // APPLICATION STARTUP
    // --------------------------------------------------

    let startupPromise = null;
    let configuredModuleIds = [];

    async function startApplication() {
        if (startupPromise) return startupPromise;

        startupPromise = (async () => {
            const assetManager = root.AnonymousInspectorAssetManager;

            if (!assetManager || typeof assetManager.initialize !== "function") {
                throw new Error("AssetManager is unavailable.");
            }

            await assetManager.initialize();

            const instance = await loadKernel();

            // Diagnostic isolation: initialize the shell only. No modules,
            // scanners, viewers, providers or module descriptors are loaded.
            const moduleIds = DIAGNOSTIC_ISOLATION_MODE
                ? []
                : configuredModuleIds;

            const result = await instance.start(...moduleIds);

            if (DIAGNOSTIC_ISOLATION_MODE) {
                console.warn(
                    "[AIH Diagnostic] Isolation mode active: " +
                    "only AssetManager has real GM access; all modules are disabled."
                );
            }

            return result;
        })();

        try {
            return await startupPromise;
        } catch (error) {
            startupPromise = null;
            throw error;
        }
    }

    // --------------------------------------------------
    // PUBLIC ENTRY POINT
    // --------------------------------------------------

    async function AnonymousInspector(...moduleIds) {
        configuredModuleIds =
            moduleIds.length === 1 &&
            Array.isArray(moduleIds[0])
                ? moduleIds[0]
                : moduleIds;

        try {
            const result = await startApplication();

            openSettingsWhenReady();

            return result;

        } catch (error) {
            console.error(
                "[Anonymous Inspector] Startup failed:",
                error
            );

            throw error;
        }
    }

    root.AnonymousInspector = AnonymousInspector;

})(globalThis);