(function (root) {
    "use strict";
    class ViewerRegistry {
        constructor(options = {}) {
            if (!options.moduleManager) throw new Error("ViewerRegistry requires ModuleManager.");
            this.moduleManager = options.moduleManager;
        }
        getCandidates() {
            const viewers = [];
            for (const id of this.moduleManager.getRegisteredIds()) {
                try {
                    const ModuleClass = this.moduleManager.get(id);
                    if (typeof ModuleClass !== "function") continue;
                    const prototype = ModuleClass.prototype || {};
                    if (!/(?:_Viewer|Viewer)$/i.test(id) ||
                        typeof prototype.init !== "function" ||
                        typeof prototype.render !== "function") continue;
                    const metadata = typeof ModuleClass.getMetadata === "function"
                        ? ModuleClass.getMetadata() : {};
                    viewers.push(Object.freeze({
                        id,
                        title: metadata.title || ModuleClass.title || id,
                        description: metadata.description || ModuleClass.description || "",
                        icon: metadata.icon || ModuleClass.icon || null,
                        ModuleClass
                    }));
                } catch (error) {
                    console.warn("[Anonymous Inspector] Viewer discovery skipped:", id, error);
                }
            }
            return viewers;
        }
        getAll() {
            return this.getCandidates().map(({ ModuleClass, ...metadata }) => metadata);
        }
        get(id) {
            return this.getCandidates().find(viewer => viewer.id === id) || null;
        }
        isAvailable(id) {
            return Boolean(this.get(id));
        }
        find(resource) {
            if (!resource || typeof resource !== "object") return [];
            return this.getCandidates().filter(viewer => {
                const ModuleClass = viewer.ModuleClass;
                const declaredScope = ModuleClass.resourceScope || ModuleClass.scanPolicy?.scope || "provider";
                const scope = declaredScope === "origin-root" ? "origin-root-directory" : declaredScope;

                // Site-wide dashboards are not actions for individual resources.
                if (scope === "global") return false;

                if (scope === "directory") {
                    if (resource.type !== "directory") return false;
                    try {
                        const url = new URL(resource.url || resource.path || "", location.href);
                        if (url.origin !== location.origin) return false;
                    } catch {
                        return false;
                    }
                } else if (scope === "origin-root-directory") {
                    if (resource.type !== "directory") return false;
                    try {
                        const url = new URL(resource.url || resource.path || "", location.href);
                        if (url.origin !== location.origin || url.pathname !== "/") return false;
                    } catch {
                        return false;
                    }
                } else if (scope !== "provider") {
                    return false;
                }

                const providerId = ModuleClass.providerId;
                if (typeof providerId !== "string" || !providerId.trim()) return false;
                const provider = this.moduleManager.getProvider(
                    providerId,
                    this.moduleManager.getComponentOwner(viewer.id)
                );
                if (!provider || typeof provider.matchesResource !== "function") return false;
                try {
                    return provider.matchesResource(resource) === true;
                } catch (error) {
                    console.warn("[Anonymous Inspector] Provider matching failed:", providerId, error);
                    return false;
                }
            }).map(({ ModuleClass, ...metadata }) => metadata);
        }
    }
    root.AnonymousInspectorViewerRegistry = ViewerRegistry;
})(globalThis);
