(function (Framework) {
    "use strict";
    class GitConfigScanner extends Framework.BaseModule {
        static id = "GitConfig_Scanner";
        static title = "Git Config Scanner";
        static description = "Fetch and validate an exposed Git configuration";
        static scanPolicy = { scope: "origin-root", defaultTTL: "1h" };
        constructor() { super(); this.cancelled = false; }
        async scan(context = {}) {
            this.cancelled = false;
            const pageUrl = typeof context.url === "string" ? context.url : window.location.href;
            const origin = new URL(pageUrl).origin;
            const directoryUrl = origin + "/";
            const fileUrl = new URL("/.git/config", origin).href;

            const validation = await Framework.SiteIntelligence.scan(fileUrl, {
                source: "GitConfig_Scanner",
                force: true,
                needContent: true,
                validateContent: false,
                expectedFormat: "git-config",
                maxContentSize: 262144
            });

            if (this.cancelled) throw new Error("Git Config scan was cancelled.");

            const content = validation.content;
            const validHttpResponse =
                validation.status === 200 &&
                validation.record?.httpStatus === 200 &&
                validation.record?.status === "accessible" &&
                !["soft-404", "soft-403", "soft-redirect", "redirect",
                    "authentication-required", "invalid-content", "http-error"]
                    .includes(validation.semanticStatus);

            const rejectionReasons = [];
            if (!validHttpResponse) rejectionReasons.push("Central HTTP/semantic validation failed: " + (validation.semanticStatus || validation.record?.status || "unknown"));
            if (!validation.contentAvailable) rejectionReasons.push("Response content was not available.");
            if (typeof content !== "string" || !content.trim()) rejectionReasons.push("Response body is empty or not text.");
            if (typeof content === "string" && content.length > 262144) rejectionReasons.push("Response exceeds the 256 KB limit.");
            if (typeof content === "string" && content.trim() && !/^\s*\[[^\]]+\]/m.test(content)) rejectionReasons.push("No Git config section header such as [core] was found.");
            if (typeof content === "string" && content.trim() && !/^\s*[\w.-]+\s*=/m.test(content)) rejectionReasons.push("No Git config key=value assignment was found.");

            if (rejectionReasons.length) {
                if (validation.status === 200 && validation.record?.httpStatus === 200) {
                    console.warn("[GitConfig_Scanner] HTTP 200 response rejected:", {
                        url: fileUrl,
                        reasons: rejectionReasons,
                        semanticStatus: validation.semanticStatus,
                        contentType: validation.record?.contentType,
                        contentLength: content?.length ?? null
                    });
                }
                return {
                    available: false,
                    page: pageUrl,
                    directoryUrl,
                    fileUrl,
                    fileName: ".git/config",
                    scannedAt: new Date().toISOString(),
                    contentLength: 0,
                    content: null,
                    unavailableReason: "The .git/config resource is not publicly accessible or did not contain a valid Git configuration.",
                    httpStatus: validation.status ?? validation.record?.httpStatus ?? null
                };
            }

            return {
                available: true,
                page: pageUrl,
                directoryUrl,
                fileUrl,
                fileName: ".git/config",
                scannedAt: new Date().toISOString(),
                contentLength: content.length,
                content
            };
        }
        stop() { this.cancelled = true; }
        destroy() { this.cancelled = true; }
    }
    Framework.register(GitConfigScanner.id, GitConfigScanner);
})(Framework);
