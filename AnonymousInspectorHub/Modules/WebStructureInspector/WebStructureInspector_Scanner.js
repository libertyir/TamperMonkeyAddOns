(function (Framework) {
    "use strict";

    class WebStructureInspector_Scanner extends Framework.BaseModule {
        static id = "WebStructureInspector_Scanner";
        static title = "Web Structure Scanner";
        static description = "Executes explicit operations requested by the Web Structure form.";
        static icon = "🔎";
        static autoInitialize = true;
        static initializeOnStartup = true;
        static alwaysInitialize = true;
        static keepAliveAfterScan = true;
        static passiveOnly = true;
        static showInMenu = false;
        static scanPolicy = {
            scope: "origin-root",
            defaultTTL: "always"
        };

        constructor(...args) {
            super(...args);
            this.business = null;
        }

        async init() {
            const namespace = globalThis.AnonymousInspectorWebStructure;
            const business = namespace?.business;

            if (!business?.available) {
                throw new Error("Web Structure Business is unavailable.");
            }

            this.business = business;
            business.scanner = this;
            namespace.scanner = this;
            this.available = true;
            return true;
        }

        // The global Start lifecycle must never perform WebStructure scans.
        // Real work is exposed only through the explicit form commands below.
        async scan() {
            return {
                passive: true,
                skipped: true,
                reason: "Use the dedicated Web Structure form actions.",
                origin: location.origin
            };
        }

        scanDirectory(url) {
            return this.business.scanDirectory(url);
        }

        scanAllDirectories() {
            return this.business.scanAllDirectories();
        }

        scanSensitive(url) {
            return this.business.scanSensitive(url);
        }

        runGrabber(url) {
            return this.business.runGrabber(url);
        }

        async destroy() {
            if (this.business?.scanner === this) {
                this.business.scanner = null;
            }

            const namespace = globalThis.AnonymousInspectorWebStructure;
            if (namespace?.scanner === this) namespace.scanner = null;

            this.business = null;
            this.available = false;
        }
    }

    Framework.register(
        WebStructureInspector_Scanner.id,
        WebStructureInspector_Scanner
    );
})(Framework);
