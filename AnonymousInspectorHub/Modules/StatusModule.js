(function (Framework) {
    "use strict";

    class StatusModule extends Framework.BaseModule {
        static id = "StatusModule";
        static title = "Status Inspector";

        async init() {
            this.available = true;
        }

        render() {
            return null;
        }
    }

    Framework.register(StatusModule.id, StatusModule);

    Framework.registerDescriptor(StatusModule.id, {
        components: [
            {
                id: "Status_Scanner",
                type: "module"
            },
            {
                id: "Status_Viewer",
                type: "module"
            },
            {
                id: "Status_Provider",
                type: "provider"
            }
        ]
    });
})(Framework);
