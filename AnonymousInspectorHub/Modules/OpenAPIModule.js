(function (Framework) {
    "use strict";

    class OpenAPIModule extends Framework.BaseModule {
        static id = "OpenAPIModule";
        static title = "OpenAPI Inspector";

        async init() {
            this.available = true;
        }

        render() {
            return null;
        }
    }

    Framework.register(OpenAPIModule.id, OpenAPIModule);

    Framework.registerDescriptor(OpenAPIModule.id, {
        components: [
            {
                id: "OpenAPI_Scanner",
                type: "module"
            },
            {
                id: "OpenAPI_Viewer",
                type: "module"
            },
            {
                id: "OpenAPI_Provider",
                type: "provider"
            }
        ]
    });
})(Framework);
