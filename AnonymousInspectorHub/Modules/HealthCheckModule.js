(function (Framework) {
    "use strict";

    class HealthCheckModule extends Framework.BaseModule {
        static id = "HealthCheckModule";
        static title = "HealthCheck Inspector";

        async init() {
            this.available = true;
        }

        render() {
            return null;
        }
    }

    Framework.register(HealthCheckModule.id, HealthCheckModule);

    Framework.registerDescriptor(HealthCheckModule.id, {
        components: [
            {
                id: "HealthCheck_Scanner",
                type: "module"
            },
            {
                id: "HealthCheck_Viewer",
                type: "module"
            },
            {
                id: "HealthCheck_Provider",
                type: "provider"
            }
        ]
    });
})(Framework);
