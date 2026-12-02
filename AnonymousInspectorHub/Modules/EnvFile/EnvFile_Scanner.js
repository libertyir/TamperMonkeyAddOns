(function(Framework){"use strict";class EnvFileViewerScanner extends Framework.BaseModule{

        static id = "EnvFile_Scanner";
        static title = "Environment File";
        static description = "View and download exposed environment files";
        static icon = "🔐";
        static scanPolicy = {
            scope: "origin-root",
            defaultTTL: "7d"
        };


        getResult() {
            if (this.fileContent === null) {
                return null;
            }

            return {
                page: window.location.href,
                fileUrl: this.fileUrl,
                fileName: ".env",
                scannedAt: this.scannedAt,
                contentLength: this.fileContent.length,
                content: this.fileContent
            };
        }

        looksLikeEnvironmentFile(content) {
            if (typeof content !== "string" || !content.trim()) {
                return false;
            }

            if (/^\s*(?:<!doctype\s+html|<html|<head|<body)/i.test(content)) {
                return false;
            }

            return content.split(/\r?\n/).some(line =>
                /^\s*(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*=/.test(line)
            );
        }

        async runScan() {
            this.available = false;
            this.fileUrl = null;
            this.fileContent = null;
            this.scannedAt = new Date().toISOString();

            const url = new URL("/.env", window.location.origin);

            try {
                const response = await Framework.SiteIntelligence.fetch(url.href, {
                    method: "GET",
                    credentials: "same-origin",
                    redirect: "follow",
                    cache: "no-store",
                    moduleValidator: ({ content }) =>
                        this.looksLikeEnvironmentFile(content)
                });

                if (!response.ok) {
                    if (response.status === 422) console.warn("[EnvFile_Scanner] HTTP 200 response rejected by validation:", {
                        url: url.href,
                        reason: "Response did not contain a plausible .env KEY=value assignment or was HTML."
                    });
                    return;
                }

                const finalUrl = new URL(response.url);

                if (finalUrl.origin !== location.origin) {
                    if (response.status === 200) console.warn("[EnvFile_Scanner] HTTP 200 response rejected:", {
                        url: url.href, reason: "Final response origin differs from the requested site.", finalUrl: finalUrl.href
                    });
                    return;
                }

                const content = await response.text();

                if (!content.trim()) {
                    if (response.status === 200) console.warn("[EnvFile_Scanner] HTTP 200 response rejected:", {
                        url: url.href, reason: "Response body is empty."
                    });
                    return;
                }

                this.fileUrl = finalUrl.href;
                this.fileContent = content;
                this.available = true;

            } catch (error) {
                console.error("[EnvFile Viewer]", error);
            }
        }

        constructor() {
            super();
            this.available = false;
            this.fileUrl = null;
            this.fileContent = null;
            this.scannedAt = null;
        }
async scan(context={}){await this.runScan(context);if(!this.available)return null;const result=await this.getResult();if(!result||typeof result!=="object")return null;const origin=new URL(context.url||context.currentUrl||location.href).origin;return {...result,directoryUrl:context.directoryUrl||context.scope||origin+"/"};}}
Framework.register(EnvFileViewerScanner.id,EnvFileViewerScanner);})(Framework);