(function (Framework) {
    "use strict";

    class GitRepositoryInspectorScanner extends Framework.BaseModule {
        static id = "GitRepositoryInspector_Scanner";
        static title = "Git Repository Inspector Scanner";
        static description = "Discover exposed Git metadata and retrieve public source trees";
        static scanPolicy = { scope: "origin-root", defaultTTL: "1d" };

        constructor() {
            super();
            this.cancelled = false;
        }

        isValidMetadata(path, content) {
            if (typeof content !== "string" || !content.trim()) return false;
            const value = content.replace(/^\uFEFF/, "").trim();
            if (/^<!doctype\s+html|^<html\b|^<head\b|^<body\b/i.test(value)) return false;
            if (path === "HEAD") return /^(?:ref:\s+refs\/(?:heads|remotes)\/[\w./-]+|[a-f0-9]{40,64})$/i.test(value);
            if (path === "config") return /^\s*\[[^\]]+\]/m.test(value) && /^\s*[\w.-]+\s*=/m.test(value);
            if (path === "packed-refs") return value.split(/\r?\n/).some(line => /^[a-f0-9]{40,64}\s+refs\//i.test(line));
            if (/^refs\//.test(path)) return /^[a-f0-9]{40,64}$/i.test(value);
            if (/^logs\//.test(path)) return value.split(/\r?\n/).some(line => /^[a-f0-9]{40,64}\s+[a-f0-9]{40,64}\s+.+\t/.test(line));
            if (path === "objects/info/packs") return /^P\s+pack-[a-f0-9]{40,64}\.pack$/im.test(value);
            if (path === "FETCH_HEAD") return /^[a-f0-9]{40,64}\t/m.test(value);
            if (path === "description") return value.length <= 4096 && !/^\s*[<{[]/.test(value);
            if (path === "info/exclude") return value.length <= 16384 && !/^\s*<(?:!doctype|html)\b/i.test(value);
            return false;
        }

        redact(content) {
            return String(content)
                .replace(/(^\s*(?:password|passwd|token|secret|extraheader|authorization)\s*=\s*).*$/gim, "$1[REDACTED]")
                .replace(/(https?:\/\/)[^\s/@:]+:[^\s/@]+@/gi, "$1[REDACTED]@");
        }

        parseHead(content) {
            const value = String(content || "").trim();
            const match = value.match(/^ref:\s+(refs\/(?:heads|remotes)\/[\w./-]+)$/i);
            return match ? { symbolic: true, ref: match[1] } :
                /^[a-f0-9]{40,64}$/i.test(value) ? { symbolic: false, commit: value.toLowerCase() } : null;
        }

        parsePackedRefs(content) {
            if (typeof content !== "string") return [];
            return content.split(/\r?\n/)
                .filter(line => /^[a-f0-9]{40,64}\s+refs\//i.test(line))
                .slice(0, 200)
                .map(line => {
                    const parts = line.trim().split(/\s+/);
                    return { commit: parts[0].toLowerCase(), ref: parts[1] };
                });
        }

        async requestResult(url, maxContentSize = 100000) {
            if (this.cancelled) throw new Error("Inspection cancelled");
            try {
                return await Framework.SiteIntelligence.scan(url, {
                    source: "GitRepositoryInspector_Scanner",
                    force: true,
                    needContent: true,
                    validateContent: false,
                    maxContentSize
                });
            } catch (error) {
                return null;
            }
        }

        async requestText(url, maxContentSize = 100000) {
            const result = await this.requestResult(url, maxContentSize);
            const httpStatus = result?.record?.httpStatus ?? result?.httpStatus ??
                (typeof result?.status === "number" ? result.status : null);
            if (!result || (httpStatus !== null && httpStatus !== 200) ||
                !result.contentAvailable || typeof result.content !== "string") return null;
            return result.content;
        }

        async probeGitDirectory(origin) {
            const url = new URL("/.git/", origin).href;
            const result = await this.requestResult(url, 16384);
            if (!result) return { exists: false, reason: "no-response" };
            const httpStatus = result?.record?.httpStatus ?? result?.httpStatus ??
                (typeof result?.status === "number" ? result.status : null);
            const semanticStatus = result?.record?.semanticStatus ?? result?.semanticStatus;
            const status = result?.status;
            if (httpStatus === 404 || semanticStatus === "not-found" || status === "not-found") {
                return { exists: false, reason: "not-found" };
            }
            if (httpStatus === 403 || semanticStatus === "forbidden" ||
                status === "access-denied" || status === "forbidden") {
                return { exists: true, restricted: true, url };
            }
            if (httpStatus === 200 || status === "accessible" || result?.contentAvailable === true) {
                const content = typeof result.content === "string" ? result.content : "";
                if (/\b(?:404|403)\s+(?:not found|forbidden)|page not found|access denied/i.test(content) &&
                    !/Index of \/\.git|directory listing/i.test(content)) {
                    return { exists: false, reason: "error-page" };
                }
                return { exists: true, restricted: false, url };
            }
            return { exists: false, reason: "unconfirmed" };
        }

        async fetchMetadata(origin, path) {
            const url = new URL("/.git/" + path.split("/").map(encodeURIComponent).join("/"), origin).href;
            const content = await this.requestText(url, 32768);
            if (content === null || !this.isValidMetadata(path, content)) return null;
            return { path, url, content: this.redact(content).slice(0, 32768), size: content.length, httpStatus: 200 };
        }

        parseGitHubRemote(config) {
            const lines = String(config || "").split(/\r?\n/);
            let section = "";
            const candidates = [];
            for (const line of lines) {
                const heading = line.match(/^\s*\[remote\s+"([^"]+)"\]\s*$/i);
                if (heading) { section = heading[1]; continue; }
                if (/^\s*\[/.test(line)) { section = ""; continue; }
                if (section && /^\s*url\s*=/i.test(line)) {
                    candidates.push({ name: section, url: line.replace(/^\s*url\s*=\s*/i, "").trim() });
                }
            }
            for (const remote of candidates) {
                const value = remote.url.replace(/\.git$/i, "").trim();
                const match = value.match(/(?:https?:\/\/|ssh:\/\/git@|git@)github\.com[:/]([^/\s]+)\/([^/\s#?]+)/i);
                if (match) return {
                    name: remote.name,
                    url: "https://github.com/" + match[1] + "/" + match[2],
                    owner: match[1],
                    repository: match[2]
                };
            }
            return null;
        }

        async fetchGitHubSource(remote) {
            const apiBase = "https://api.github.com/repos/" +
                encodeURIComponent(remote.owner) + "/" + encodeURIComponent(remote.repository);
            const repositoryInfoText = await this.requestText(apiBase, 50000);
            if (!repositoryInfoText) return {
                connected: false, provider: "GitHub", remoteUrl: remote.url,
                reason: "مخزن GitHub از طریق API قابل دسترسی نیست؛ ممکن است خصوصی، حذف‌شده یا محدود شده باشد."
            };

            let repositoryInfo;
            try { repositoryInfo = JSON.parse(repositoryInfoText); } catch {
                return { connected: false, provider: "GitHub", remoteUrl: remote.url, reason: "پاسخ API مخزن قابل解析 نبود." };
            }
            const branch = repositoryInfo.default_branch;
            if (!branch) return { connected: false, provider: "GitHub", remoteUrl: remote.url, reason: "شاخه پیش‌فرض مخزن مشخص نشد." };

            const treeUrl = apiBase + "/git/trees/" + encodeURIComponent(branch) + "?recursive=1";
            const treeText = await this.requestText(treeUrl, 1200000);
            if (!treeText) return {
                connected: false, provider: "GitHub", remoteUrl: remote.url, branch,
                reason: "دریافت درخت Git ناموفق بود؛ احتمالاً مخزن بزرگ یا دسترسی API محدود است."
            };

            let treeResponse;
            try { treeResponse = JSON.parse(treeText); } catch {
                return { connected: false, provider: "GitHub", remoteUrl: remote.url, branch, reason: "ساختار درخت Git قابل解析 نبود." };
            }
            if (!Array.isArray(treeResponse.tree)) {
                return { connected: false, provider: "GitHub", remoteUrl: remote.url, branch, reason: treeResponse.message || "درخت فایل‌ها در پاسخ API وجود ندارد." };
            }

            const sourcePattern = /\.(?:js|jsx|mjs|cjs|ts|tsx|py|php|java|kt|go|rs|cs|vb|cpp|c|h|hpp|rb|swift|scala|sh|ps1|sql|html|htm|css|scss|less|vue|svelte|json|ya?ml|toml|xml|md|txt)$/i;
            const ignoredPath = /(^|\/)(?:node_modules|vendor|dist|build|coverage|\.next|\.nuxt|target|Pods|bin|obj)(\/|$)/i;
            const entries = treeResponse.tree
                .filter(item => item && item.type === "blob" && typeof item.path === "string" &&
                    sourcePattern.test(item.path) && !ignoredPath.test(item.path) &&
                    !/(?:^|\/)(?:package-lock|yarn\.lock|pnpm-lock|composer\.lock|Cargo\.lock|Gemfile\.lock)/i.test(item.path))
                .sort((a, b) => a.path.localeCompare(b.path))
                .slice(0, 120);

            const files = [];
            let totalBytes = 0;
            for (const item of entries) {
                if (this.cancelled || totalBytes >= 786432) break;
                if (Number(item.size) > 65536) continue;
                const rawUrl = "https://raw.githubusercontent.com/" + remote.owner + "/" +
                    remote.repository + "/" + branch.split("/").map(encodeURIComponent).join("/") + "/" +
                    item.path.split("/").map(encodeURIComponent).join("/");
                const content = await this.requestText(rawUrl, Math.min(70000, 65536));
                if (content === null) continue;
                const size = new TextEncoder().encode(content).length;
                if (size > 65536 || totalBytes + size > 786432) continue;
                files.push({
                    path: item.path,
                    url: rawUrl,
                    size,
                    content: content.slice(0, 65536),
                    sha: item.sha || null
                });
                totalBytes += size;
            }

            return {
                connected: true,
                provider: "GitHub",
                remoteUrl: remote.url,
                repositoryUrl: repositoryInfo.html_url || remote.url,
                owner: remote.owner,
                repository: remote.repository,
                branch,
                commit: treeResponse.sha || null,
                totalTreeFiles: treeResponse.tree.filter(item => item && item.type === "blob").length,
                sourceFiles: files,
                sourceBytes: totalBytes,
                truncated: entries.length >= 120 || totalBytes >= 786432
            };
        }

        async scan(context = {}) {
            this.cancelled = false;
            let origin;
            try { origin = new URL(context.url || context.currentUrl || location.href).origin; }
            catch { return null; }

            // Probe the .git directory itself before requesting any descendants.
            const directoryProbe = await this.probeGitDirectory(origin);
            if (!directoryProbe.exists) {
                this.available = false;
                return null;
            }

            const files = [];
            let totalBytes = 0;
            const paths = [
                "HEAD", "config", "packed-refs",
                "refs/heads/main", "refs/heads/master",
                "refs/heads/develop", "refs/heads/production",
                "description", "info/exclude", "FETCH_HEAD",
                "objects/info/packs", "logs/HEAD",
                "logs/refs/heads/main", "logs/refs/heads/master"
            ];

            for (const path of paths) {
                if (this.cancelled) throw new Error("Git repository inspection was cancelled.");
                if (totalBytes >= 131072) break;
                const file = await this.fetchMetadata(origin, path);
                if (!file) continue;
                const remaining = 131072 - totalBytes;
                file.content = file.content.slice(0, remaining);
                totalBytes += file.content.length;
                files.push(file);
            }

            // If HEAD points to a non-standard branch, inspect that exact ref too.
            const initialHead = files.find(file => file.path === "HEAD");
            const initialHeadInfo = initialHead ? this.parseHead(initialHead.content) : null;
            if (initialHeadInfo?.symbolic && !files.some(file => file.path === initialHeadInfo.ref) &&
                totalBytes < 131072) {
                const file = await this.fetchMetadata(origin, initialHeadInfo.ref);
                if (file) {
                    const remaining = 131072 - totalBytes;
                    file.content = file.content.slice(0, remaining);
                    totalBytes += file.content.length;
                    files.push(file);
                }
            }

            const headFile = files.find(file => file.path === "HEAD");
            const headInfo = headFile ? this.parseHead(headFile.content) : null;
            const packedRefs = files.find(file => file.path === "packed-refs");
            const refs = packedRefs ? this.parsePackedRefs(packedRefs.content) : [];
            for (const file of files) {
                if (/^refs\//.test(file.path)) {
                    const commit = file.content.trim().toLowerCase();
                    if (/^[a-f0-9]{40,64}$/.test(commit)) refs.push({ commit, ref: file.path });
                }
            }
            const directRef = headInfo?.symbolic ? files.find(file => file.path === headInfo.ref) : null;
            const currentCommit = headInfo?.commit || (directRef ? directRef.content.trim().toLowerCase() : null);
            const evidencePaths = new Set(["config", "packed-refs", "FETCH_HEAD", "objects/info/packs"]);
            const hasRepositoryEvidence = files.some(file =>
                evidencePaths.has(file.path) || /^refs\//.test(file.path) || /^logs\//.test(file.path));

            if (!hasRepositoryEvidence) { this.available = false; return null; }

            const configFile = files.find(file => file.path === "config");
            const remote = configFile ? this.parseGitHubRemote(configFile.content) : null;
            let sourceConnection = {
                connected: false,
                reason: remote ? "در حال اتصال به مخزن مبدأ انجام نشد." :
                    "آدرس remote قابل‌شناسایی GitHub در فایل config پیدا نشد؛ فقط متادیتای Git در دسترس است."
            };
            if (remote) sourceConnection = await this.fetchGitHubSource(remote);

            this.available = true;
            const sourceFiles = Array.isArray(sourceConnection.sourceFiles) ? sourceConnection.sourceFiles : [];
            return {
                available: true,
                repositoryFound: true,
                page: context.url || context.currentUrl || location.href,
                directoryUrl: origin + "/",
                gitDirectoryUrl: origin + "/.git/",
                scannedAt: new Date().toISOString(),
                head: headInfo,
                headAvailable: Boolean(headInfo),
                currentCommit,
                branches: refs.filter(item => item.ref.startsWith("refs/heads/")),
                tags: refs.filter(item => item.ref.startsWith("refs/tags/")),
                files: files.map(file => ({ path: file.path, url: file.url, size: file.size, content: file.content })),
                totalFiles: files.length,
                totalBytes,
                sourceConnection: {
                    connected: sourceConnection.connected === true,
                    provider: sourceConnection.provider || null,
                    remoteUrl: sourceConnection.remoteUrl || remote?.url || null,
                    repositoryUrl: sourceConnection.repositoryUrl || null,
                    owner: sourceConnection.owner || remote?.owner || null,
                    repository: sourceConnection.repository || remote?.repository || null,
                    branch: sourceConnection.branch || null,
                    commit: sourceConnection.commit || null,
                    totalTreeFiles: sourceConnection.totalTreeFiles || 0,
                    sourceFiles,
                    sourceBytes: sourceConnection.sourceBytes || 0,
                    truncated: sourceConnection.truncated === true,
                    reason: sourceConnection.reason || null
                }
            };
        }

        stop() { this.cancelled = true; }
        destroy() { this.cancelled = true; }
    }

    Framework.register(GitRepositoryInspectorScanner.id, GitRepositoryInspectorScanner);
})(Framework);
