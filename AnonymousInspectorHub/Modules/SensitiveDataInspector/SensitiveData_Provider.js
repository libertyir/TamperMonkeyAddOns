(function (Framework) {
    "use strict";

    class SensitiveData_Provider extends Framework.BaseProvider {
        matchesResource(resource) {
            if (
                !resource ||
                typeof resource !== "object" ||
                (resource.kind !== "site" && resource.type !== "directory")
            ) {
                return false;
            }

            try {
                const resourceUrl = String(
                    resource.url ||
                    resource.path ||
                    resource.directoryUrl ||
                    ""
                );

                return new URL(resourceUrl, location.href).origin === location.origin;
            } catch {
                return false;
            }
        }

        async shouldScan() {
            return true;
        }

        async getResult(context = {}) {
            let origin;

            try {
                origin = new URL(
                    context.url ||
                    context.resource?.url ||
                    location.href
                ).origin;
            } catch {
                return null;
            }

            if (origin !== location.origin) {
                return null;
            }

            const storageKey = "sensitive-findings:" + origin;
            const stored = await Framework.Storage.getMetadata(storageKey);

            if (!stored?.encrypted) {
                return null;
            }

            try {
                const data = await Framework.Crypto.decrypt(stored.encrypted);

                if (
                    !data ||
                    data.version !== 1 ||
                    data.origin !== origin ||
                    !Array.isArray(data.pages)
                ) {
                    return null;
                }

                return {
                    directoryUrl:
                        context.directoryUrl ||
                        context.scope ||
                        origin + "/",
                    page: location.href,
                    scannedAt:
                        data.updatedAt ||
                        stored.updatedAt ||
                        new Date().toISOString(),
                    pages: data.pages
                };
            } catch (error) {
                console.warn(
                    "[SensitiveDataInspector] Cached findings could not be decrypted:",
                    error
                );

                return null;
            }
        }
    }

    Framework.registerProvider(
        "SensitiveData_Provider",
        SensitiveData_Provider
    );
})(Framework);
