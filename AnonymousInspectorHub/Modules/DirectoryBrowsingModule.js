(function (Framework) {
    "use strict";

    class DirectoryBrowsingModule extends Framework.BaseModule {
        static id = "DirectoryBrowsingModule";
        static title = "DirectoryBrowsing Inspector";

        async init() {
            this.available = true;
        }

        render() {
            return null;
        }
    }

    Framework.register(DirectoryBrowsingModule.id, DirectoryBrowsingModule);

    Framework.registerDescriptor(DirectoryBrowsingModule.id, {
        components: [
            {
                id: "DirectoryBrowsing_Scanner",
                type: "module"
            },
            {
                id: "DirectoryBrowsing_Viewer",
                type: "module"
            },
            {
                id: "DirectoryBrowsing_Provider",
                type: "provider"
            }
        ]
    });
})(Framework);
