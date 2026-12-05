(function (Framework) {
    "use strict";

    class ApiDocsModule extends Framework.BaseModule {
        static id = "ApiDocsModule";
        static title = "ApiDocs Inspector";

        async init() {
            this.available = true;
        }

        render() {
            return null;
        }
    }

    Framework.register(ApiDocsModule.id, ApiDocsModule);

    Framework.registerDescriptor(ApiDocsModule.id, {
        components: [
            {
                id: "ApiDocs_Scanner",
                type: "module"
            },
            {
                id: "ApiDocs_Viewer",
                type: "module"
            },
            {
                id: "ApiDocs_Provider",
                type: "provider"
            }
        ]
    });
})(Framework);
