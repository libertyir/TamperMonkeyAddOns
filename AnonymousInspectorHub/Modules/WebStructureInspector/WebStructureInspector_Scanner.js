(function (Framework) {
    "use strict";

    class WebStructureInspectorScanner extends Framework.BaseModule {
        static id = "WebStructureInspector_Scanner";
        static autoInitialize = true;
        static initializeOnStartup = true;
        static alwaysInitialize = true;
        static showInMenu = false;
        static keepAliveAfterScan = true;
        static passiveOnly = true;

        static scanPolicy = {
            scope: "origin-root",
            defaultTTL: "7d"
        };

        // Manifest asset IDs are the only dependency identifiers.
        static dependencies = [
            "Modules_WebStructureInspectorModule_WebStructureInspector.ResourceStore",
            "Modules_WebStructureInspectorModule_WebStructureInspector.ResourceAnalyzer",
            "Modules_WebStructureInspectorModule_WebStructureInspector.Collector",
            "Modules_WebStructureInspectorModule_WebStructureInspector.DirectoryScanner",
            "Modules_WebStructureInspectorModule_WebStructureInspector.SensitiveScanner"
        ];

        constructor() {
            super();

            this.cancelled = false;
            this.module = null;
            this.directoryScanner = null;
            this.sensitiveScanner = null;
            this.collector = null;
        }

        async loadDependencies() {
            const namespace = globalThis.AnonymousInspectorWebStructure;

            for (const assetId of WebStructureInspectorScanner.dependencies) {
                const current = globalThis.AnonymousInspectorWebStructure;

                if (
                    current &&
                    current.ResourceStore &&
                    current.ResourceAnalyzer &&
                    current.Collector &&
                    current.DirectoryScanner &&
                    current.SensitiveScanner
                ) {
                    break;
                }

                const source = Framework.getAssetTextById(assetId);

                if (typeof source !== "string" || !source.trim()) {
                    throw new Error(
                        "Unable to load Web Structure dependency asset: " + assetId
                    );
                }

                new Function(
                    "Framework",
                    source + "\n//# sourceURL=asset://" + assetId
                )(Framework);
            }

            const ns = globalThis.AnonymousInspectorWebStructure ||
                namespace;

            const required = [
                "ResourceStore",
                "ResourceAnalyzer",
                "Collector",
                "DirectoryScanner",
                "SensitiveScanner"
            ];

            for (const name of required) {
                if (typeof ns?.[name] !== "function") {
                    throw new Error(
                        "Web Structure component is unavailable: " + name
                    );
                }
            }

            return ns;
        }

        async loadSettings() {
            const defaults = {
                sensitiveScope: "both",
                grabberScope: "same-origin",
                sensitiveDetection: "both"
            };

            const saved = await Framework.Storage.getMetadata(
                "web-structure-settings:" + location.origin
            );

            return {
                ...defaults,
                ...(saved && typeof saved === "object" ? saved : {})
            };
        }

        // WebStructure is a passive observer during the global Start lifecycle.
        // Directory Browsing, Sensitive Search and Grabber are invoked only
        // by their dedicated controls in the WebStructure form.
        // Keep this scanner component passive so a generic scan request can
        // never trigger those operations implicitly.
        async scan() {
            return {
                passive: true,
                skipped: true,
                reason: "WebStructure operations require an explicit form action.",
                origin: location.origin,
                capturedAt: new Date().toISOString()
            };
        }

        async stop() {
            this.cancelled = true;

            if (this.directoryScanner) {
                this.directoryScanner.stop();
            }

            if (this.collector) {
                this.collector.stop();
            }
        }

        async destroy() {
            await this.stop();

            this.module = null;
            this.directoryScanner = null;
            this.sensitiveScanner = null;
            this.collector = null;
        }
    }

    Framework.register(
        WebStructureInspectorScanner.id,
        WebStructureInspectorScanner
    );
})(Framework);
