(function (Framework) {
    "use strict";

    class AdminPanelModule extends Framework.BaseModule {
        static id = "AdminPanelModule";
        static title = "AdminPanel Inspector";

        async init() {
            this.available = true;
        }

        render() {
            return null;
        }
    }

    Framework.register(AdminPanelModule.id, AdminPanelModule);

    Framework.registerDescriptor(AdminPanelModule.id, {
        components: [
            {
                id: "AdminPanel_Scanner",
                type: "module"
            },
            {
                id: "AdminPanel_Viewer",
                type: "module"
            },
            {
                id: "AdminPanel_Provider",
                type: "provider"
            }
        ]
    });
})(Framework);
