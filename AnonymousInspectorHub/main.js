(function (root) {
    "use strict";

    let button = null;
    let initializePromise = null;

    // --------------------------------------------------
    // MINIMAL MENU BUTTON
    // --------------------------------------------------

    function createMenuButton() {
        if (button || !document.body) return;

        if (!document.getElementById("aih-bootstrap-styles")) {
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
                    cursor: default;
                    box-shadow: 0 2px 10px rgba(0,0,0,.4);
                }
            `;
            (document.head || document.documentElement).appendChild(style);
        }

        button = document.createElement("button");
        button.id = "aih-button";
        button.type = "button";
        button.title = "Anonymous Inspector Hub (inactive)";
        button.textContent = "☰";
        button.setAttribute("aria-label", "Anonymous Inspector Hub menu");
        button.setAttribute("aria-disabled", "true");
        button.disabled = true;
        document.body.appendChild(button);
    }

    if (document.body) {
        createMenuButton();
    } else {
        document.addEventListener("DOMContentLoaded", createMenuButton, { once: true });
    }

    // --------------------------------------------------
    // ASSET MANAGER ONLY
    // --------------------------------------------------

    function initializeAssetManager() {
        if (initializePromise) return initializePromise;

        const manager = root.AnonymousInspectorAssetManager;
        if (!manager || typeof manager.initialize !== "function") {
            return Promise.reject(new Error("AssetManager is unavailable."));
        }

        initializePromise = manager.initialize().catch(error => {
            initializePromise = null;
            throw error;
        });

        return initializePromise;
    }

    // Existing UserScript entry point. No Kernel or application runtime starts.
    async function AnonymousInspector() {
        createMenuButton();
        return initializeAssetManager();
    }

    root.AnonymousInspector = AnonymousInspector;

})(globalThis);
