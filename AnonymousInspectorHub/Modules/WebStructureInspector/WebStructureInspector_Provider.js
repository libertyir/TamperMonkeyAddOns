(function (Framework) {
    "use strict";

    class WebStructureInspectorProvider extends Framework.BaseProvider {
        matchesResource(resource) {
            const rawUrl = typeof resource === "string"
                ? resource
                : resource && (
                    resource.url ||
                    resource.path ||
                    resource.directoryUrl ||
                    ""
                );

            if (!rawUrl) {
                return false;
            }

            try {
                const url = new URL(rawUrl, location.href);

                return (
                    url.origin === location.origin &&
                    ["http:", "https:"].includes(url.protocol)
                );
            } catch {
                return false;
            }
        }

        async getResult() {
            const service = Framework.SiteIntelligence;

            if (!service || typeof service.getAllResourceReferences !== "function") {
                return null;
            }

            // Select the in-memory Viewer path; ResourceStore reads the records directly.
            return {
                source: "site-intelligence-memory",
                origin: location.origin
            };
        }
    }

    Framework.registerProvider(
        "WebStructureInspector_Provider",
        WebStructureInspectorProvider
    );
})(Framework);
