(function (Framework) {
    "use strict";

    class GitRepositoryInspectorViewer extends Framework.BaseModule {
        static id = "GitRepositoryInspector_Viewer";
        static title = "Git Repository Inspector";
        static description = "Repository refs, HEAD and exposed Git metadata";
        static icon = "⑂";
        static providerId = "GitRepositoryInspector_Provider";

        constructor() {
            super();
            this.result = null;
        }

        async init(context = {}) {
            const data = context.result;
            if (
                !data ||
                data.repositoryFound !== true ||
                !Array.isArray(data.files) ||
                data.files.length === 0
            ) {
                // The menu entry is temporarily forced for diagnosis.
                // A missing scan result should produce an informative empty
                // viewer, not make ViewerHost treat activation as a failure.
                this.result = null;
                this.available = true;
                return;
            }

            this.result = {
                scannedAt: data.scannedAt || null,
                gitDirectoryUrl: data.gitDirectoryUrl,
                head: data.head || null,
                currentCommit: data.currentCommit || null,
                branches: Array.isArray(data.branches) ? data.branches : [],
                tags: Array.isArray(data.tags) ? data.tags : [],
                files: data.files.filter(file =>
                    file &&
                    typeof file.path === "string" &&
                    typeof file.content === "string" &&
                    typeof file.url === "string"
                )
            };
            this.available = true;
        }

        element(tag, text, style) {
            return Framework.createElement(tag, {
                textContent: text,
                ...(style ? { style } : {})
            });
        }

        render() {
            if (!this.result) {
                return this.element(
                    "div",
                    "Git Repository Inspector is visible, but no valid scan result is available yet. Run the scanner to determine whether repository metadata is exposed."
                );
            }

            const root = Framework.createElement("div");
            root.append(
                this.element("h2", "Git Repository Inspector"),
                this.element("p", "Exposed Git metadata found at " + this.result.gitDirectoryUrl),
                this.element("p", "Last scan: " + (this.result.scannedAt || "unknown"))
            );

            const headText = this.result.head?.symbolic
                ? "HEAD → " + this.result.head.ref
                : this.result.head?.commit
                    ? "Detached HEAD → " + this.result.head.commit
                    : "HEAD is not accessible; repository identified from other metadata files.";
            root.append(this.element("h3", "Repository HEAD"), this.element("p", headText));

            if (this.result.currentCommit) {
                root.append(this.element("p", "Current commit: " + this.result.currentCommit));
            }

            root.append(
                this.element("h3", "References"),
                this.element("p", "Branches: " + this.result.branches.length +
                    " | Tags: " + this.result.tags.length)
            );

            const refs = [...this.result.branches, ...this.result.tags];
            if (refs.length) {
                const list = Framework.createElement("ul");
                for (const item of refs) {
                    list.appendChild(this.element("li", item.ref + " — " + item.commit));
                }
                root.appendChild(list);
            }

            root.append(
                this.element("h3", "Discovered metadata"),
                this.element("p", this.result.files.length + " metadata files accessible")
            );

            const table = Framework.createElement("table", {
                style: "width:100%;border-collapse:collapse;table-layout:fixed"
            });
            const header = Framework.createElement("tr");
            for (const label of ["Path", "Size", "Content"]) {
                header.appendChild(this.element("th", label,
                    "padding:8px;text-align:left;border-bottom:1px solid #666"));
            }
            table.appendChild(header);

            for (const file of this.result.files) {
                const row = Framework.createElement("tr");
                const pathCell = this.element("td", file.path, "padding:8px;border-bottom:1px solid #333;overflow-wrap:anywhere");
                const sizeCell = this.element("td", file.size + " B", "padding:8px;border-bottom:1px solid #333");
                const contentCell = Framework.createElement("td", {
                    style: "padding:8px;border-bottom:1px solid #333"
                });
                const details = Framework.createElement("details");
                const summary = this.element("summary", "Preview");
                const pre = this.element("pre", file.content, [
                    "white-space:pre-wrap",
                    "overflow-wrap:anywhere",
                    "max-height:260px",
                    "overflow:auto",
                    "padding:10px",
                    "background:#111",
                    "border:1px solid #444"
                ].join(";"));
                details.append(summary, pre);
                const link = Framework.createElement("a", {
                    href: file.url,
                    target: "_blank",
                    rel: "noopener noreferrer",
                    textContent: "Open"
                });
                contentCell.append(details, link);
                row.append(pathCell, sizeCell, contentCell);
                table.appendChild(row);
            }

            root.appendChild(table);
            root.appendChild(this.element("p",
                "Safety boundary: this inspector reads only Git metadata files. It does not download loose objects, pack files, repository source files, or recursively enumerate the site."
            ));
            return root;
        }

        destroy() {
            this.result = null;
        }
    }

    Framework.register(GitRepositoryInspectorViewer.id, GitRepositoryInspectorViewer);
})(Framework);
