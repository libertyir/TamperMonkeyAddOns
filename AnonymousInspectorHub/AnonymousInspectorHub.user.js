// ==UserScript==
// @name         Anonymous Inspector Hub
// @namespace    https://github.com/libertyir/TamperMonkeyAddOns
// @version      1.1.8
// @description  Modular exposure inspectors for public web directories
// @author       libertyir
// @homepageURL  https://github.com/libertyir/TamperMonkeyAddOns
// @match        http://*/*
// @match        https://*/*
// @sandbox      JavaScript
// @run-at       document-idle
// @require      https://libertyir.github.io/TamperMonkeyAddOns/AnonymousInspectorHub/main.js?v=1.5.2
// ==/UserScript==

(function () {
    "use strict";

    if (typeof AnonymousInspector !== "function") {
        console.error("[Anonymous Inspector] Main entry point failed to load.");
        return;
    }

    // Minimal diagnostic mode: render only the floating menu button.
    AnonymousInspector();
})();
