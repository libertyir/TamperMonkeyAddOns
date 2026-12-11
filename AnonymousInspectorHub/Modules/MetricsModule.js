(function (Framework) {
    "use strict";

    class MetricsModule extends Framework.BaseModule {
        static id = "MetricsModule";
        static title = "Metrics Inspector";

        async init() {
            this.available = true;
        }

        render() {
            return null;
        }
    }

    Framework.register(MetricsModule.id, MetricsModule);

    Framework.registerDescriptor(MetricsModule.id, {
        components: [
            {
                id: "Metrics_Scanner",
                type: "module"
            },
            {
                id: "Metrics_Viewer",
                type: "module"
            },
            {
                id: "Metrics_Provider",
                type: "provider"
            }
        ]
    });
})(Framework);
