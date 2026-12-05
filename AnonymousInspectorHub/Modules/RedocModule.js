(function (Framework) {
    "use strict";

    class RedocModule extends Framework.BaseModule {
        static id = "RedocModule";
        static title = "Redoc Inspector";

        async init() {
            this.available = true;
        }

        render() {
            return null;
        }
    }

    Framework.register(RedocModule.id, RedocModule);

    Framework.registerDescriptor(RedocModule.id, {
        components: [
            {
                id: "Redoc_Scanner",
                type: "module"
            },
            {
                id: "Redoc_Viewer",
                type: "module"
            },
            {
                id: "Redoc_Provider",
                type: "provider"
            }
        ]
    });
})(Framework);
