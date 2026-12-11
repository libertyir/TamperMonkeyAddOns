(function (Framework) {
    "use strict";

    class GitRepositoryInspectorProvider extends Framework.BaseProvider {
        matchesResource(resource) {
            const raw = typeof resource === "string"
                ? resource
                : resource && (resource.url || resource.path || resource.directoryUrl || "");
            if (!raw) return false;

            try {
                return new URL(String(raw), location.href).origin === location.origin;
            } catch {
                return false;
            }
        }

        async getResult(context = {}) {
            let origin;
            try {
                origin = new URL(
                    context.url || context.resource?.url || context.resource?.path || location.href,
                    location.href
                ).origin;
            } catch {
                return null;
            }

            const scope = context.scope || context.directoryUrl || origin + "/";
            const key = [
                "module-result",
                "GitRepositoryInspector_Scanner",
                encodeURIComponent(scope)
            ].join(":");
            const record = await Framework.Storage.getMetadata(key);

            if (
                !record ||
                record.moduleId !== "GitRepositoryInspector_Scanner" ||
                record.scope !== scope ||
                record.schemaVersion !== 1 ||
                !record.data ||
                record.data.available !== true ||
                record.data.repositoryFound !== true ||
                record.data.directoryUrl !== scope ||
                !Array.isArray(record.data.files)
            ) {
                return null;
            }

            try {
                if (new URL(record.data.gitDirectoryUrl).origin !== origin) return null;
            } catch {
                return null;
            }

            return record.data;
        }

        async getStatus(context = {}) {
            const result = await this.getResult(context);
            return {
                available: Boolean(result),
                filesFound: result?.totalFiles || 0,
                scannedAt: result?.scannedAt || null
            };
        }
    }

    Framework.registerProvider("GitRepositoryInspector_Provider", GitRepositoryInspectorProvider);
})(Framework);
