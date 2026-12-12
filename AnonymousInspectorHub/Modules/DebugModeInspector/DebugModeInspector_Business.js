(function (Framework) {
    "use strict";

    class DebugModeInspector_Business extends Framework.BaseModule {
        static id = "DebugModeInspector_Business";
        static title = "Debug Mode Business";
        static description = "Handles DebugMode viewer commands.";
        static passiveOnly = true;
        static autoInitialize = true;
        static initializeOnStartup = true;
        static alwaysInitialize = true;
        static showInMenu = false;

        constructor(...args) {
            super(...args);
            this.running = false;
            this.onCommand = null;
        }

        async init() {
            const namespace = globalThis.AnonymousInspectorDebugMode = globalThis.AnonymousInspectorDebugMode || {};
            namespace.business = this;
            this.available = true;
            return true;
        }

        async execute(action) {
            action = String(action || "");
            if (this.running || !["deep-analyze", "clear-data"].includes(action)) return false;

            const analyzer = globalThis.AnonymousInspectorDebugMode?.analyzer;
            if (!analyzer) {
                this.publish(action, "failed", "DebugMode analyzer is unavailable.");
                return false;
            }

            this.running = true;
            this.publish(action, "started");
            try {
                if (action === "deep-analyze") {
                    await analyzer.runDeepAnalysis();
                } else {
                    await analyzer.clearSavedData();
                }
                this.publish(action, "completed");
                return true;
            } catch (error) {
                Framework.Diagnostics?.log("error", "DebugModeInspector_Business", "operation-failed", {
                    action,
                    message: error?.message || String(error)
                });
                this.publish(action, "failed", error?.message || String(error));
                return false;
            } finally {
                this.running = false;
            }
        }

        publish(action, status, message = "") {
            window.dispatchEvent(new CustomEvent("aih:debugmode:operation", {
                detail: { action, status, message, completedAt: status === "started" ? null : new Date().toISOString() }
            }));
        }

        destroy() {
            if (globalThis.AnonymousInspectorDebugMode?.business === this) {
                delete globalThis.AnonymousInspectorDebugMode.business;
            }
        }
    }

    Framework.register(DebugModeInspector_Business.id, DebugModeInspector_Business);
})(Framework);
