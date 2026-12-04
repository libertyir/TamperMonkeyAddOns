(function (Framework) {
    "use strict";

    class GitRepositoryInspectorScanner extends Framework.BaseModule {
        static id = "GitRepositoryInspector_Scanner";
        static title = "Git Repository Inspector Scanner";
        static description = "Discover and analyze publicly exposed Git metadata";
        static scanPolicy = {
            scope: "origin-root",
            defaultTTL: "1d"
        };

        constructor() {
            super();
            this.cancelled = false;
        }

        isValidMetadata(path, content) {
            if (typeof content !== "string" || !content.trim()) return false;
            const value = content.replace(/^\uFEFF/, "").trim();

            if (/^<!doctype\s+html|^<html\b|^<head\b|^<body\b/i.test(value)) {
                return false;
            }

            if (path === "HEAD") {
                return /^(?:ref:\s+refs\/(?:heads|remotes)\/[\w./-]+|[a-f0-9]{40,64})$/i.test(value);
            }
            if (path === "config") {
                return /^\s*\[[^\]]+\]/m.test(value) && /^\s*[\w.-]+\s*=/m.test(value);
            }
            if (path === "packed-refs") {
                return value.split(/\r?\n/).some(line =>
                    /^[a-f0-9]{40,64}\s+refs\//i.test(line)
                );
            }
            if (/^refs\//.test(path)) {
                return /^[a-f0-9]{40,64}$/i.test(value);
            }
            if (/^logs\//.test(path)) {
                return value.split(/\r?\n/).some(line =>
                    /^[a-f0-9]{40,64}\s+[a-f0-9]{40,64}\s+.+\t/.test(line)
                );
            }
            if (path === "objects/info/packs") {
                return /^P\s+pack-[a-f0-9]{40,64}\.pack$/im.test(value);
            }
            if (path === "FETCH_HEAD") {
                return /^[a-f0-9]{40,64}\t/m.test(value);
            }
            if (path === "description") {
                return value.length <= 4096 && !/^\s*[<{[]/.test(value);
            }
            if (path === "info/exclude") {
                return value.length <= 16384 && !/^\s*<(?:!doctype|html)\b/i.test(value);
            }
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
                /^[a-f0-9]{40,64}$/i.test(value)
                    ? { symbolic: false, commit: value.toLowerCase() }
                    : null;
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

        async fetchMetadata(origin, path) {
            const url = new URL("/.git/" + path.split("/").map(encodeURIComponent).join("/"), origin).href;
            try {
                const result = await Framework.SiteIntelligence.scan(url, {
                    source: "GitRepositoryInspector_Scanner",
                    force: true,
                    needContent: true,
                    validateContent: false,
                    maxContentSize: 32768
                });

                if (
                    !result ||
                    result.status !== 200 ||
                    result.record?.httpStatus !== 200 ||
                    result.record?.status !== "accessible" ||
                    !result.contentAvailable ||
                    typeof result.content !== "string" ||
                    !this.isValidMetadata(path, result.content)
                ) {
                    return null;
                }

                return {
                    path,
                    url,
                    content: this.redact(result.content).slice(0, 32768),
                    size: result.content.length,
                    httpStatus: 200
                };
            } catch (error) {
                return null;
            }
        }

        async scan(context = {}) {
            this.cancelled = false;

            let origin;
            try {
                origin = new URL(context.url || context.currentUrl || location.href).origin;
            } catch {
                return null;
            }

            // HEAD is optional: some servers deny it while exposing other
            // valid Git metadata files. Probe each known metadata endpoint.
            const paths = [
                "HEAD",
                "config",
                "packed-refs",
                "refs/heads/main",
                "refs/heads/master",
                "refs/heads/develop",
                "refs/heads/production",
                "refs/tags",
                "description",
                "info/exclude",
                "FETCH_HEAD",
                "objects/info/packs",
                "logs/HEAD",
                "logs/refs/heads/main",
                "logs/refs/heads/master"
            ];

            const files = [];
            let totalBytes = 0;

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

            const headFile = files.find(file => file.path === "HEAD");
            const headInfo = headFile ? this.parseHead(headFile.content) : null;
            const packedRefs = files.find(file => file.path === "packed-refs");
            const refs = packedRefs ? this.parsePackedRefs(packedRefs.content) : [];

            for (const file of files) {
                if (/^refs\//.test(file.path)) {
                    const commit = file.content.trim().toLowerCase();
                    if (/^[a-f0-9]{40,64}$/.test(commit)) {
                        refs.push({ commit, ref: file.path });
                    }
                }
            }

            const directRef = headInfo?.symbolic
                ? files.find(file => file.path === headInfo.ref)
                : null;
            const currentCommit = headInfo?.commit ||
                (directRef ? directRef.content.trim().toLowerCase() : null);

            // A valid Git config, ref, reflog, FETCH_HEAD, pack index listing,
            // or packed-refs file is sufficient evidence even without HEAD.
            const evidencePaths = new Set([
                "config",
                "packed-refs",
                "FETCH_HEAD",
                "objects/info/packs"
            ]);
            const hasRepositoryEvidence = files.some(file =>
                evidencePaths.has(file.path) ||
                /^refs\//.test(file.path) ||
                /^logs\//.test(file.path)
            );

            if (!hasRepositoryEvidence) {
                this.available = false;
                return null;
            }

            this.available = true;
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
                files: files.map(file => ({
                    path: file.path,
                    url: file.url,
                    size: file.size,
                    content: file.content
                })),
                totalFiles: files.length,
                totalBytes
            };
        }

        stop() {
            this.cancelled = true;
        }

        destroy() {
            this.cancelled = true;
        }
    }

    Framework.register(GitRepositoryInspectorScanner.id, GitRepositoryInspectorScanner);
})(Framework);
