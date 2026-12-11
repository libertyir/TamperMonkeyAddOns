(function (Framework) {
    "use strict";

    class ScalarModule extends Framework.BaseModule {
        static id = "ScalarModule";
        static title = "Scalar Inspector";

        async init() {
            this.available = true;
        }

        render() {
            return null;
        }
    }

    Framework.register(ScalarModule.id, ScalarModule);

    Framework.registerDescriptor(ScalarModule.id, {
        components: [
            {
                id: "Scalar_Scanner",
                type: "module"
            },
            {
                id: "Scalar_Viewer",
                type: "module"
            },
            {
                id: "Scalar_Provider",
                type: "provider"
            }
        ]
    });
})(Framework);
