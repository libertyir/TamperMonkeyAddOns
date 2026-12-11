(function (Framework) {
    "use strict";

    class SensitiveDataInspectorModule extends Framework.BaseModule {
        static id = "SensitiveDataInspectorModule";
        static title = "Sensitive Data Inspector";
        static description =
            "Monitor the current page and managed resources for exposed secrets and credentials";
        static icon = "🔐";
        static menuVisibility = "dynamic";

        render() {
            return null;
        }

        async resetForRefresh() {
            const scanner = globalThis.AnonymousInspectorSensitiveData
                ?.instances
                ?.get(location.origin);

            if (scanner) {
                return scanner.resetForRefresh();
            }

            await Framework.Storage.deleteMetadata(
                "sensitive-findings:" + location.origin
            );

            return true;
        }

        getMetadata() {
            return {
                id: SensitiveDataInspectorModule.id,
                title: SensitiveDataInspectorModule.title,
                description: SensitiveDataInspectorModule.description,
                icon: SensitiveDataInspectorModule.icon
            };
        }
    }

    Framework.register(
        SensitiveDataInspectorModule.id,
        SensitiveDataInspectorModule
    );

    Framework.registerDescriptor(SensitiveDataInspectorModule.id, {
        components: [
            { id: "SensitiveData_Blockchain", type: "provider" },
            { id: "SensitiveData_Blockchain_Bitcoin", type: "provider" },
            { id: "SensitiveData_Blockchain_TRON", type: "provider" },
            { id: "SensitiveData_Blockchain_TON", type: "provider" },
            { id: "SensitiveData_Blockchain_Ripple", type: "provider" },
            { id: "SensitiveData_Blockchain_Dogecoin", type: "provider" },
            { id: "SensitiveData_Blockchain_Ethereum", type: "provider" },
            { id: "SensitiveData_Blockchain_Solana", type: "provider" },
            { id: "SensitiveData_PEM", type: "provider" },
            { id: "SensitiveData_JWT", type: "provider" },
            { id: "SensitiveData_Credentials", type: "provider" },
            { id: "SensitiveData_Cloud", type: "provider" },
            { id: "SensitiveData_GitUrl", type: "provider" },
            { id: "SensitiveData_Scanner", type: "module" },
            { id: "SensitiveData_Viewer", type: "module" },
            { id: "SensitiveData_Provider", type: "provider" }
        ]
    });
})(Framework);
