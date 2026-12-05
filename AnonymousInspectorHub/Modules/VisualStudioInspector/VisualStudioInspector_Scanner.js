(function (Framework) {
    "use strict";

    class VisualStudioInspectorScanner extends Framework.BaseModule {
        static id = "VisualStudioInspector_Scanner";
        static title = "Visual Studio Workspace Scanner";
        static description = "Inspect exposed Visual Studio workspace metadata and discover project source files";
        static scanPolicy = { scope: "origin-root", defaultTTL: "1d" };

        constructor() {
            super();
            this.cancelled = false;
        }

        async requestText(url, maxContentSize = 100000) {
            if (this.cancelled) throw new Error("Inspection cancelled");
            try {
                const result = await Framework.SiteIntelligence.scan(url, {
                    source: "VisualStudioInspector_Scanner",
                    force: true,
                    needContent: true,
                    validateContent: false,
                    maxContentSize
                });
                const status = result?.record?.httpStatus ?? result?.httpStatus ??
                    (typeof result?.status === "number" ? result.status : null);
                if (!result || (status !== null && status !== 200) ||
                    !result.contentAvailable || typeof result.content !== "string") return null;
                return result.content;
            } catch {
                return null;
            }
        }

        redact(content) {
            return String(content)
                .replace(/((?:password|passwd|token|secret|clientSecret|apiKey|authorization)\s*["'=:\s]+)[^"'<\s,}]+/gi, "$1[REDACTED]")
                .replace(/(connectionString\s*=\s*")[^"]*(")/gi, "$1[REDACTED]$2")
                .replace(/(https?:\/\/)[^\s/@:]+:[^\s/@]+@/gi, "$1[REDACTED]@");
        }

        parseListing(html, directoryUrl) {
            if (typeof html !== "string" ||
                !/(Index of|Directory listing|<table[^>]+class=["'][^"']*(?:directory|listing)|<title>.*(?:directory|index of))/i.test(html)) {
                return null;
            }

            const links = [];
            const pattern = /<a\b[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
            let match;
            while ((match = pattern.exec(html)) && links.length < 500) {
                const href = (match[1] || match[2] || match[3] || "").replace(/&amp;/gi, "&");
                if (!href || href === "../" || href === "./" || href.startsWith("?") ||
                    href.startsWith("#") || /^javascript:/i.test(href)) continue;
                let url;
                try { url = new URL(href, directoryUrl); } catch { continue; }
                if (url.origin !== location.origin || !url.pathname.startsWith(new URL(directoryUrl).pathname)) continue;
                const name = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() || "");
                if (!name || name === "." || name === "..") continue;
                links.push({
                    name,
                    url: url.href,
                    path: url.pathname,
                    directory: url.pathname.endsWith("/"),
                    label: match[4].replace(/<[^>]+>/g, "").trim()
                });
            }
            return links.length ? links : [];
        }

        async fetchWorkspaceMetadata(origin) {
            const candidates = [
                "VSWorkspaceState.json",
                "ProjectSettings.json",
                "launch.vs.json",
                "solution.vs.json",
                "config/applicationhost.config"
            ];
            const found = [];
            for (const relativePath of candidates) {
                if (this.cancelled) break;
                const url = new URL("/.vs/" + relativePath.split("/").map(encodeURIComponent).join("/"), origin).href;
                const content = await this.requestText(url, 65536);
                if (content === null) continue;
                const clean = this.redact(content).slice(0, 65536);
                const trimmed = clean.trim();
                const validJson = /\.json$/i.test(relativePath) && (() => {
                    try { JSON.parse(trimmed); return true; } catch { return false; }
                })();
                const validXml = /\.config$/i.test(relativePath) && /<configuration\b|<configuration\s*>/i.test(trimmed);
                if (!validJson && !validXml) continue;
                found.push({
                    path: ".vs/" + relativePath,
                    url,
                    size: clean.length,
                    content: clean,
                    format: validJson ? "json" : "xml",
                    category: relativePath.includes("applicationhost")
                        ? "IIS Express configuration"
                        : relativePath.includes("launch")
                            ? "Launch configuration"
                            : relativePath.includes("Workspace")
                                ? "Workspace state"
                                : "Project settings"
                });
            }
            return found;
        }

        async discoverSourceTree(origin) {
            const queue = [{ url: origin + "/", depth: 0 }];
            const visited = new Set();
            const discovered = new Map();
            const ignored = /(^|\/)(?:\.git|\.vs|node_modules|packages|vendor|bin|obj|debug|release|dist|build|coverage|\.idea|\.vscode)(\/|$)/i;
            const sourcePattern = /\.(?:sln|slnx|csproj|vbproj|fsproj|vcxproj|props|targets|cs|vb|fs|cpp|c|h|hpp|js|jsx|ts|tsx|json|xml|config|razor|cshtml|xaml|resx|html|css|scss|sql|md)$/i;

            while (queue.length && visited.size < 45 && discovered.size < 350 && !this.cancelled) {
                const current = queue.shift();
                if (visited.has(current.url) || current.depth > 3) continue;
                visited.add(current.url);
                const html = await this.requestText(current.url, 180000);
                if (!html) continue;
                const links = this.parseListing(html, current.url);
                if (!links) continue;

                for (const link of links) {
                    if (ignored.test(link.path)) continue;
                    if (link.directory) {
                        if (current.depth < 3) queue.push({ url: link.url, depth: current.depth + 1 });
                    } else if (sourcePattern.test(link.name)) {
                        discovered.set(link.path, link);
                    }
                }
            }

            const files = [];
            let totalBytes = 0;
            const selected = [...discovered.values()]
                .sort((a, b) => a.path.localeCompare(b.path))
                .slice(0, 100);

            for (const item of selected) {
                if (this.cancelled || totalBytes >= 524288) break;
                const content = await this.requestText(item.url, 65536);
                if (content === null || content.length > 65536) continue;
                const size = new TextEncoder().encode(content).length;
                if (totalBytes + size > 524288) continue;
                files.push({
                    path: item.path.replace(/^\/+/, ""),
                    url: item.url,
                    size,
                    content: this.redact(content).slice(0, 65536)
                });
                totalBytes += size;
            }

            return {
                directoryListingAvailable: visited.size > 0 && discovered.size > 0,
                directoriesChecked: visited.size,
                discoveredFiles: discovered.size,
                files,
                totalBytes,
                truncated: discovered.size > 100 || totalBytes >= 524288
            };
        }

        analyze(sourceFiles, metadataFiles) {
            const byExtension = {};
            const projects = [];
            const solutions = [];
            const code = [];
            for (const file of sourceFiles) {
                const name = file.path.split("/").pop();
                const extension = (name.match(/\.([^.]+)$/)?.[1] || "(none)").toLowerCase();
                byExtension[extension] = (byExtension[extension] || 0) + 1;
                if (/\.slnx?$/i.test(name)) solutions.push(file.path);
                else if (/\.(?:csproj|vbproj|fsproj|vcxproj)$/i.test(name)) projects.push(file.path);
                else if (/\.(?:cs|vb|fs|cpp|c|h|hpp|js|jsx|ts|tsx|razor|cshtml)$/i.test(name)) code.push(file.path);
            }

            const workspaceState = metadataFiles.find(file => file.path.endsWith("VSWorkspaceState.json"));
            let workspace = null;
            if (workspaceState) {
                try { workspace = JSON.parse(workspaceState.content); } catch { /* ignored */ }
            }
            return {
                byExtension,
                projects,
                solutions,
                codeFiles: code.length,
                metadataCount: metadataFiles.length,
                workspace
            };
        }

        async scan(context = {}) {
            this.cancelled = false;
            let origin;
            try { origin = new URL(context.url || context.currentUrl || location.href).origin; }
            catch { return null; }

            const metadataFiles = await this.fetchWorkspaceMetadata(origin);
            if (!metadataFiles.length) {
                this.available = false;
                return null;
            }

            const sourceTree = await this.discoverSourceTree(origin);
            const analysis = this.analyze(sourceTree.files, metadataFiles);
            this.available = true;
            return {
                available: true,
                workspaceFound: true,
                schemaVersion: 1,
                page: context.url || context.currentUrl || location.href,
                directoryUrl: origin + "/",
                workspaceUrl: origin + "/.vs/",
                scannedAt: new Date().toISOString(),
                metadataFiles,
                sourceTree,
                analysis
            };
        }

        stop() { this.cancelled = true; }
        destroy() { this.cancelled = true; }
    }

    Framework.register(VisualStudioInspectorScanner.id, VisualStudioInspectorScanner);
})(Framework);
