(function (Framework) {
    "use strict";

    class GitRepositoryInspectorModule extends Framework.BaseModule {
        static id = "GitRepositoryInspectorModule";
        static title = "Git Repository Inspector";
        static description = "Inspect exposed Git repository metadata without downloading repository objects";
        static icon = "⑂";

        async init() {
            this.available = true;
        }

        render() {
            return null;
        }
    }

    Framework.register(GitRepositoryInspectorModule.id, GitRepositoryInspectorModule);

    Framework.registerDescriptor(GitRepositoryInspectorModule.id, {
        components: [
            {
                id: "GitRepositoryInspector_Scanner",
                type: "module",
                path: "GitRepositoryInspector/GitRepositoryInspector_Scanner.js"
            },
            {
                id: "GitRepositoryInspector_Viewer",
                type: "module",
                path: "GitRepositoryInspector/GitRepositoryInspector_Viewer.js"
            },
            {
                id: "GitRepositoryInspector_Provider",
                type: "provider",
                path: "GitRepositoryInspector/GitRepositoryInspector_Provider.js"
            }
        ]
    });
})(Framework);
