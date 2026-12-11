(function (root) {
    "use strict";

    const ns = root.AnonymousInspectorWebStructure =
        root.AnonymousInspectorWebStructure || {};

    class ResourceAnalyzer {
        constructor() {
            this.sensitiveExtensions = new Set([
                "ini", "conf", "env",
                "sql", "db", "sqlite",
                "bak", "backup", "old",
                "key", "pem", "p12", "pfx",
                "p7b", "p7c", "p8",
                "crt", "cer",
                "log"
            ]);

            this.executableExtensions = new Set([
                "exe", "dll", "msi", "bin", "so", "dylib"
            ]);

            this.sensitiveNames = new Set([
                ".env",
                ".env.local",
                ".env.development",
                ".env.production",
                ".env.staging",
                ".git",
                ".gitignore",
                ".git-credentials",
                ".htaccess",
                ".htpasswd",
                ".npmrc",
                ".pypirc",
                ".dockercfg",
                "id_rsa",
                "id_dsa",
                "id_ecdsa",
                "id_ed25519",
                "web.config",
                "appsettings.json",
                "wp-config.php",
                "database.yml",
                "local_settings.py",
                "backup.sql",
                "database.sql",
                "credentials",
                "credentials.json",
                "secrets.json",
                "secrets.yml"
            ]);

            this.sensitivePatterns = [
                /(^|\/)\.env(?:\.[^/]*)?$/i,
                /(^|\/)(?:config|configuration|settings|secrets|credentials)(?:\.[^/]*)?$/i,
                /(^|\/)(?:id_rsa|id_dsa|id_ecdsa|id_ed25519)(?:\.[^/]*)?$/i,
                /\.(?:sql|sqlite|db)(?:\.(?:gz|zip|tar))?$/i,
                /\.(?:bak|backup|old|orig|save|swp|swo|tmp|dump)$/i,
                /\.(?:pem|key|p12|pfx|p7b|p7c|p8)$/i,
                /\.(?:log|conf|ini)$/i,
                /(?:^|\/)(?:\.git|\.svn)(?:\/|$)/i
            ];

            this.backupPatterns = [
                /backup/i,
                /dump/i,
                /\.(?:bak|backup|old|orig|save|swp|swo|tmp)$/i,
                /\.(?:sql|db)(?:\.\d{4,8}|\.\d{4}-\d{2}-\d{2})?$/i,
                /(?:^|[._-])\d{4}-\d{2}-\d{2}(?:[._-]|$)/i
            ];

            this.imageExtensions = new Set([
                "png", "jpg", "jpeg", "gif", "svg",
                "webp", "ico", "bmp", "avif"
            ]);

            this.fontExtensions = new Set([
                "woff", "woff2", "ttf", "otf", "eot"
            ]);

            this.audioExtensions = new Set([
                "mp3", "wav", "ogg", "m4a", "aac", "flac"
            ]);

            this.videoExtensions = new Set([
                "mp4", "webm", "mov", "avi", "mkv"
            ]);
        }

        getInspectionPolicy(rawUrl) {
            let url;
            try {
                url = new URL(rawUrl, location.href);
            } catch {
                return { kind: "unknown", inspect: false };
            }

            const path = url.pathname.toLowerCase();
            const name = path.split("/").filter(Boolean).pop() || "";
            const extension = (name.match(/\.([a-z0-9]{1,12})$/) || [])[1] || "";

            if (url.origin !== location.origin ||
                !["http:", "https:"].includes(url.protocol)) {
                return { kind: "unknown", inspect: false };
            }

            if (url.pathname.endsWith("/")) {
                return { kind: "directory", inspect: true, needContent: false };
            }

            const binary = new Set([
                "zip", "7z", "rar", "tar", "gz", "bz", "bz2", "xz", "zst",
                "tgz", "iso", "dmg", "img", "png", "jpg", "jpeg", "gif",
                "webp", "avif", "bmp", "ico", "tif", "tiff", "svg",
                "mp3", "wav", "ogg", "m4a", "aac", "flac", "mp4", "m4v",
                "webm", "mov", "avi", "mkv", "mpeg", "mpg", "woff",
                "woff2", "ttf", "otf", "eot", "exe", "dll", "msi", "bin",
                "so", "dylib", "class", "jar", "war", "ear", "wasm", "pdf",
                "psd", "ai", "p12", "pfx", "sqlite", "db"
            ]);
            if (binary.has(extension)) {
                return { kind: "binary", inspect: false };
            }

            const page = new Set([
                "html", "htm", "xhtml", "php", "phtml", "asp", "aspx",
                "jsp", "jspx", "do", "action", "cfm", "shtml"
            ]);
            if (page.has(extension)) {
                return { kind: "page", inspect: true, needContent: true };
            }

            // JavaScript referenced by the live page is already known to the
            // browser. Do not fetch every script again during Watchdog startup.
            // Keep it in the tree as an observed file; JavaScript Viewer fetches
            // the source only when the user explicitly opens it. Grabber still
            // treats this as non-binary and can inspect it during its own run.
            if (["js", "mjs", "cjs", "jsx"].includes(extension)) {
                return { kind: "script", inspect: false, needContent: false };
            }

            const text = new Set([
                "txt", "text", "md", "csv", "tsv", "json", "jsonl", "xml",
                "yml", "yaml", "ini", "conf", "config", "cfg", "env", "log",
                "sql", "css", "php", "phtml", "py", "rb",
                "pl", "sh", "bash", "zsh", "properties", "toml", "graphql",
                "gql", "map", "lock", "pem", "key", "crt", "cer"
            ]);
            const knownTextNames = new Set([
                ".env", ".gitignore", ".gitattributes", ".git-credentials",
                ".htaccess", ".htpasswd", ".npmrc", ".pypirc", ".dockercfg",
                "id_rsa", "id_dsa", "id_ecdsa", "id_ed25519", "credentials",
                "config", "configuration", "settings",
                "web.config", "local_settings.py", "wp-config.php"
            ]);
            const gitText = /\/\.git\/(?:config|head|description|packed-refs)$/i.test(path);
            if (text.has(extension) || knownTextNames.has(name) || gitText) {
                return { kind: "text", inspect: true, needContent: true };
            }

            return { kind: "unknown", inspect: false };
        }

        analyze(rawUrl, source = "unknown", extra = {}) {
            let url;

            try {
                url = new URL(rawUrl, location.href);
            } catch {
                return null;
            }

            if (url.origin !== location.origin) return null;
            if (url.username || url.password) return null;

            const path = url.pathname;
            const normalizedPath = path.toLowerCase();
            const name = path.split("/").filter(Boolean).pop() || "/";
            const lowerName = name.toLowerCase();
            const extensionMatch = name.match(/\.([a-z0-9]{1,12})$/i);
            const extension = extensionMatch
                ? extensionMatch[1].toLowerCase()
                : "";

            // A trailing slash is URL syntax, not proof of a physical
            // directory. Extensionless routes such as /about/ are commonly
            // served as pages; only explicit directory scanners/listings may
            // promote a record to the directory type.
            const isDirectory = path === "/";
            const pageExtensions = new Set([
                "html", "htm", "php", "phtml", "asp", "aspx",
                "jsp", "jspx", "do", "action", "cfm", "shtml"
            ]);
            const tags = [];

            // A URL is not automatically a file just because it has a
            // path segment. Extensionless and dynamic routes remain web
            // addresses; known document/application routes remain pages.
            let type = "endpoint";

            if (isDirectory) {
                type = "directory";
            } else if (pageExtensions.has(extension)) {
                type = "page";
            } else if ([
                "js", "mjs", "cjs"
            ].includes(extension)) {
                type = "javascript";
            } else if (extension === "css") {
                type = "stylesheet";
            } else if (extension === "pdf") {
                type = "document";
            } else if (this.imageExtensions.has(extension)) {
                type = "image";
            } else if (this.fontExtensions.has(extension)) {
                type = "font";
            } else if (this.audioExtensions.has(extension)) {
                type = "audio";
            } else if (this.videoExtensions.has(extension)) {
                type = "video";
            } else if (this.executableExtensions.has(extension)) {
                type = "executable";
                tags.push("executable");
            } else if (extension) {
                // A non-page extension is treated as a file, even when the
                // extension is not in the specialized type lists above.
                type = extension;
            }

            if (
                this.sensitiveExtensions.has(extension) ||
                this.sensitiveNames.has(lowerName) ||
                this.sensitivePatterns.some(pattern =>
                    pattern.test(normalizedPath)
                )
            ) {
                tags.push("sensitive-type");
            }

            if (
                this.backupPatterns.some(pattern =>
                    pattern.test(normalizedPath)
                )
            ) {
                tags.push("backup");
            }

            return {
                url: url.href,
                path,
                name,
                type,
                extension,
                status: extra.status || "observed",
                sources: [source],
                tags,
                contentType: extra.contentType || null,
                size: Number.isFinite(extra.size) ? extra.size : null,
                directoryListing: false
            };
        }
    }

    ns.ResourceAnalyzer = ResourceAnalyzer;

})(globalThis);