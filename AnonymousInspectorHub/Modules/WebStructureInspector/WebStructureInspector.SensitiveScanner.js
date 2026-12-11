(function (root) {
    "use strict";

    const ns = root.AnonymousInspectorWebStructure =
        root.AnonymousInspectorWebStructure || {};

    class SensitiveScanner {
        constructor(module) {
            this.module = module;
            this.maxCandidates = 40;
            this.maxContentSize = 32 * 1024;
            this.timeout = 6000;
            this.concurrency = 4;

            this.knownFiles = [
                ".env",
                ".env.production",
                ".env.local",
                ".env.backup",
                ".git-credentials",
                "Config",
                ".git",
                ".vs",
                ".htpasswd",
                ".npmrc",
                ".pypirc",
                ".DS_Store",
                "ProjectSettings.json",
                "id_rsa",
                "id_ed25519",
                "web.config",
                "appsettings.json",
                "appsettings.Production.json",
                "wp-config.php",
                "composer.json",
                "composer.lock",
                "package.json",
                "database.yml",
                "local_settings.py",
                "config.php",
                "config.ini",
                "database.ini",
                "backup.sql",
                "database.sql",
                "backup.zip",
                "site-backup.zip",
                "site.zip",
                "error.log",
                "debug.log",
                "laravel.log",
                "php_error.log",
                "credentials.json",
                "secrets.json",
                "secrets.yml",
                "dump.sql",
                "backup.tar.gz"
            ];
        }

        async readLimited(response) {
            if (!response.body) {
                return {
                    text: "",
                    truncated: false
                };
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder();

            let output = "";
            let total = 0;
            let truncated = false;

            try {
                while (total < this.maxContentSize) {
                    const { done, value } = await reader.read();

                    if (done) break;
                    if (!value) continue;

                    const remaining = this.maxContentSize - total;
                    const chunk = value.subarray(0, remaining);

                    output += decoder.decode(chunk, { stream: true });
                    total += chunk.length;

                    if (chunk.length < value.length) {
                        truncated = true;
                        break;
                    }
                }

                if (!truncated && total >= this.maxContentSize) {
                    truncated = true;
                }

                output += decoder.decode();

                return {
                    text: truncated ? "" : output,
                    truncated
                };
            } finally {
                reader.cancel().catch(() => {});
            }
        }

        isHtml(contentType, text) {
            return (
                /text\/html/i.test(contentType) ||
                /^\s*(?:<!doctype html|<html|<head|<body)/i.test(text)
            );
        }

        isTextContent(contentType, text) {
            if (contentType) {
                return /^(?:text\/|application\/(?:json|xml|javascript|x-javascript|x-yaml|yaml|sql))/i
                    .test(contentType);
            }
            return !Array.from(text).some(character => {
                const code = character.charCodeAt(0);
                return code === 0 ||
                    (code < 32 && ![9, 10, 13].includes(code));
            });
        }

        hasSensitiveContent(name, contentType, text) {
            const lower = name.toLowerCase();

            if (
                lower === ".env" ||
                lower.startsWith(".env.") ||
                lower === "wp-config.php"
            ) {
                return /(?:DB_PASSWORD|DB_HOST|APP_KEY|APP_SECRET|API_KEY|DATABASE_URL|SECRET_KEY|PRIVATE_KEY)\s*=/i
                    .test(text);
            }

            if (
                /(?:credentials|secrets|config|settings).*\.json$/i.test(lower) ||
                /\.json$/i.test(lower)
            ) {
                return /"(?:password|secret|client_secret|api_key|access_token|refresh_token|connectionString|private_key)"\s*:/i
                    .test(text);
            }

            if (/\.(?:ini|config|conf|xml|yml|yaml)$/i.test(lower)) {
                return /(?:password|secret|api[_-]?key|connectionString|private[_-]?key|access[_-]?token)/i
                    .test(text);
            }

            if (/\.(?:sql|log|txt)$/i.test(lower)) {
                return /(?:password|secret|token|authorization|CREATE TABLE|INSERT INTO)/i
                    .test(text);
            }

            if (/\.(?:pem|key|crt|cer|p12|pfx)$/i.test(lower)) {
                return /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?(?:PRIVATE KEY|CERTIFICATE)-----/i
                    .test(text);
            }

            return false;
        }

        createRecord(url, status, contentType, mode, confirmed, contentAnalyzed) {
            const record = this.module.analyzer.analyze(
                url.href,
                "sensitive-scan",
                {
                    status,
                    contentType
                }
            );

            if (!record) return null;

            const isNameSensitive =
                record.tags.includes("sensitive-type");

            record.tags = record.tags.filter(tag =>
                !tag.startsWith("sensitive")
            );

            if (confirmed) {
                record.tags.push("sensitive-confirmed");
            } else if (
                (mode === "extension-name" || mode === "both") &&
                isNameSensitive
            ) {
                record.tags.push("sensitive-type");
            }

            record.status = status;

            record.sensitive = {
                confirmed,
                contentAnalyzed,
                valuesStored: false,
                access: "accessible"
            };

            return record;
        }

        createDeniedRecord(url) {
            const record = this.module.analyzer.analyze(
                url.href,
                "sensitive-scan",
                {
                    status: "denied"
                }
            );

            if (!record) return null;

            record.tags = record.tags.filter(tag =>
                !tag.startsWith("sensitive")
            );

            record.status = "denied";

            record.sensitive = {
                confirmed: false,
                contentAnalyzed: false,
                valuesStored: false,
                access: "denied"
            };

            return record;
        }

        async inspectFile(url, mode) {
            const policy = this.module.analyzer.getInspectionPolicy(url.href);
            // Sensitive path lists can intentionally include extensionless
            // files such as .DS_Store, .env variants, and Git metadata. The
            // generic resource classifier does not know every such filename.
            // Skip known binary formats only; probe text and unknown types.
            if (policy.kind === "binary" || policy.kind === "directory") {
                return {
                    url: url.href,
                    status: 0,
                    skipped: true,
                    record: null
                };
            }

            const service = Framework.ResourceScanner;

            if (!service || typeof service.scan !== "function") {
                throw new Error("Central ResourceScanner service is unavailable.");
            }

            const result = await service.scan(url.href, {
                source: "WebStructureInspector.SensitiveScanner",
                needContent: mode === "content" || mode === "both",
                validateContent: true,
                maxContentSize: this.maxContentSize,
                force: true
            });

            if (
                result.status === 404 ||
                result.semanticStatus === "not-found" ||
                result.semanticStatus === "soft-404"
            ) {
                return {
                    url: url.href,
                    status: 404,
                    semanticStatus: result.semanticStatus || "not-found",
                    record: null
                };
            }

            if (
                result.semanticStatus === "soft-redirect" ||
                result.semanticStatus === "redirect"
            ) {
                return {
                    url: url.href,
                    status: 302,
                    semanticStatus: "redirect",
                    record: null
                };
            }

            if (
                result.status === 403 ||
                result.semanticStatus === "soft-403" ||
                result.semanticStatus === "authentication-required"
            ) {
                return {
                    url: url.href,
                    status: 403,
                    record: this.createDeniedRecord(url)
                };
            }

            const central = result.record;
            if (!central) {
                throw new Error(
                    "ResourceScanner returned no resource record (HTTP " +
                    String(result.status ?? "unknown") + ", " +
                    String(result.semanticStatus || "unknown") + ")."
                );
            }

            // A candidate is not a valid file merely because a record
            // exists. Only an exact HTTP 200 with an accessible central
            // validation may enter the sensitive-file tree.
            if (
                result.status !== 200 ||
                central.status !== "accessible" ||
                central.httpStatus !== 200
            ) {
                return {
                    url: url.href,
                    status: result.status,
                    semanticStatus: result.semanticStatus || central.semanticStatus || "unknown",
                    failed: true,
                    reason: "Resource did not pass central HTTP validation.",
                    record: null
                };
            }

            const content = typeof result.content === "string"
                ? result.content
                : "";

            const contentType = central.contentType || "";
            const name = new URL(result.url || url.href).pathname.split("/").pop() || "";
            const contentAnalyzed = Boolean(
                (mode === "content" || mode === "both") &&
                result.contentAvailable &&
                content &&
                this.isTextContent(contentType, content) &&
                !this.isHtml(contentType, content)
            );

            const confirmed = contentAnalyzed &&
                this.hasSensitiveContent(name, contentType, content);

            const record = this.createRecord(
                new URL(result.url || url.href),
                central.status === "accessible" ? "verified" : central.status,
                contentType,
                mode,
                confirmed,
                contentAnalyzed
            );

            return {
                url: result.url || url.href,
                status: result.status,
                record
            };
        }

        async inspectCandidates(candidates, mode) {
            const results = [];
            const missing = [];
            const failed = [];
            let skipped = 0;

            for (
                let i = 0;
                i < candidates.length;
                i += this.concurrency
            ) {
                const batch = candidates.slice(
                    i,
                    i + this.concurrency
                );

                const batchResults = await Promise.all(
                    batch.map(async url => {
                        try {
                            return await this.inspectFile(url, mode);
                        } catch (error) {
                            const failure = {
                                url: url.href,
                                status: 0,
                                error: error?.message || String(error)
                            };
                            root.AnonymousInspectorDiagnostics?.log(
                                "debug",
                                "WebStructureInspector.SensitiveScanner",
                                "candidate-failed",
                                {
                                    path: url.pathname,
                                    message: failure.error
                                }
                            );
                            return {
                                ...failure,
                                failed: true
                            };
                        }
                    })
                );

                for (const result of batchResults) {
                    if (!result || result.skipped) {
                        skipped++;
                        continue;
                    }

                    if (
                        result.status === 404 ||
                        ["not-found", "soft-404"].includes(result.semanticStatus)
                    ) {
                        missing.push(result.url);
                    } else if (result.record) {
                        results.push(result.record);
                    } else if (result.failed) {
                        failed.push({
                            url: result.url,
                            status: result.status,
                            semanticStatus: result.semanticStatus || "unknown",
                            error: result.reason || result.error || "Candidate validation failed."
                        });
                    } else {
                        skipped++;
                    }
                }
            }

            return {
                results,
                missing,
                failed,
                skipped
            };
        }

        matchesConfiguredPath(pattern, pathname) {
            // Escape regex metacharacters with exactly one backslash, then
            // expand the user's wildcard marker.
            const escaped = pattern.split("*").map(part => {
                let output = "";
                const special = ".^$+?()[]{}|\\";
                for (const character of part) {
                    output += special.includes(character)
                        ? "\\" + character
                        : character;
                }
                return output;
            }).join(".*");

            try {
                return new RegExp("^" + escaped + "$", "i").test(pathname);
            } catch (error) {
                console.warn(
                    "[WebStructureInspector] Invalid sensitive path pattern:",
                    pattern,
                    error
                );
                return false;
            }
        }
        async loadGlobalPaths() {
            const saved = await Framework.Storage.getMetadata(
                "web-structure-sensitive-paths"
            );

            // Older settings versions could persist the entire textarea as one
            // array item, including literal "\n" separators. Expand both real
            // and escaped line breaks so each configured path becomes a rule.
            const source = Array.isArray(saved)
                ? saved
                : typeof saved === "string"
                    ? [saved]
                    : [];

            const paths = source.flatMap(value =>
                String(value || "").split(/\r\n?|\n|\\r|\\n/g)
            );

            const normalized = [...new Set(paths
                .map(value => value.trim().replace(/\\/g, "/"))
                .filter(value => value && !value.includes(".."))
                .map(value => value.replace(/^\.\//, ""))
            )];

            return normalized.length
                ? normalized
                : this.knownFiles.map(name => "/" + name);
        }

        async scan(rawDirectory) {
            const directory = new URL(rawDirectory, location.href);

            if (directory.origin !== location.origin) {
                throw new Error("Sensitive scan is restricted to the current origin.");
            }

            if (directory.username || directory.password) {
                throw new Error("URLs containing credentials are not allowed.");
            }

            if (!directory.pathname.endsWith("/")) {
                directory.pathname += "/";
            }

            directory.search = "";
            directory.hash = "";

            const mode = this.module.settings.sensitiveDetection;

            if (!["extension-name", "content", "both"].includes(mode)) {
                throw new Error("Invalid sensitive detection mode.");
            }

            // Absolute patterns target the website root; relative patterns
            // are resolved against the selected directory.
            const candidates = new Map();
            const configuredPaths = await this.loadGlobalPaths();
            const knownRecords = this.module.store.getAll();
            const pathScope = ["root", "current", "both"].includes(
                this.module.settings.sensitivePathScope
            ) ? this.module.settings.sensitivePathScope : "both";
            const currentPath = directory.pathname.endsWith("/")
                ? directory.pathname
                : directory.pathname + "/";
            const isSiteRoot = currentPath === "/";
            const includeRoot = pathScope === "root" || (isSiteRoot && pathScope === "both");
            const includeCurrent = pathScope === "current" || pathScope === "both";

            const addCandidate = pathname => {
                const url = new URL(pathname, location.origin);
                if (url.origin === location.origin) {
                    candidates.set(url.pathname, url);
                }
            };

            for (const rawPattern of configuredPaths) {
                const isRootPattern = rawPattern.startsWith("/");
                let pattern;

                if (pathScope === "root") {
                    // Root-only always checks absolute paths at the website root.
                    if (!isRootPattern) continue;
                    pattern = rawPattern;
                } else if (isRootPattern) {
                    // In current/both mode, existing root-style entries are
                    // treated as paths relative to the selected folder when
                    // the user is scanning a custom directory.
                    pattern = isSiteRoot
                        ? rawPattern
                        : currentPath + rawPattern.replace(/^\/+/, "");
                } else {
                    pattern = currentPath + rawPattern.replace(/^\.\//, "");
                }

                if (!pattern.includes("*")) {
                    addCandidate(pattern);
                    continue;
                }

                for (const name of this.knownFiles) {
                    const pathname = pattern.startsWith(currentPath) && !isSiteRoot
                        ? currentPath + name.replace(/^\/+/, "")
                        : "/" + name.replace(/^\/+/, "");
                    if (this.matchesConfiguredPath(pattern, pathname)) {
                        addCandidate(pathname);
                    }
                }

                for (const record of knownRecords) {
                    if (!record || typeof record.path !== "string") continue;
                    if (!this.matchesConfiguredPath(pattern, record.path)) continue;
                    try {
                        const url = new URL(record.url);
                        if (
                            url.origin === location.origin &&
                            (pathScope === "root" || isSiteRoot || url.pathname.startsWith(currentPath))
                        ) addCandidate(url.pathname);
                    } catch {
                        // Ignore malformed stored URLs.
                    }
                }
            }

            const candidateList = [...candidates.values()]
                .filter(url => {
                    const kind = this.module.analyzer.getInspectionPolicy(url.href).kind;
                    return kind !== "binary" && kind !== "directory";
                });

            console.info(
                "[WebStructureInspector] Sensitive Search started:",
                {
                    configuredPatterns: configuredPaths.length,
                    patterns: configuredPaths.slice(),
                    pathScope,
                    directory: currentPath,
                    candidates: candidateList.length,
                    candidatePaths: candidateList.map(url => url.pathname),
                    mode
                }
            );

            if (!candidateList.length) {
                console.warn(
                    "[WebStructureInspector] Sensitive Search has no candidates. Check the global Sensitive Paths list."
                );
            }

            const resourceScanner = Framework.ResourceScanner;
            if (!resourceScanner || typeof resourceScanner.scan !== "function") {
                throw new Error("Central ResourceScanner service is unavailable.");
            }

            const wasPaused = resourceScanner.getStatus?.()?.paused === true;
            if (wasPaused) {
                await resourceScanner.resume();
            }

            try {
                const inspected = await this.inspectCandidates(
                    candidateList,
                    mode
                );

                console.info(
                    "[WebStructureInspector] Sensitive Search completed:",
                    {
                        checked: candidateList.length,
                        accepted: inspected.results.length,
                        missing: inspected.missing.length,
                        skipped: inspected.skipped,
                        failed: inspected.failed.length
                    }
                );

                if (inspected.failed.length) {
                    root.AnonymousInspectorDiagnostics?.log(
                        "warn",
                        "WebStructureInspector.SensitiveScanner",
                        "scan-partial-failure",
                        {
                            checked: candidateList.length,
                            failed: inspected.failed.length,
                            examples: inspected.failed.slice(0, 10).map(item => ({
                                path: (() => {
                                    try { return new URL(item.url).pathname; }
                                    catch { return ""; }
                                })(),
                                status: item.status,
                                semanticStatus: item.semanticStatus,
                                error: item.error
                            }))
                        }
                    );
                }

                const removed = await this.module.store.removeMany(
                    inspected.missing
                );

                await this.module.store.replaceMany(
                    inspected.results
                );

                return {
                    candidatesChecked: candidateList.length,
                    accepted: inspected.results.length,
                    missing: inspected.missing.length,
                    skipped: inspected.skipped,
                    failed: inspected.failed.length,
                    failures: inspected.failed.slice(0, 20),
                    sensitiveFound: this.module.store.getSensitive().length,
                    removed,
                    scannedAt: new Date().toISOString()
                };
            } finally {
                if (wasPaused && resourceScanner.getStatus?.()?.paused !== true) {
                    await resourceScanner.pause();
                }
            }
        }
    }

    ns.SensitiveScanner = SensitiveScanner;

})(globalThis);