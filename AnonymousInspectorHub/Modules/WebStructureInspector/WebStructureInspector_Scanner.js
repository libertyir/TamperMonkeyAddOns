(function (Framework) {
    "use strict";

    class WebStructureInspector_Scanner extends Framework.BaseModule {
        static id = "WebStructureInspector_Scanner";
        static title = "Web Structure Scanner";
        static description = "Executes explicit operations requested by the Web Structure form.";
        static icon = "🔎";
        static autoInitialize = true;
        static initializeOnStartup = true;
        static alwaysInitialize = true;
        static keepAliveAfterScan = true;
        static passiveOnly = true;
        static showInMenu = false;
        static scanPolicy = {
            scope: "origin-root",
            defaultTTL: "always"
        };

        constructor(...args) {
            super(...args);
            this.business = null;
        }

        async init() {
            const namespace = globalThis.AnonymousInspectorWebStructure;
            const business = namespace?.business;

            if (!business?.available) {
                throw new Error("Web Structure Business is unavailable.");
            }

            this.business = business;
            business.scanner = this;
            namespace.scanner = this;
            this.available = true;
            return true;
        }

        // The global Start lifecycle must never perform WebStructure scans.
        // Real work is exposed only through the explicit form commands below.
        async scan() {
            return {
                passive: true,
                skipped: true,
                reason: "Use the dedicated Web Structure form actions.",
                origin: location.origin
            };
        }

        async discoverDSStoreDirectories(rawDirectoryUrl) {
            const directory = new URL(
                rawDirectoryUrl || location.origin + "/",
                location.href
            );
            if (directory.origin !== location.origin) {
                throw new Error("DS_Store discovery is restricted to the current origin.");
            }
            directory.search = "";
            directory.hash = "";
            if (!directory.pathname.endsWith("/")) {
                directory.pathname += "/";
            }

            try {
                const result = await Framework.Scanners.start(
                    "DS_Store_Crawler",
                    {
                        force: true,
                        mode: "discover",
                        rootDirectoryUrl: directory.href,
                        directoryUrl: directory.href
                    },
                    "DS_StoreModule"
                );

                if (result) {
                    console.info(
                        "[WebStructureInspector] DS_Store folder analysis completed:",
                        {
                            rootDirectory: directory.href,
                            directoriesVisited: result.directoriesVisited,
                            directoriesWithStore: result.directoriesWithStore,
                            directoriesWithoutStore: result.directoriesWithoutStore,
                            entriesFound: result.entriesFound,
                            pathsAdded: result.pathsAdded,
                            cancelled: result.cancelled
                        }
                    );
                }
                return result;
            } catch (error) {
                // DS_Store is independently configurable. A disabled module
                // must not make normal WebStructure directory discovery fail.
                console.info(
                    "[WebStructureInspector] DS_Store discovery skipped:",
                    error?.message || String(error)
                );
                return null;
            }
        }

        async scanDirectory(rawUrl) {
            const business = this.business;
            return business.executeOperation(
                "directory",
                async () => {
                    await business.directoryScanner.scan(rawUrl);
                    await this.discoverDSStoreDirectories(rawUrl);
                }
            );
        }

        async scanAllDirectories() {
            const business = this.business;
            return business.executeOperation(
                "directory-all",
                async () => {
                    const directories = new Set([location.origin + "/"]);

                    // Scan every directory represented by the current tree.
                    // Parent paths are included because TreeBuilder may infer
                    // folders from discovered file and page paths.
                    for (const record of business.store.getAll()) {
                        if (!record || typeof record.path !== "string") continue;
                        if (!record.path.startsWith("/")) continue;

                        const segments = record.path.split("/").filter(Boolean);
                        if (!segments.length) continue;

                        const isDirectory = record.type === "directory";
                        const parentCount = isDirectory
                            ? segments.length
                            : segments.length - 1;

                        let path = "";
                        for (let i = 0; i < parentCount; i++) {
                            path += "/" + segments[i];
                            directories.add(
                                new URL(path + "/", location.origin).href
                            );
                        }

                        if (isDirectory) {
                            directories.add(
                                new URL("/" + segments.join("/") + "/", location.origin).href
                            );
                        }
                    }

                    const targets = [...directories].sort((a, b) =>
                        a.split("/").length - b.split("/").length ||
                        a.localeCompare(b)
                    );

                    let scanned = 0;
                    const failures = [];

                    for (const directory of targets) {
                        try {
                            await business.directoryScanner.scan(directory);
                            scanned++;
                        } catch (error) {
                            failures.push({
                                directory,
                                error: error?.message || String(error)
                            });
                            console.warn(
                                "[WebStructureInspector] Directory scan skipped:",
                                directory,
                                error
                            );
                        }
                    }

                    const dsStore = await this.discoverDSStoreDirectories(
                        location.origin + "/"
                    );

                    business.lastDirectoryScanSummary = {
                        total: targets.length,
                        scanned,
                        failed: failures.length,
                        failures,
                        dsStore: dsStore ? {
                            directoriesVisited: dsStore.directoriesVisited,
                            directoriesWithStore: dsStore.directoriesWithStore,
                            directoriesWithoutStore: dsStore.directoriesWithoutStore,
                            entriesFound: dsStore.entriesFound,
                            pathsAdded: dsStore.pathsAdded
                        } : null
                    };

                    if (!scanned && failures.length) {
                        throw new Error(
                            "Directory scan failed for all " +
                            failures.length + " discovered directories."
                        );
                    }
                }
            );
        }

        async scanSensitive(rawUrl) {
            const business = this.business;
            return business.executeOperation(
                "sensitive",
                async () => {
                    await business.sensitiveScanner.scan(rawUrl);
                }
            );
        }

        async runGrabber(startUrl = location.href) {
            const business = this.business;
            return business.executeOperation(
                "grabber",
                async () => {
                    await business.grabber.run(startUrl);
                }
            );
        }

        async destroy() {
            if (this.business?.scanner === this) {
                this.business.scanner = null;
            }

            const namespace = globalThis.AnonymousInspectorWebStructure;
            if (namespace?.scanner === this) namespace.scanner = null;

            this.business = null;
            this.available = false;
        }
    }

    Framework.register(
        WebStructureInspector_Scanner.id,
        WebStructureInspector_Scanner
    );
})(Framework);
