(function (Framework) {
    "use strict";

    class VisualStudioInspectorViewer extends Framework.BaseModule {
        static id = "VisualStudioInspector_Viewer";
        static title = "Visual Studio Workspace Explorer";
        static description = "Workspace metadata, project tree and source code";
        static icon = "▦";
        static providerId = "VisualStudioInspector_Provider";static resourceScope="origin-root-directory";

        constructor() {
            super();
            this.result = null;
            this.selectedPath = null;
            this.filter = "";
            this.activeTab = "source";
        }

        async init(context = {}) {
            const data = context.result;
            if (!data || data.workspaceFound !== true || !Array.isArray(data.metadataFiles)) {
                this.result = null;
                this.available = true;
                return;
            }
            this.result = data;
            this.selectedPath = data.sourceTree?.files?.[0]?.path || null;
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
                "margin:13px 0;padding:14px;background:var(--aih-panel,#171b22);" +
                "border:1px solid var(--aih-border,#303846);border-radius:11px;");
            node.append(
                this.el("h3", title, "margin:0 0 5px;font-size:14px;color:var(--aih-text,#f1f5f9);"),
                this.el("div", hint || "", "font-size:11px;color:var(--aih-muted,#94a3b8);margin-bottom:10px;")
            );
            return node;
        }

        badge(text, tone = "neutral") {
            const color = tone === "green"
                ? "background:#123a2b;color:#86efac;border:1px solid #236044;"
                : tone === "amber"
                    ? "background:#453316;color:#fcd34d;border:1px solid #725321;"
                    : "background:#29313d;color:#cbd5e1;border:1px solid #414c5c;";
            return this.el("span", text, "display:inline-flex;padding:4px 9px;border-radius:20px;font-size:11px;font-weight:700;" + color);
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
            const wrapper = this.el("div", null, "margin-left:" + (depth ? "11px" : "0") + ";");
            for (const folder of [...node.folders.values()].sort((a, b) => a.name.localeCompare(b.name))) {
                const details = Framework.createElement("details", { open: depth < 1, style: "margin:3px 0;" });
                details.append(
                    this.el("summary", "▸ " + folder.name + "/", "cursor:pointer;padding:5px 7px;color:#93c5fd;font-size:12px;font-weight:650;"),
                    this.renderTreeNode(folder, depth + 1)
                );
                wrapper.appendChild(details);
            }
            for (const file of node.files.sort((a, b) => a.path.localeCompare(b.path))) {
                if (this.filter && !file.path.toLowerCase().includes(this.filter.toLowerCase())) continue;
                const active = this.selectedPath === file.path;
                const row = this.el("button", "▤  " + file.path.split("/").pop() + " · " +
                    (Number(file.size) || 0).toLocaleString() + " B",
                    "display:block;width:100%;text-align:left;padding:6px 8px;margin:2px 0;border:1px solid " +
                    (active ? "#4776a8" : "transparent") + ";border-radius:6px;background:" +
                    (active ? "#1b3550" : "transparent") + ";color:" +
                    (active ? "#bfdbfe" : "var(--aih-text,#dbe4ef)") +
                    ";font:11px ui-monospace,monospace;cursor:pointer;overflow-wrap:anywhere;");
                row.title = file.path;
                row.addEventListener("click", () => {
                    this.selectedPath = file.path;
                    const fresh = this.render();
                    if (this.rootElement?.parentNode) this.rootElement.parentNode.replaceChild(fresh, this.rootElement);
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
            const copy = this.el("button", "کپی محتوا",
                "margin:10px;padding:6px 11px;border:1px solid #465365;border-radius:7px;background:#293442;color:#e2e8f0;cursor:pointer;font-size:11px;");
            copy.type = "button";
            copy.addEventListener("click", () => { Framework.copy(file.content); copy.textContent = "کپی شد"; });
            panel.append(header, pre, copy);
            return panel;
        }

        renderSourceTab() {
            const files = this.result.sourceTree?.files || [];
            const tree = this.result.sourceTree || {};
            const section = this.section("درخت پروژه و سورس‌کد",
                "فایل‌های قابل کشف از مسیرهای عمومی سایت؛ این درخت از فهرست پوشه‌های قابل دسترسی ساخته می‌شود.");
            if (!tree.directoryListingAvailable || !files.length) {
                section.append(
                    this.badge("Source tree unavailable", "amber"),
                    this.el("p", "اطلاعات معتبر .vs پیدا شد، اما سرور فهرست پوشه‌ها را در اختیار نگذاشت یا فایل سورس قابل دریافت نبود.",
                        "font-size:12px;line-height:1.8;color:var(--aih-muted,#aab4c2);margin:10px 0;"),
                    this.el("div", "خود پوشه .vs معمولاً سورس‌کد را نگه نمی‌دارد؛ اطلاعات Workspace برای شناسایی پروژه است. برای ساخت درخت واقعی کد، مسیرهای پروژه باید از طریق URL قابل خواندن باشند.",
                        "font-size:11px;line-height:1.8;color:var(--aih-muted,#94a3b8);")
                );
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
                "display:grid;grid-template-columns:minmax(210px,.8fr) minmax(0,2fr);gap:12px;align-items:start;");
            const treePanel = this.el("div", null,
                "max-height:720px;overflow:auto;padding:9px;border:1px solid var(--aih-border,#303846);border-radius:9px;background:#101720;");
            treePanel.appendChild(this.renderTreeNode(this.buildTree(files), 0));
            const selected = files.find(file => file.path === this.selectedPath) || files[0];
            workspace.append(treePanel, selected ? this.renderCode(selected) : this.el("div", "فایلی انتخاب نشده است."));
            section.appendChild(workspace);
            if (tree.truncated) {
                section.appendChild(this.el("p", "دریافت محدود شده است: حداکثر ۱۰۰ فایل و حدود ۵۱۲ کیلوبایت محتوا.",
                    "margin:10px 0 0;color:#fcd34d;font-size:11px;"));
            }
            return section;
        }

        renderMetadataTab() {
            const files = this.result.metadataFiles || [];
            const section = this.section("ساختار و داده‌های داخلی .vs",
                this.result.workspaceUrl + " · " + files.length + " فایل معتبر شناسایی‌شده");
            const grid = this.el("div", null,
                "display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;margin:10px 0;");
            const metrics = [
                ["فایل‌های Workspace", files.length],
                ["پروژه‌های کشف‌شده", this.result.analysis?.projects?.length || 0],
                ["فایل‌های کد", this.result.analysis?.codeFiles || 0],
                ["پوشه‌های بررسی‌شده", this.result.sourceTree?.directoriesChecked || 0]
            ];
            for (const [label, value] of metrics) {
                const card = this.el("div", null, "padding:11px;border:1px solid var(--aih-border,#303846);border-radius:8px;background:#101720;");
                card.append(
                    this.el("div", String(value), "font-size:20px;font-weight:750;color:#bfdbfe;"),
                    this.el("div", label, "font-size:10px;color:var(--aih-muted,#94a3b8);")
                );
                grid.appendChild(card);
            }
            section.appendChild(grid);

            const analysis = this.result.analysis || {};
            if (analysis.byExtension) {
                const types = this.el("div", null, "display:flex;gap:6px;flex-wrap:wrap;margin:10px 0;");
                for (const [extension, count] of Object.entries(analysis.byExtension).sort((a, b) => b[1] - a[1])) {
                    types.appendChild(this.badge("." + extension + " · " + count));
                }
                section.appendChild(types);
            }
            for (const file of files) {
                const details = Framework.createElement("details", {
                    style: "margin:7px 0;padding:9px;border:1px solid var(--aih-border,#303846);border-radius:8px;background:#101720;"
                });
                details.append(
                    this.el("summary", file.path + " · " + file.size + " B",
                        "cursor:pointer;color:#bfdbfe;font:11px ui-monospace,monospace;"),
                    this.el("pre", file.content,
                        "max-height:340px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;color:#cbd5e1;font:10px/1.6 ui-monospace,monospace;margin:10px 0 0;")
                );
                section.appendChild(details);
            }
            return section;
        }

        render() {
            const root = this.el("div", null, "max-width:100%;min-width:0;color:var(--aih-text,#e5e7eb);font-family:inherit;line-height:1.5;");
            this.rootElement = root;
            if (!this.result) {
                root.appendChild(this.el("p", "نتیجه معتبری از اسکن .vs دریافت نشده است.",
                    "padding:16px;color:var(--aih-muted,#94a3b8);"));
                return root;
            }

            const hero = this.el("div", null,
                "padding:16px 18px;border-radius:12px;background:linear-gradient(125deg,#14283c,#202b3a 60%,#253044);border:1px solid #34465c;");
            hero.append(
                this.el("div", "Visual Studio Workspace Explorer", "font-size:19px;font-weight:750;color:#f8fafc;"),
                this.el("div", this.result.workspaceUrl, "margin-top:7px;color:#bfdbfe;font:11px ui-monospace,monospace;overflow-wrap:anywhere;"),
                this.badge("Visual Studio workspace detected", "green")
            );

            const tabs = this.el("div", null, "display:flex;gap:7px;flex-wrap:wrap;margin:13px 0;");
            for (const [id, label] of [["source", "درخت پروژه و سورس"], ["metadata", "اطلاعات .vs"]]) {
                const button = this.el("button", label,
                    "padding:8px 12px;border:1px solid " + (this.activeTab === id ? "#4776a8" : "var(--aih-border,#394555)") +
                    ";border-radius:7px;background:" + (this.activeTab === id ? "#1b3550" : "var(--aih-panel,#171b22)") +
                    ";color:" + (this.activeTab === id ? "#bfdbfe" : "var(--aih-text,#dbe4ef)") + ";cursor:pointer;font-size:11px;");
                button.type = "button";
                button.addEventListener("click", () => {
                    this.activeTab = id;
                    const fresh = this.render();
                    if (this.rootElement?.parentNode) this.rootElement.parentNode.replaceChild(fresh, this.rootElement);
                    this.rootElement = fresh;
                });
                tabs.appendChild(button);
            }
            root.append(hero, tabs, this.activeTab === "metadata" ? this.renderMetadataTab() : this.renderSourceTab());
            root.appendChild(this.el("div",
                "نکته: .vs داده‌های محیط توسعه و وضعیت Workspace را نگه می‌دارد، نه تاریخچه واقعی نسخه‌ها یا لزوماً خود سورس. نمایش کد فقط از مسیر فایل‌هایی ممکن است که سرور از طریق URL در دسترس گذاشته باشد.",
                "margin:10px 2px;padding:10px 12px;color:var(--aih-muted,#94a3b8);font-size:10px;line-height:1.8;"));
            return root;
        }

        destroy() {
            this.result = null;
            this.selectedPath = null;
            this.rootElement = null;
        }
    }

    Framework.register(VisualStudioInspectorViewer.id, VisualStudioInspectorViewer);
})(Framework);
