(function (root) {
    "use strict";

    const ns = root.AnonymousInspectorWebStructure =
        root.AnonymousInspectorWebStructure || {};

    class UIManager {
        constructor(module) {
            this.module = module;
            this.filter = "all";
            this.search = "";
            this.expanded = new Set(["/"]);
            this.currentDirectory = module.currentDirectory;
            this.lastRoot = null;
            this.treeRecords = null;
            this.treeCache = null;
            this.sensitiveCache = new WeakMap();
            this.rootVisibleLimit = 200;
            this.busy = false;
            this.activeViewer = null;
        }

        el(tag, attributes = {}, text = null) {
            const element = Framework.createElement(tag, attributes);

            if (text !== null) {
                element.textContent = String(text);
            }

            return element;
        }

        button(label, callback, className = "") {
            const attributes = {
                type: "button",
                className: "wsi-button " + className
            };

            if (this.busy || this.module.operation) {
                attributes.disabled = true;
            }

            const button = this.el("button", attributes, label);
            button.addEventListener("click", callback);
            return button;
        }

        async execute(callback) {
            if (this.busy) return;

            this.busy = true;
            this.refresh();

            try {
                const resourceScanner = Framework.ResourceScanner;
                if (typeof resourceScanner.withActive === "function") {
                    await resourceScanner.withActive(callback);
                } else {
                    await callback();
                }
            } catch (error) {
                this.module.lastError =
                    error && error.message
                        ? error.message
                        : "Operation failed.";
            } finally {
                this.busy = false;
                this.refresh();
            }
        }

        hasSensitive(node) {
            // Only confirmed content findings qualify for Sensitive Only.
            // A sensitive-looking filename or a denied/unverified probe is
            // metadata, not a confirmed exposure.
            const tags = node.record?.tags || node.tags || [];
            return tags.includes("sensitive-confirmed");
        }

        containsSensitive(node) {
            if (this.sensitiveCache.has(node)) {
                return this.sensitiveCache.get(node);
            }

            let found = this.hasSensitive(node);
            if (!found && node.children instanceof Map) {
                for (const child of node.children.values()) {
                    if (this.containsSensitive(child)) {
                        found = true;
                        break;
                    }
                }
            }

            this.sensitiveCache.set(node, found);
            return found;
        }

        shouldRenderNode(node) {
            return this.filter !== "sensitive" ||
                this.containsSensitive(node);
        }

        containsSearch(node) {
            if (node.name.toLowerCase().includes(
                this.search.toLowerCase()
            )) {
                return true;
            }

            for (const child of node.children.values()) {
                if (this.containsSearch(child)) return true;
            }

            return false;
        }

        getIcon(node) {
            if ((node.tags || []).includes("api-endpoint")) return "🔌";
            if (this.containsSensitive(node)) return "⚠";
            if (node.type === "directory") return "📁";
            if (node.type === "api-endpoint") return "🔌";
            if (node.type === "endpoint" || node.type === "web-address" ||
                node.type === "route") return "🌐";
            if (node.type === "page" || node.type === "html") return "📃";
            if (node.type === "javascript") return "📜";
            if (node.type === "stylesheet") return "🎨";
            if (node.type === "image") return "🖼";
            if (node.type === "font") return "🔤";
            if (node.type === "executable") return "⚙";

            return "📄";
        }

        getStatusLabel(node) {
            if ((node.tags || []).includes("api-endpoint")) return "API Endpoint";
            if ((node.tags || []).includes("sensitive-confirmed")) {
                return "Sensitive Confirmed";
            }

            if (this.hasSensitive(node)) return "Sensitive Type";
            if ((node.tags || []).includes("directory-browsing-disabled")) return "Browsing Disabled (403)";
            if ((node.tags || []).includes("directory-listing")) return "Directory Listing";
            if (node.type === "api-endpoint") return "API Endpoint";
            if (node.type === "endpoint" || node.type === "web-address" || node.type === "route") return "Web Address";
            if (node.type === "page") return "Web Page";
            if (node.status === "confirmed") return "Confirmed";
            if (node.status === "verified") return "Verified";
            if (node.status === "guessed") return "Guessed";
            if (node.status === "inferred") return "Inferred";

            return "Observed";
        }

        getStatusClass(node) {
            if ((node.tags || []).includes("sensitive-confirmed")) {
                return "wsi-danger";
            }

            if (this.hasSensitive(node)) return "wsi-warning";
            if ((node.tags || []).includes("directory-browsing-disabled")) return "wsi-warning";
            if (node.status === "confirmed") return "wsi-success";
            if (node.status === "verified") return "wsi-success";
            if (node.status === "guessed") return "wsi-info";
            if (node.status === "inferred") return "wsi-info";

            return "wsi-muted";
        }

        createStyles() {
            const style = this.el("style");

            style.textContent = `
                .wsi-root {
                    color:inherit;
                    font-size:13px;
                    line-height:1.5;
                }

                .wsi-toolbar {
                    display:flex;
                    flex-wrap:wrap;
                    align-items:center;
                    gap:7px;
                    margin:10px 0;
                }

                .wsi-button {
                    border:1px solid rgba(128,128,128,.45);
                    border-radius:5px;
                    padding:7px 10px;
                    color:inherit;
                    background:transparent;
                    cursor:pointer;
                }

                .wsi-button:hover {
                    background:rgba(128,128,128,.15);
                }

                .wsi-button:disabled {
                    opacity:.5;
                    cursor:wait;
                }

                .wsi-small {
                    padding:3px 6px;
                    font-size:11px;
                }

                .wsi-viewer-button {
                    display:inline-flex;
                    align-items:center;
                    gap:5px;
                    border-color:rgba(105,168,223,.55);
                    font-weight:600;
                }

                .wsi-viewer-button:hover {
                    border-color:rgba(105,168,223,.9);
                    background:rgba(105,168,223,.12);
                }

                .wsi-path {
                    overflow-wrap:anywhere;
                    opacity:.75;
                    margin:8px 0;
                    font-family:monospace;
                }

                .wsi-alert,.wsi-review {
                    padding:10px;
                    margin:10px 0;
                    border-radius:5px;
                    font-weight:600;
                }

                .wsi-alert {
                    border:1px solid #c44;
                    background:rgba(190,35,35,.12);
                    color:#e77;
                }

                .wsi-review {
                    border:1px solid #c99a37;
                    background:rgba(190,145,35,.10);
                    color:#d9b45d;
                }

                .wsi-node-row {
                    display:flex;
                    align-items:center;
                    flex-wrap:wrap;
                    gap:5px;
                    min-height:30px;
                    border-bottom:1px solid rgba(128,128,128,.12);
                }

                .wsi-toggle {
                    width:20px;
                    border:0;
                    background:transparent;
                    color:inherit;
                    cursor:pointer;
                }

                .wsi-name {
                    border:0;
                    background:transparent;
                    color:inherit;
                    cursor:pointer;
                    text-align:left;
                    overflow-wrap:anywhere;
                }

                .wsi-tag {
                    display:inline-block;
                    padding:1px 5px;
                    border-radius:4px;
                    font-size:10px;
                    border:1px solid currentColor;
                }

                .wsi-danger { color:#ff6666; }
                .wsi-warning { color:#d7a63d; }
                .wsi-success { color:#69b77a; }
                .wsi-info { color:#69a8df; }
                .wsi-muted { color:#999; }

                .wsi-search {
                    min-width:150px;
                    flex:1;
                    padding:7px;
                    border:1px solid rgba(128,128,128,.4);
                    border-radius:5px;
                    background:transparent;
                    color:inherit;
                }

                .wsi-tree {
                    margin-top:10px;
                    overflow:auto;
                    max-height:65vh;
                }

                .wsi-api-results {
                    margin:12px 0;
                    padding:9px;
                    border:1px solid rgba(105,168,223,.35);
                    border-radius:6px;
                    overflow-wrap:anywhere;
                }
                .wsi-api-results code { font-family:monospace; }
                .wsi-muted { opacity:.7; }
                .wsi-error {
                    color:#ff7777;
                    margin:8px 0;
                }

                .wsi-operation {
                    opacity:.75;
                    margin:8px 0;
                }
            `;

            return style;
        }

        getDisplayName(value) {
            let fullName = String(value || "");
            try { fullName = decodeURIComponent(fullName); } catch { }
            const characters = Array.from(fullName);
            return { fullName, displayName: characters.length > 25 ? characters.slice(0, 24).join("") + "…" : fullName };
        }

        renderNode(node, depth = 0) {
            if (!this.shouldRenderNode(node)) return null;

            const wrapper = this.el("div", {
                className: "wsi-node"
            });

            const row = this.el("div", {
                className: "wsi-node-row",
                style: "padding-left:" + (depth * 18) + "px"
            });

            const isDirectory = node.type === "directory";
            const hasChildren = node.children.size > 0;
            const expanded = this.expanded.has(node.path);

            const toggle = this.el("button", {
                type: "button",
                className: "wsi-toggle"
            }, isDirectory && hasChildren
                ? (expanded ? "▾" : "▸")
                : " ");

            if (isDirectory && hasChildren) {
                toggle.addEventListener("click", () => {
                    if (expanded) {
                        this.expanded.delete(node.path);
                    } else {
                        this.expanded.add(node.path);
                    }

                    this.refresh();
                });
            } else {
                toggle.disabled = true;
            }

            const display = this.getDisplayName(node.name);
            const name = this.el("button", {
                type: "button",
                className: "wsi-name",
                title: display.fullName
            }, this.getIcon(node) + " " + display.displayName);

            name.addEventListener("click", () => {
                if (isDirectory) {
                    this.currentDirectory = node.url;
                    this.module.currentDirectory = node.url;
                    this.expanded.add(node.path);
                    this.refresh();
                } else {
                    window.open(node.url, "_blank", "noopener");
                }
            });

            const status = this.el("span", {
                className: "wsi-tag " + this.getStatusClass(node)
            }, this.getStatusLabel(node));

            row.append(toggle, name, status);

            if (isDirectory) {
                row.append(
                    this.button(
                        "Scan",
                        () => this.execute(() =>
                            this.module.scanner.scanDirectory(node.url)
                        ),
                        "wsi-small"
                    ),
                    this.button(
                        "Sensitive",
                        () => this.execute(() =>
                            this.module.scanner.scanSensitive(node.url)
                        ),
                        "wsi-small"
                    )
                );
            }

            // Match viewers against each resource, including directories.
            // Resolve the viewer scope to this directory or the file's parent.
            let viewerScope;
            try {
                const scopeUrl = new URL(node.url, location.href);
                scopeUrl.search = "";
                scopeUrl.hash = "";
                if (isDirectory) {
                    if (!scopeUrl.pathname.endsWith("/")) {
                        scopeUrl.pathname += "/";
                    }
                    viewerScope = scopeUrl.href;
                } else {
                    viewerScope = new URL(".", scopeUrl).href;
                }
            } catch {
                viewerScope = isDirectory
                    ? node.url
                    : new URL(".", location.href).href;
            }

            const resource = {
                url: node.url,
                path: node.path,
                name: node.name,
                type: node.type,
                extension: node.record?.extension || "",
                tags: node.record?.tags || node.tags || [],
                contentType: node.record?.contentType || null
            };

            const matchingViewers = Framework.Viewers.find(resource);

            for (const viewer of matchingViewers) {
                const viewerTitle = viewer.title || "Viewer";
                const viewerIcon = viewer.icon || "👁️";
                const hint = [
                    viewerTitle,
                    viewer.description || "Open this resource with the matching viewer.",
                    "Scope: " + viewerScope
                ].join("\n");

                const viewButton = this.el("button", {
                    type: "button",
                    className: "wsi-button wsi-small wsi-viewer-button",
                    title: hint,
                    "aria-label": viewerTitle + ": " + (viewer.description || "Open matching viewer")
                }, viewerIcon);

                viewButton.disabled = this.busy || Boolean(this.module.operation);
                viewButton.addEventListener("click", () => this.execute(async () => {
                    const result = await Framework.Viewers.open(
                        viewer.id,
                        {
                            url: node.url,
                            fileUrl: node.url,
                            directoryUrl: viewerScope,
                            scope: viewerScope,
                            resource
                        }
                    );

                    this.activeViewer = result;
                }));

                row.appendChild(viewButton);
            }

            wrapper.appendChild(row);

            if (isDirectory && hasChildren && expanded) {
                for (const child of node.children.values()) {
                    if (
                        this.filter === "sensitive" &&
                        !this.containsSensitive(child)
                    ) {
                        continue;
                    }

                    if (
                        this.search &&
                        !this.containsSearch(child)
                    ) {
                        continue;
                    }

                    const childNode = this.renderNode(child, depth + 1);
                    if (childNode) wrapper.appendChild(childNode);
                }
            }

            return wrapper;
        }

        async runSensitiveSearch() {
            // Sensitive paths are global and root-relative. Scanning the
            // current directory as a second scope repeats the same candidates.
            return this.module.scanner.scanSensitive(location.origin + "/");
        }

        render() {
            const rootElement = this.el("div", {
                className: "wsi-root"
            });

            rootElement.appendChild(this.createStyles());

            const records = this.module.getRecords();

            const sensitiveCount = records.filter(record =>
                (record.tags || []).some(tag =>
                    tag.startsWith("sensitive")
                )
            ).length;

            const confirmedCount = records.filter(record =>
                (record.tags || []).includes("sensitive-confirmed")
            ).length;

            if (confirmedCount > 0) {
                rootElement.appendChild(
                    this.el("div", {
                        className: "wsi-alert"
                    },
                    "Security Alert: " + confirmedCount +
                    " confirmed sensitive resource(s) detected.")
                );
            } else if (sensitiveCount > 0) {
                rootElement.appendChild(
                    this.el("div", {
                        className: "wsi-review"
                    },
                    "Review Required: " + sensitiveCount +
                    " potentially sensitive resource(s) detected.")
                );
            }

            rootElement.appendChild(
                this.el("div", {
                    className: "wsi-path"
                },
                "Origin: " + location.origin +
                " | Resources: " + records.length +
                " | Sensitive: " + sensitiveCount)
            );

            const toolbar = this.el("div", {
                className: "wsi-toolbar"
            });

            toolbar.append(
                this.button(
                    "Refresh",
                    () => this.execute(async () => {
                        await this.module.reloadFromStorage();
                    })
                ),
                this.button(
                    "Scan All Directories",
                    () => this.execute(() =>
                        this.module.scanner.scanAllDirectories()
                    )
                ),
                this.button(
                    "Sensitive Search",
                    () => this.execute(() =>
                        this.runSensitiveSearch()
                    )
                ),
                this.button(
                    "Grabber",
                    () => this.execute(() =>
                        this.module.scanner.runGrabber(location.href)
                    )
                ),
            );

            const search = this.el("input", {
                type: "search",
                className: "wsi-search",
                placeholder: "Search files and directories..."
            });

            search.value = this.search;

            search.addEventListener("input", () => {
                this.search = search.value;
                this.refresh();
            });

            const filter = this.el("select", {
                className: "wsi-button"
            });

            for (const [value, label] of [
                ["all", "All Resources"],
                ["sensitive", "Sensitive Only"]
            ]) {
                const option = this.el("option", { value }, label);
                option.selected = this.filter === value;
                filter.appendChild(option);
            }

            filter.addEventListener("change", () => {
                this.filter = filter.value;
                this.refresh();
            });

            toolbar.append(search, filter);
            rootElement.appendChild(toolbar);

            if (this.module.operation) {
                rootElement.appendChild(
                    this.el("div", {
                        className: "wsi-operation"
                    }, "Running: " + this.module.operation + "...")
                );
            }

            if (this.module.grabberProgress) {
                const progress = this.module.grabberProgress;
                const details = [
                    "Grabber " + progress.status + ": " +
                        progress.pagesVisited + " page(s) visited, " +
                        progress.pagesFailed + " failed, " +
                        progress.queued + " queued, " +
                        progress.resourcesFound + " resource(s) found.",
                    "Current: " + progress.currentUrl
                ];
                if (progress.lastError) {
                    details.push("Latest skipped page: " + progress.lastError);
                }
                rootElement.appendChild(
                    this.el("div", {
                        className: "wsi-operation"
                    }, details.join("\n"))
                );
            }

            if (this.module.lastError) {
                rootElement.appendChild(
                    this.el("div", {
                        className: "wsi-error"
                    }, this.module.lastError)
                );
            }

            if (this.treeRecords !== records || !this.treeCache) {
                this.treeRecords = records;
                this.treeCache = this.module.treeBuilder.build(records);
                this.sensitiveCache = new WeakMap();
            }
            const tree = this.treeCache;

            this.expanded.add("/");

            const treeContainer = this.el("div", {
                className: "wsi-tree"
            });

            const rootChildren = [...tree.children.values()];
            let renderedRootChildren = 0;
            const visibleRootChildren = this.search
                ? rootChildren
                : rootChildren.slice(0, this.rootVisibleLimit);

            for (const child of visibleRootChildren) {
                if (
                    this.filter === "sensitive" &&
                    !this.containsSensitive(child)
                ) {
                    continue;
                }

                if (
                    this.search &&
                    !this.containsSearch(child)
                ) {
                    continue;
                }

                const childNode = this.renderNode(child, 0);
                if (childNode) {
                    treeContainer.appendChild(childNode);
                    renderedRootChildren++;
                }
            }

            if (!this.search && rootChildren.length > this.rootVisibleLimit) {
                treeContainer.appendChild(this.button(
                    "Show more (" + (rootChildren.length - this.rootVisibleLimit) + " remaining)",
                    () => {
                        this.rootVisibleLimit += 200;
                        this.refresh();
                    },
                    "wsi-small"
                ));
            }

            rootElement.appendChild(treeContainer);

            if (this.activeViewer) {
                const viewerPanel = this.el("section", {
                    className: "wsi-viewer-panel"
                });

                const viewerHeader = this.el("div", {
                    className: "wsi-toolbar"
                });

                viewerHeader.append(
                    this.el("strong", {}, this.activeViewer.metadata.title),
                    this.button("Close Viewer", () => this.execute(async () => {
                        await Framework.Viewers.close();
                        this.activeViewer = null;
                    }), "wsi-small")
                );

                viewerPanel.appendChild(viewerHeader);

                if (this.activeViewer.content) {
                    viewerPanel.appendChild(this.activeViewer.content);
                }

                rootElement.appendChild(viewerPanel);
            }

            this.lastRoot = rootElement;

            return rootElement;
        }

        refresh() {
            if (!this.lastRoot || !this.lastRoot.isConnected) return;

            const previous = this.lastRoot;
            const tree = previous.querySelector(".wsi-tree");
            const treeScrollTop = tree ? tree.scrollTop : 0;
            const pageScrollTop = document.scrollingElement
                ? document.scrollingElement.scrollTop
                : window.scrollY;
            const pageScrollLeft = document.scrollingElement
                ? document.scrollingElement.scrollLeft
                : window.scrollX;
            const activeSearch = previous.querySelector(".wsi-search") === document.activeElement;
            const selectionStart = activeSearch
                ? document.activeElement.selectionStart
                : null;
            const selectionEnd = activeSearch
                ? document.activeElement.selectionEnd
                : null;

            const fresh = this.render();
            previous.replaceWith(fresh);
            this.lastRoot = fresh;

            const restoreView = () => {
                const newTree = fresh.querySelector(".wsi-tree");
                if (newTree) newTree.scrollTop = treeScrollTop;

                if (document.scrollingElement) {
                    document.scrollingElement.scrollTop = pageScrollTop;
                    document.scrollingElement.scrollLeft = pageScrollLeft;
                } else {
                    window.scrollTo(pageScrollLeft, pageScrollTop);
                }

                if (activeSearch) {
                    const search = fresh.querySelector(".wsi-search");
                    if (search) {
                        search.focus({ preventScroll: true });
                        if (selectionStart !== null && selectionEnd !== null) {
                            try { search.setSelectionRange(selectionStart, selectionEnd); } catch { }
                        }
                    }
                }
            };

            restoreView();
            if (typeof requestAnimationFrame === "function") {
                requestAnimationFrame(restoreView);
            }
        }

    }

    ns.UIManager = UIManager;

})(globalThis);
