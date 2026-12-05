(function (Framework) {
    "use strict";

    class ServerInfoModule extends Framework.BaseModule {
        static id = "ServerInfoModule";
        static title = "ServerInfo Inspector";

        async init() {
            this.available = true;
        }

        render() {
            return null;
        }
    }

    Framework.register(ServerInfoModule.id, ServerInfoModule);

    Framework.registerDescriptor(ServerInfoModule.id, {
        components: [
            {
                id: "ServerInfo_Scanner",
                type: "module"
            },
            {
                id: "ServerInfo_Viewer",
                type: "module"
            },
            {
                id: "ServerInfo_Provider",
                type: "provider"
            }
        ]
    });
})(Framework);
