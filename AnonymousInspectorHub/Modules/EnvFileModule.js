(function (Framework) {
    "use strict";

    class EnvFileModule extends Framework.BaseModule {
        static id = "EnvFileModule";
        static title = "EnvFile Inspector";

        async init() {
            this.available = true;
        }

        render() {
            return null;
        }
    }

    Framework.register(EnvFileModule.id, EnvFileModule);

    Framework.registerDescriptor(EnvFileModule.id, {
        components: [
            {
                id: "EnvFile_Scanner",
                type: "module"
            },
            {
                id: "EnvFile_Viewer",
                type: "module"
            },
            {
                id: "EnvFile_Provider",
                type: "provider"
            }
        ]
    });
})(Framework);
