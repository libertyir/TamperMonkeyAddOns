(function (Framework) {
    "use strict";

    class CommonTestFilesModule extends Framework.BaseModule {
        static id = "CommonTestFilesModule";
        static title = "CommonTestFiles Inspector";

        async init() {
            this.available = true;
        }

        render() {
            return null;
        }
    }

    Framework.register(CommonTestFilesModule.id, CommonTestFilesModule);

    Framework.registerDescriptor(CommonTestFilesModule.id, {
        components: [
            {
                id: "CommonTestFiles_Scanner",
                type: "module"
            },
            {
                id: "CommonTestFiles_Viewer",
                type: "module"
            },
            {
                id: "CommonTestFiles_Provider",
                type: "provider"
            }
        ]
    });
})(Framework);
