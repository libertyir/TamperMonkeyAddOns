(function (Framework) {
    "use strict";

    class PhpInfoModule extends Framework.BaseModule {
        static id = "PhpInfoModule";
        static title = "PhpInfo Inspector";

        async init() {
            this.available = true;
        }

        render() {
            return null;
        }
    }

    Framework.register(PhpInfoModule.id, PhpInfoModule);

    Framework.registerDescriptor(PhpInfoModule.id, {
        components: [
            {
                id: "PhpInfo_Scanner",
                type: "module"
            },
            {
                id: "PhpInfo_Viewer",
                type: "module"
            },
            {
                id: "PhpInfo_Provider",
                type: "provider"
            }
        ]
    });
})(Framework);
