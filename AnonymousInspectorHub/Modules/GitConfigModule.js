(function (Framework) {
    "use strict";

    class GitConfigModule extends Framework.BaseModule {
        static id = "GitConfigModule";
        static title = "Git Config Inspector";
        static description = "Git configuration viewer and resource provider";

        async init() {
            this.available = true;
        }

        render() {
            return null;
        }
    }

    Framework.register(GitConfigModule.id, GitConfigModule);

    Framework.registerDescriptor(GitConfigModule.id, {
        components: [
            {
                id: "GitConfig_Scanner",
                type: "module"
            },
            {
                id: "GitConfig_Viewer",
                type: "module"
            },
            {
                id: "GitConfig_Provider",
                type: "provider"
            }
        ]
    });
})(Framework);
