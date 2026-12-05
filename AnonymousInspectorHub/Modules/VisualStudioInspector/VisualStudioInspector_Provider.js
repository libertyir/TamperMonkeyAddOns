(function (Framework) {
    "use strict";

    class VisualStudioInspectorProvider extends Framework.BaseProvider {
        matchesResource(resource) {
            const raw = typeof resource === "string"
                ? resource
                : resource && (resource.url || resource.path || resource.directoryUrl || "");
            if (!raw) return false;
            try { return new URL(String(raw), location.href).origin === location.origin; }
            catch { return false; }
        }

        async getResult(context = {}) {
            let origin;
            try {
                origin = new URL(
                    context.url || context.resource?.url || context.resource?.path || location.href,
                    location.href
                ).origin;
            } catch { return null; }

            const scope = context.scope || context.directoryUrl || origin + "/";
            const key = ["module-result", "VisualStudioInspector_Scanner", encodeURIComponent(scope)].join(":");
            const record = await Framework.Storage.getMetadata(key);
            if (
                !record ||
                record.moduleId !== "VisualStudioInspector_Scanner" ||
                record.scope !== scope ||
                record.schemaVersion !== 1 ||
                !record.data ||
                record.data.available !== true ||
                record.data.workspaceFound !== true ||
                record.data.directoryUrl !== scope ||
                !Array.isArray(record.data.metadataFiles) ||
                !record.data.metadataFiles.length
            ) return null;

            try {
                if (new URL(record.data.workspaceUrl).origin !== origin) return null;
            } catch { return null; }
            return record.data;
        }

        async getStatus(context = {}) {
            const result = await this.getResult(context);
            return {
                available: Boolean(result),
                metadataFiles: result?.metadataFiles?.length || 0,
                sourceFiles: result?.sourceTree?.files?.length || 0,
                scannedAt: result?.scannedAt || null
            };
        }
    }

    Framework.registerProvider("VisualStudioInspector_Provider", VisualStudioInspectorProvider);
})(Framework);
