(function(Framework){"use strict";class CommonTestFilesViewerScanner extends Framework.BaseModule{

        static id = "CommonTestFiles_Scanner";
        static title = "Common Test Files";
        static description = "Find common test pages and files";
        static icon = "🧪";
        static scanPolicy = {
            scope: "origin-root",
            defaultTTL: "7d"
        };


        destroy() {
            this.foundFiles = [];
            this.pleskFindings = [];
            this.pleskTest = null;
        }

        getResult() {
            return {
                page: window.location.href,
                scannedAt: this.scannedAt,
                totalFound: this.foundFiles.length,
                pleskFound: this.pleskFindings.length,
                pleskFindings: this.pleskFindings,
                foundFiles: this.foundFiles.map(file => ({
                    path: file.path,
                    url: file.url
                }))
            };
        }

        loadPleskTest() {
            if (this.pleskTest) return this.pleskTest;
            const globalName = "AnonymousInspectorCommonTestFilesPleskTest";
            if (typeof globalThis[globalName] !== "function") {
                const assetId = "Modules_CommonTestFilesModule_CommonTestFiles_PleskTest";
                const source = Framework.getAssetTextById(assetId);
                if (typeof source !== "string" || !source.trim()) {
                    throw new Error("Plesk test asset is unavailable: " + assetId);
                }
                new Function(source + "\n//# sourceURL=asset://" + assetId)();
            }
            const Detector = globalThis[globalName];
            if (typeof Detector !== "function") {
                throw new Error("Plesk test asset did not register its detector.");
            }
            this.pleskTest = new Detector();
            return this.pleskTest;
        }

        async runPleskTest() {
            const detector = this.loadPleskTest();
            const results = [];
            const origin = window.location.origin;
            for (const path of detector.getCandidates()) {
                const url = new URL(path, origin + "/");
                if (url.origin !== origin) continue;
                try {
                    const response = await Framework.ResourceScanner.fetch(url.href, {
                        method: "GET",
                        credentials: "same-origin",
                        redirect: "follow",
                        cache: "no-store"
                    });
                    const finalUrl = response.url || url.href;
                    if (!response.ok || new URL(finalUrl).origin !== origin) continue;
                    const content = await response.text();
                    const finding = detector.analyze(content, finalUrl);
                    if (finding) results.push({ ...finding, status: response.status, testedPath: path });
                } catch (error) {
                    // Missing optional Plesk test endpoints are expected.
                }
            }
            return results;
        }

        async runScan() {
            this.available = false;
            this.foundFiles = [];
            this.scannedAt = new Date().toISOString();

            const base = new URL("/", window.location.origin);

            const candidates = [
                "test.php",
                "test.aspx",
                "test",
                "test.html",
                "test.asp",
                "testing.php",
                "test/index.html",
                "index2.php",
                "index3.php",
                "index2.aspx",
                "index3.aspx"
            ];

            // Sequential GET requests allow central soft-404/soft-403 validation.
            for (const path of candidates) {
                const url = new URL(path, base);

                if (url.origin !== window.location.origin) {
                    continue;
                }

                try {
                    const response = await Framework.ResourceScanner.fetch(url.href, {
                        method: "GET",
                        credentials: "same-origin",
                        redirect: "follow",
                        cache: "no-store"
                    });

                    const content = await response.text();

                    const sameOrigin =
                        new URL(response.url).origin === window.location.origin;
                    if (response.ok && content.trim() && sameOrigin) {
                        this.foundFiles.push({ path, url: response.url });
                    } else if (response.status === 200) {
                        console.warn("[CommonTestFiles_Scanner] HTTP 200 candidate rejected:", {
                            url: url.href,
                            reason: !content.trim() ? "Response body is empty." :
                                !sameOrigin ? "Final response origin differs from the requested site." :
                                "The wrapped response was not accepted as successful."
                        });
                    }

                } catch (error) {
                    // Unavailable paths are ignored.
                }
            }

            // Plesk default test pages are checked by a separate signature detector.
            // GET only: no form submission, mail delivery, or database connection attempt.
            try {
                this.pleskFindings = await this.runPleskTest();
                for (const finding of this.pleskFindings) {
                    this.foundFiles.push({
                        path: finding.path,
                        url: finding.url,
                        type: finding.type,
                        title: finding.title,
                        platform: finding.platform,
                        confidence: finding.confidence,
                        signals: finding.signals
                    });
                }
            } catch (error) {
                console.warn("[CommonTestFiles_Scanner] Plesk detector unavailable:", error?.message || error);
                this.pleskFindings = [];
            }
            this.available = this.foundFiles.length > 0;
        }

        constructor() {
            super();
            this.foundFiles = [];
            this.scannedAt = null;
            this.pleskTest = null;
            this.pleskFindings = [];
        }
async scan(context={}){await this.runScan(context);if(!this.available)return null;const result=await this.getResult();if(!result||typeof result!=="object")return null;const origin=new URL(context.url||context.currentUrl||location.href).origin;return {...result,directoryUrl:context.directoryUrl||context.scope||origin+"/"};}}
Framework.register(CommonTestFilesViewerScanner.id,CommonTestFilesViewerScanner);})(Framework);