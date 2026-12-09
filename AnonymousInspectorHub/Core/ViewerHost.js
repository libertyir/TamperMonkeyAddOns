(function (root) {
    "use strict";
    class ViewerHost {
        constructor(options = {}) {
            if (!options.registry || !options.moduleManager) {
                throw new Error("ViewerHost requires ViewerRegistry and ModuleManager.");
            }
            this.registry = options.registry;
            this.moduleManager = options.moduleManager;
            this.current = null;
        }
        async open(id, context = {}) {
            const startedAt = Date.now();
            root.AnonymousInspectorDiagnostics?.log("info", "ViewerHost", "viewer-open-started", { viewerId: id, hasProvidedResult: Boolean(context.result) });
            if (this.current) await this.close();
            const viewer = this.registry.get(id);
            if (!viewer) throw new Error("Viewer is not available: " + id);
            let instance = null;
            let managed = true;
            try {
                const providerId = viewer.ModuleClass.providerId;
                let result = context.result || null;
                const provider = typeof providerId === "string" && providerId.trim()
                    ? this.moduleManager.getProvider(providerId, this.moduleManager.getComponentOwner(id))
                    : null;

                if (!result && provider && typeof provider.getResult === "function") {
                    result = await provider.getResult(context);
                }

                if (result) {
                    managed = false;
                    instance = new viewer.ModuleClass();
                    await instance.init({ ...context, result });
                } else {
                    instance = await this.moduleManager.initialize(id, context);
                }
                if (!instance || instance.available === false) {
                    throw new Error("Viewer initialization failed: " + id);
                }
                this.current = { id, instance, context, managed };
                root.AnonymousInspectorDiagnostics?.log("info", "ViewerHost", "viewer-opened", { viewerId: id, durationMs: Date.now() - startedAt, managed, available: instance.available !== false });
                return {
                    id,
                    metadata: {
                        id: viewer.id,
                        title: viewer.title,
                        description: viewer.description,
                        icon: viewer.icon
                    },
                    instance,
                    content: typeof instance.render === "function" ? instance.render() : null
                };
            } catch (error) {
                root.AnonymousInspectorDiagnostics?.log("error", "ViewerHost", "viewer-open-failed", { viewerId: id, durationMs: Date.now() - startedAt, message: error?.message || String(error) });
                if (instance && typeof instance.destroy === "function") {
                    try { await instance.destroy(); } catch { }
                }
                throw error;
            }
        }
        async close() {
            const current = this.current;
            this.current = null;
            if (!current) return false;
            root.AnonymousInspectorDiagnostics?.log("info", "ViewerHost", "viewer-closed", { viewerId: current.id });
            if (!current.managed && current.instance &&
                typeof current.instance.destroy === "function") {
                await current.instance.destroy();
            }
            return true;
        }
        getCurrent() {
            return this.current ? { id: this.current.id, context: this.current.context } : null;
        }
    }
    root.AnonymousInspectorViewerHost = ViewerHost;
})(globalThis);
