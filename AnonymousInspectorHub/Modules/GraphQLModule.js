(function (Framework) {
    "use strict";

    class GraphQLModule extends Framework.BaseModule {
        static id = "GraphQLModule";
        static title = "GraphQL Inspector";

        async init() {
            this.available = true;
        }

        render() {
            return null;
        }
    }

    Framework.register(GraphQLModule.id, GraphQLModule);

    Framework.registerDescriptor(GraphQLModule.id, {
        components: [
            {
                id: "GraphQL_Scanner",
                type: "module"
            },
            {
                id: "GraphQL_Viewer",
                type: "module"
            },
            {
                id: "GraphQL_Provider",
                type: "provider"
            }
        ]
    });
})(Framework);
