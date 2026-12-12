(function (Framework) {
    "use strict";

    class GitRepositoryInspectorViewer extends Framework.BaseModule {
        static id = "GitRepositoryInspector_Viewer";
        static title = "Git Source Explorer";
        static description = "Source code tree and repository analysis";
        static icon = "⑂";
        static providerId = "GitRepositoryInspector_Provider";static resourceScope="origin-root-directory";

        constructor() {
            super();
            this.result = null;
            this.selectedPath = null;
            this.filter = "";
        }

        async init(context = {}) {
            const data = context.result;
            if (!data || data.repositoryFound !== true || !Array.isArray(data.files)) {
                this.result = null;
                this.available = true;
                return;
            }
            const connection = data.sourceConnection || {};
            this.result = {
                scannedAt: data.scannedAt || null,
                gitDirectoryUrl: data.gitDirectoryUrl || "",
                head: data.head || null,
                currentCommit: data.currentCommit || null,
                branches: Array.isArray(data.branches) ? data.branches : [],
                tags: Array.isArray(data.tags) ? data.tags : [],
                metadataFiles: data.files,
                sourceConnection: connection,
                sourceFiles: Array.isArray(connection.sourceFiles) ? connection.sourceFiles : []
            };
            this.selectedPath = this.result.sourceFiles[0]?.path || null;
            this.available = true;
        }

        el(tag, value, style, className) {
            const options = {};
            if (value !== undefined && value !== null) options.textContent = String(value);
            if (style) options.style = style;
            if (className) options.className = className;
            return Framework.createElement(tag, options);
        }

        section(title, hint) {
            const node = this.el("section", null,
                "margin:14px 0;padding:14px;background:var(--aih-panel,#171b22);" +
                "border:1px solid var(--aih-border,#303846);border-radius:11px;");
            node.append(
                this.el("h3", title, "margin:0 0 5px;font-size:14px;color:var(--aih-text,#f1f5f9);"),
                this.el("div", hint || "", "font-size:11px;color:var(--aih-muted,#94a3b8);margin-bottom:10px;")
            );
            return node;
        }

        badge(text, tone) {
            const palette = tone === "green"
                ? "background:#123a2b;color:#86efac;border:1px solid #236044;"
                : tone === "amber"
                    ? "background:#453316;color:#fcd34d;border:1px solid #725321;"
                    : "background:#29313d;color:#cbd5e1;border:1px solid #414c5c;";
            return this.el("span", text, "display:inline-flex;padding:4px 9px;border-radius:20px;font-size:11px;font-weight:700;" + palette);
        }

        buildTree(files) {
            const root = { name: "", folders: new Map(), files: [] };
            for (const file of files) {
                const parts = file.path.split("/").filter(Boolean);
                let node = root;
                for (const part of parts.slice(0, -1)) {
                    if (!node.folders.has(part)) node.folders.set(part, { name: part, folders: new Map(), files: [] });
                    node = node.folders.get(part);
                }
                node.files.push(file);
            }
            return root;
        }

        renderTreeNode(node, depth) {
            const wrapper = this.el("div", null, "margin-left:" + (depth ? "12px" : "0") + ";");
            const folders = [...node.folders.values()].sort((a, b) => a.name.localeCompare(b.name));
            for (const folder of folders) {
                const details = Framework.createElement("details", { open: depth < 1, style: "margin:3px 0;" });
                const summary = this.el("summary", "▸ " + folder.name + "/",
                    "cursor:pointer;padding:5px 7px;border-radius:6px;color:#93c5fd;font-size:12px;font-weight:650;");
                details.appendChild(summary);
                details.appendChild(this.renderTreeNode(folder, depth + 1));
                wrapper.appendChild(details);
            }
            for (const file of node.files.sort((a, b) => a.path.localeCompare(b.path))) {
                if (this.filter && !file.path.toLowerCase().includes(this.filter.toLowerCase())) continue;
                const row = this.el("button", "▤  " + file.path.split("/").pop() +
                    "   ·   " + (Number(file.size) || 0).toLocaleString() + " B",
                    "display:block;width:100%;text-align:left;padding:6px 8px;margin:2px 0;border:1px solid " +
                    (this.selectedPath === file.path ? "#4776a8" : "transparent") +
                    ";border-radius:6px;background:" + (this.selectedPath === file.path ? "#1b3550" : "transparent") +
                    ";color:" + (this.selectedPath === file.path ? "#bfdbfe" : "var(--aih-text,#dbe4ef)") +
                    ";font:11px ui-monospace,monospace;cursor:pointer;overflow-wrap:anywhere;");
                row.title = file.path;
                row.addEventListener("click", () => {
                    this.selectedPath = file.path;
                    const host = wrapper.closest("[data-git-source-root]");
                    const root = host || wrapper.parentElement?.parentElement;
                    const fresh = this.render();
                    const current = this.rootElement;
                    if (current?.parentNode) current.parentNode.replaceChild(fresh, current);
                    this.rootElement = fresh;
                });
                wrapper.appendChild(row);
            }
            return wrapper;
        }

        renderCode(file) {
            const panel = this.el("section", null,
                "min-width:0;border:1px solid var(--aih-border,#303846);border-radius:10px;overflow:hidden;background:#0b1017;");
            const header = this.el("div", null,
                "display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 12px;background:#172231;border-bottom:1px solid #29384b;");
            header.append(
                this.el("code", file.path, "font-size:12px;color:#bfdbfe;overflow-wrap:anywhere;"),
                this.el("span", (Number(file.size) || 0).toLocaleString() + " bytes", "font-size:10px;color:#9fb0c4;")
            );
            const pre = this.el("pre", file.content,
                "margin:0;padding:14px;max-height:680px;overflow:auto;white-space:pre;tab-size:4;" +
                "color:#dbeafe;font:12px/1.65 ui-monospace,SFMono-Regular,Consolas,monospace;");
            const copy = this.el("button", "کپی کد",
                "margin:10px;padding:6px 11px;border:1px solid #465365;border-radius:7px;background:#293442;color:#e2e8f0;cursor:pointer;font-size:11px;");
            copy.type = "button";
            copy.addEventListener("click", () => { Framework.copy(file.content); copy.textContent = "کپی شد"; });
            panel.append(header, pre, copy);
            return panel;
        }

        renderSourceWorkspace() {
            const connection = this.result.sourceConnection;
            const files = this.result.sourceFiles;
            const section = this.section("درخت سورس‌کد", connection.connected
                ? (connection.repositoryUrl || connection.remoteUrl || "Source repository") +
                    " · " + (connection.branch || "default") + " · " + files.length + " فایل دریافت‌شده"
                : "اتصال به مخزن سورس برقرار نشد");
            if (!connection.connected) {
                section.append(
                    this.badge("Source unavailable", "amber"),
                    this.el("p", connection.reason || "درخت سورس از URL مخزن قابل دریافت نبود.",
                        "font-size:12px;line-height:1.8;color:var(--aih-muted,#aab4c2);margin:10px 0;"),
                    this.el("div", "برای ساخت درخت واقعی سورس، فایل .git/config باید یک remote عمومی GitHub داشته باشد و API و فایل‌های خام آن مخزن قابل دسترسی باشند.",
                        "font-size:11px;color:var(--aih-muted,#94a3b8);")
                );
                return section;
            }
            if (!files.length) {
                section.appendChild(this.el("p", "درخت مخزن شناسایی شد، اما فایل سورس قابل دریافت در محدوده مجاز پیدا نشد.",
                    "font-size:12px;color:var(--aih-muted,#94a3b8);"));
                return section;
            }

            const toolbar = this.el("div", null, "display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0 12px;");
            const search = this.el("input", null,
                "flex:1;min-width:160px;padding:8px 10px;border:1px solid var(--aih-border,#3b4655);border-radius:7px;background:#0e1621;color:#e2e8f0;font-size:12px;");
            search.placeholder = "فیلتر مسیر فایل...";
            search.value = this.filter;
            search.addEventListener("input", () => {
                this.filter = search.value;
                const fresh = this.render();
                if (this.rootElement?.parentNode) this.rootElement.parentNode.replaceChild(fresh, this.rootElement);
                this.rootElement = fresh;
            });
            toolbar.append(search, this.badge(files.length + " files", "green"));
            section.appendChild(toolbar);

            const workspace = this.el("div", null,
                "display:grid;grid-template-columns:minmax(210px, .8fr) minmax(0, 2fr);gap:12px;align-items:start;");
            const treePanel = this.el("div", null,
                "max-height:720px;overflow:auto;padding:9px;border:1px solid var(--aih-border,#303846);border-radius:9px;background:#101720;");
            treePanel.appendChild(this.renderTreeNode(this.buildTree(files), 0));
            const selected = files.find(file => file.path === this.selectedPath) || files[0];
            const codePanel = selected ? this.renderCode(selected) :
                this.el("div", "یک فایل را از درخت انتخاب کنید.", "padding:20px;color:var(--aih-muted,#94a3b8);");
            workspace.append(treePanel, codePanel);
            section.appendChild(workspace);
            if (connection.truncated) {
                section.appendChild(this.el("p", "نمایش محدود شده است: حداکثر ۱۲۰ فایل و حدود ۷۶۸ کیلوبایت سورس برای کنترل مصرف حافظه دریافت می‌شود.",
                    "margin:10px 0 0;color:#fcd34d;font-size:11px;"));
            }
            return section;
        }

        renderMetadata() {
            const details = Framework.createElement("details", {
                style: "margin:16px 0;border:1px solid var(--aih-border,#303846);border-radius:10px;background:var(--aih-panel,#171b22);"
            });
            const summary = this.el("summary", "متادیتا و تحلیل تکمیلی Git",
                "cursor:pointer;padding:13px 15px;color:var(--aih-text,#e2e8f0);font-size:13px;font-weight:700;");
            const body = this.el("div", null, "padding:0 14px 14px;");
            const head = this.result.head?.symbolic ? this.result.head.ref :
                this.result.head?.commit || this.result.currentCommit || "نامشخص";
            body.append(
                this.el("div", "HEAD: " + head, "padding:8px 0;color:#93c5fd;font:11px ui-monospace,monospace;overflow-wrap:anywhere;"),
                this.el("div", "شاخه‌ها: " + this.result.branches.length + " · تگ‌ها: " + this.result.tags.length +
                    " · فایل‌های متادیتا: " + this.result.metadataFiles.length,
                    "padding:7px 0;color:var(--aih-muted,#94a3b8);font-size:11px;")
            );
            for (const file of this.result.metadataFiles) {
                const item = Framework.createElement("details", {
                    style: "margin:6px 0;padding:8px;border:1px solid var(--aih-border,#303846);border-radius:7px;"
                });
                item.append(
                    this.el("summary", file.path + " · " + (Number(file.size) || 0) + " B",
                        "cursor:pointer;color:#bfdbfe;font:11px ui-monospace,monospace;"),
                    this.el("pre", file.content,
                        "max-height:220px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;color:#cbd5e1;font:10px/1.6 ui-monospace,monospace;")
                );
                body.appendChild(item);
            }
            details.append(summary, body);
            return details;
        }

        render() {
            const root = this.el("div", null, "max-width:100%;min-width:0;color:var(--aih-text,#e5e7eb);font-family:inherit;line-height:1.5;");
            this.rootElement = root;
            if (!this.result) {
                root.appendChild(this.el("p", "هنوز نتیجه معتبری از اسکن Git دریافت نشده است.",
                    "padding:16px;color:var(--aih-muted,#94a3b8);"));
                return root;
            }

            const connection = this.result.sourceConnection;
            const hero = this.el("div", null,
                "padding:16px 18px;border-radius:12px;background:linear-gradient(125deg,#14283c,#202b3a 60%,#253044);border:1px solid #34465c;");
            hero.append(
                this.el("div", "Git Source Explorer", "font-size:19px;font-weight:750;color:#f8fafc;"),
                this.el("div", this.result.gitDirectoryUrl, "margin-top:7px;color:#bfdbfe;font:11px ui-monospace,monospace;overflow-wrap:anywhere;"),
                this.badge(connection.connected ? "سورس متصل شد" : "فقط متادیتا در دسترس است", connection.connected ? "green" : "amber")
            );
            root.append(hero);
            root.appendChild(this.renderSourceWorkspace());
            root.appendChild(this.renderMetadata());
            root.appendChild(this.el("div",
                "فقط مخازن عمومی و فایل‌هایی که از URL قابل دریافت باشند نمایش داده می‌شوند. دریافت سورس محدود شده و شامل فایل‌های باینری، dependencyها و پوشه‌های build نیست.",
                "margin:10px 2px;padding:10px 12px;color:var(--aih-muted,#94a3b8);font-size:10px;line-height:1.7;"));
            return root;
        }

        destroy() {
            this.result = null;
            this.selectedPath = null;
            this.rootElement = null;
        }
    }

    Framework.register(GitRepositoryInspectorViewer.id, GitRepositoryInspectorViewer);
})(Framework);
