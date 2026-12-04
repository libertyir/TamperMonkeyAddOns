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
                this.result = null;
                this.available = true;
                return;
            }

            this.result = {
                scannedAt: data.scannedAt || null,
                gitDirectoryUrl: data.gitDirectoryUrl || "",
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

        el(tag, text, style, className) {
            const options = {};
            if (text !== undefined && text !== null) options.textContent = String(text);
            if (style) options.style = style;
            if (className) options.className = className;
            return Framework.createElement(tag, options);
        }

        section(title, subtitle) {
            const section = this.el("section", null,
                "margin:18px 0;padding:16px;background:var(--aih-panel,#171b22);" +
                "border:1px solid var(--aih-border,#303846);border-radius:12px;");
            const heading = this.el("div", null, "display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:12px;");
            heading.append(
                this.el("h3", title, "margin:0;font-size:15px;font-weight:700;color:var(--aih-text,#f1f5f9);"),
                this.el("span", subtitle || "", "font-size:11px;color:var(--aih-muted,#94a3b8);text-align:right;")
            );
            section.appendChild(heading);
            return section;
        }

        metric(label, value, accent) {
            const card = this.el("div", null,
                "min-width:0;padding:14px 15px;border:1px solid var(--aih-border,#303846);" +
                "border-radius:11px;background:var(--aih-card,#202631);");
            card.append(
                this.el("div", label, "font-size:11px;color:var(--aih-muted,#94a3b8);margin-bottom:7px;"),
                this.el("div", value, "font-size:23px;font-weight:750;line-height:1.2;color:" + (accent || "var(--aih-text,#f8fafc)") + ";overflow-wrap:anywhere;")
            );
            return card;
        }

        badge(label, tone) {
            const colors = {
                green: "background:#123a2b;color:#86efac;border:1px solid #236044;",
                blue: "background:#172f4b;color:#93c5fd;border:1px solid #28527d;",
                amber: "background:#453316;color:#fcd34d;border:1px solid #725321;",
                muted: "background:#29313d;color:#cbd5e1;border:1px solid #414c5c;"
            };
            return this.el("span", label,
                "display:inline-flex;align-items:center;padding:4px 9px;border-radius:99px;" +
                "font-size:11px;font-weight:700;white-space:nowrap;" + (colors[tone] || colors.muted));
        }

        parseConfig(content) {
            const sections = [];
            let current = null;
            for (const rawLine of String(content || "").split(/\r?\n/)) {
                const line = rawLine.trim();
                if (!line || line.startsWith("#") || line.startsWith(";")) continue;
                const heading = line.match(/^\[([^\]]+)\]$/);
                if (heading) {
                    current = { name: heading[1], entries: [] };
                    sections.push(current);
                    continue;
                }
                const pair = line.match(/^([\w.-]+)\s*=\s*(.*)$/);
                if (pair) {
                    if (!current) {
                        current = { name: "General", entries: [] };
                        sections.push(current);
                    }
                    current.entries.push({ key: pair[1], value: pair[2] });
                }
            }
            return sections;
        }

        categoryFor(path) {
            if (path === "HEAD" || path === "config" || path === "description") return "Repository identity";
            if (path === "packed-refs" || /^refs\//.test(path) || /^logs\//.test(path)) return "References & history";
            if (path === "FETCH_HEAD") return "Fetch state";
            if (path === "objects/info/packs") return "Pack index";
            if (path === "info/exclude") return "Local exclusions";
            return "Other metadata";
        }

        fileCard(file) {
            const card = this.el("article", null,
                "padding:13px;border:1px solid var(--aih-border,#303846);border-radius:10px;" +
                "background:var(--aih-card,#202631);min-width:0;");
            const top = this.el("div", null, "display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap;");
            const title = this.el("div", file.path, "font-size:13px;font-weight:700;color:var(--aih-text,#f8fafc);overflow-wrap:anywhere;");
            const meta = this.el("div", (Number(file.size) || file.content.length).toLocaleString() + " bytes",
                "font-size:11px;color:var(--aih-muted,#94a3b8);white-space:nowrap;");
            top.append(title, meta);

            const actions = this.el("div", null, "display:flex;gap:8px;align-items:center;margin-top:10px;flex-wrap:wrap;");
            const details = Framework.createElement("details", {
                style: "margin-top:10px;border-top:1px solid var(--aih-border,#303846);padding-top:9px;"
            });
            const summary = this.el("summary", "نمایش محتوای فایل",
                "cursor:pointer;color:#93c5fd;font-size:12px;font-weight:600;user-select:none;");
            const preview = this.el("pre", file.content,
                "margin:9px 0 0;padding:12px;max-height:300px;overflow:auto;white-space:pre-wrap;" +
                "overflow-wrap:anywhere;background:#0b1017;color:#dbeafe;border:1px solid #263244;" +
                "border-radius:8px;font:12px/1.65 ui-monospace,SFMono-Regular,Consolas,monospace;");
            details.append(summary, preview);

            const open = this.el("a", "باز کردن فایل",
                "display:inline-flex;padding:6px 10px;border-radius:7px;background:#1d3552;color:#bfdbfe;" +
                "font-size:11px;text-decoration:none;");
            open.href = file.url;
            open.target = "_blank";
            open.rel = "noopener noreferrer";

            const copy = this.el("button", "کپی محتوا",
                "padding:6px 10px;border-radius:7px;border:1px solid #465365;background:#293442;" +
                "color:#e2e8f0;font-size:11px;cursor:pointer;");
            copy.type = "button";
            copy.addEventListener("click", () => {
                Framework.copy(file.content);
                copy.textContent = "کپی شد";
            });
            actions.append(open, copy);
            card.append(top, actions, details);
            return card;
        }

        renderConfig(file) {
            const groups = this.parseConfig(file.content);
            const wrapper = this.section("تنظیمات مخزن", "ساختار فایل config");
            if (!groups.length) {
                wrapper.appendChild(this.fileCard(file));
                return wrapper;
            }

            for (const group of groups) {
                const block = this.el("div", null,
                    "margin:10px 0;padding:12px;border-radius:9px;background:var(--aih-card,#202631);" +
                    "border:1px solid var(--aih-border,#303846);");
                block.appendChild(this.el("div", "[" + group.name + "]",
                    "font-weight:700;color:#93c5fd;margin-bottom:8px;font:13px ui-monospace,monospace;"));
                for (const entry of group.entries) {
                    const row = this.el("div", null,
                        "display:grid;grid-template-columns:minmax(110px, .7fr) minmax(0,1.5fr);" +
                        "gap:12px;padding:6px 0;border-top:1px solid rgba(148,163,184,.12);");
                    row.append(
                        this.el("code", entry.key, "color:#c4b5fd;font-size:12px;overflow-wrap:anywhere;"),
                        this.el("span", entry.value || "(empty)", "color:var(--aih-text,#e2e8f0);font:12px ui-monospace,monospace;overflow-wrap:anywhere;")
                    );
                    block.appendChild(row);
                }
                wrapper.appendChild(block);
            }
            const raw = this.el("details", null, "margin-top:10px;");
            raw.append(
                this.el("summary", "متن خام config", "cursor:pointer;color:#93c5fd;font-size:12px;"),
                this.el("pre", file.content, "white-space:pre-wrap;overflow-wrap:anywhere;padding:12px;background:#0b1017;border-radius:8px;")
            );
            wrapper.appendChild(raw);
            return wrapper;
        }

        render() {
            const root = this.el("div", null,
                "color:var(--aih-text,#e5e7eb);font-family:inherit;line-height:1.5;max-width:100%;");
            if (!this.result) {
                const empty = this.section("Git Repository Inspector", "گزارش اسکن");
                empty.append(
                    this.badge("در انتظار نتیجه اسکن", "amber"),
                    this.el("p", "هنوز داده معتبر از اسکنر دریافت نشده است. این پنجره فقط زمانی جزئیات مخزن را نمایش می‌دهد که فایل‌های متادیتای Git تأیید شده باشند.",
                        "margin:12px 0 0;color:var(--aih-muted,#94a3b8);font-size:13px;")
                );
                root.appendChild(empty);
                return root;
            }

            const files = this.result.files;
            const config = files.find(file => file.path === "config");
            const headFile = files.find(file => file.path === "HEAD");
            const refs = [...this.result.branches, ...this.result.tags];
            const totalBytes = files.reduce((sum, file) => sum + (Number(file.size) || file.content.length), 0);

            const hero = this.el("div", null,
                "padding:19px;border-radius:14px;background:linear-gradient(125deg,#14283c,#202b3a 58%,#253044);" +
                "border:1px solid #34465c;margin-bottom:14px;");
            const heroTop = this.el("div", null, "display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;");
            heroTop.append(
                this.el("div", null, null).appendChild(this.el("h2", "Git Repository", "margin:0;font-size:20px;color:#f8fafc;")),
                this.badge("مخزن شناسایی شد", "green")
            );
            hero.append(
                heroTop,
                this.el("div", this.result.gitDirectoryUrl, "margin-top:9px;color:#bfdbfe;font:12px ui-monospace,monospace;overflow-wrap:anywhere;"),
                this.el("div", "آخرین بررسی: " + (this.result.scannedAt ? new Date(this.result.scannedAt).toLocaleString() : "نامشخص"),
                    "margin-top:7px;color:#aab8ca;font-size:11px;")
            );
            root.appendChild(hero);

            const metrics = this.el("div", null,
                "display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:10px;margin:12px 0 18px;");
            metrics.append(
                this.metric("فایل‌های تأییدشده", String(files.length), "#86efac"),
                this.metric("شاخه‌ها", String(this.result.branches.length), "#93c5fd"),
                this.metric("تگ‌ها", String(this.result.tags.length), "#c4b5fd"),
                this.metric("حجم داده", totalBytes.toLocaleString() + " B", "#fcd34d")
            );
            root.appendChild(metrics);

            const overview = this.section("نمای کلی مخزن", "وضعیت ساختار Git");
            const headValue = this.result.head?.symbolic
                ? this.result.head.ref
                : this.result.head?.commit || this.result.currentCommit || "در دسترس نیست";
            const headRow = this.el("div", null,
                "display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid var(--aih-border,#303846);");
            headRow.append(this.el("span", "HEAD / شاخه جاری", "color:var(--aih-muted,#94a3b8);font-size:12px;"),
                this.el("code", headValue, "text-align:right;color:#93c5fd;font-size:12px;overflow-wrap:anywhere;"));
            overview.appendChild(headRow);
            const commit = this.result.currentCommit || (this.result.head?.commit) || "از داده‌های موجود قابل تعیین نیست";
            const commitRow = this.el("div", null,
                "display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:10px 0;");
            commitRow.append(this.el("span", "Commit فعلی", "color:var(--aih-muted,#94a3b8);font-size:12px;"),
                this.el("code", commit, "text-align:right;color:var(--aih-text,#e2e8f0);font-size:11px;overflow-wrap:anywhere;"));
            overview.appendChild(commitRow);
            if (!headFile) overview.appendChild(this.el("p", "فایل HEAD مستقیماً قابل دریافت نبود؛ وجود مخزن از سایر فایل‌های معتبر Git تأیید شده است.",
                "margin:8px 0 0;color:#fcd34d;font-size:11px;"));
            root.appendChild(overview);

            if (refs.length) {
                const refSection = this.section("شاخه‌ها و تگ‌ها", refs.length + " مرجع");
                const table = this.el("div", null, "display:grid;gap:7px;");
                for (const ref of refs) {
                    const row = this.el("div", null,
                        "display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);gap:10px;" +
                        "padding:9px 11px;background:var(--aih-card,#202631);border:1px solid var(--aih-border,#303846);border-radius:8px;");
                    row.append(
                        this.el("code", ref.ref, "font-size:11px;color:#c4b5fd;overflow-wrap:anywhere;"),
                        this.el("code", ref.commit, "font-size:10px;color:var(--aih-muted,#cbd5e1);overflow-wrap:anywhere;text-align:right;")
                    );
                    table.appendChild(row);
                }
                refSection.appendChild(table);
                root.appendChild(refSection);
            }

            const groups = new Map();
            for (const file of files) {
                const category = this.categoryFor(file.path);
                if (!groups.has(category)) groups.set(category, []);
                groups.get(category).push(file);
            }

            for (const [category, entries] of groups) {
                if (category === "Repository identity" && config) {
                    root.appendChild(this.renderConfig(config));
                    const others = entries.filter(file => file.path !== "config");
                    if (!others.length) continue;
                    const otherSection = this.section("سایر اطلاعات هویتی", others.length + " فایل");
                    for (const file of others) otherSection.appendChild(this.fileCard(file));
                    root.appendChild(otherSection);
                    continue;
                }
                const block = this.section(category, entries.length + " فایل");
                for (const file of entries) block.appendChild(this.fileCard(file));
                root.appendChild(block);
            }

            const footer = this.el("div",
                "این گزارش فقط متادیتای شناخته‌شده Git را نمایش می‌دهد؛ آبجکت‌ها و محتوای سورس مخزن دانلود یا پیمایش نشده‌اند.",
                "padding:12px 14px;margin-top:14px;border:1px solid var(--aih-border,#303846);" +
                "border-radius:9px;color:var(--aih-muted,#94a3b8);font-size:11px;");
            root.appendChild(footer);
            return root;
        }

        destroy() {
            this.result = null;
        }
    }

    Framework.register(GitRepositoryInspectorViewer.id, GitRepositoryInspectorViewer);
})(Framework);
