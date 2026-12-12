(function (Framework) {
    "use strict";

    class DebugModeInspector_Watcher extends Framework.BaseModule {
        static id = "DebugModeInspector_Watcher";
        static title = "Debug Mode Watcher";
        static description = "Always-on observer for current-page DOM and ResourceScanner responses.";
        static icon = "👁️";

        static autoInitialize = true;
        static initializeOnStartup = true;
        static alwaysInitialize = true;
        static showInMenu = false;
        static keepAliveAfterScan = true;

        constructor(...args) {
            super(...args);

            this.running = false;
            this.pageObserver = null;
            this.routeCheckTimer = null;
            this.pageInspectTimer = null;
            this.resourceUnsubscribe = null;
            this.lastObservedUrl = location.href;

            this.onPageNavigation = () => this.scheduleCurrentPageInspection();
        }

        async init() {
            if (this.running) {
                return true;
            }

            this.running = true;

            const namespace = globalThis.AnonymousInspectorDebugMode =
                globalThis.AnonymousInspectorDebugMode || {};

            namespace.watcher = this;

            if (typeof MutationObserver !== "undefined" && document.documentElement) {
                this.pageObserver = new MutationObserver(() => {
                    this.scheduleCurrentPageInspection();
                });

                this.pageObserver.observe(document.documentElement, {
                    subtree: true,
                    childList: true,
                    characterData: true,
                    attributes: true,
                    attributeFilter: [
                        "class",
                        "style",
                        "hidden",
                        "aria-hidden",
                        "data-state"
                    ]
                });
            }

            window.addEventListener("popstate", this.onPageNavigation);
            window.addEventListener("hashchange", this.onPageNavigation);
            window.addEventListener("pageshow", this.onPageNavigation);

            this.routeCheckTimer = setInterval(() => {
                if (location.href !== this.lastObservedUrl) {
                    this.lastObservedUrl = location.href;
                    this.scheduleCurrentPageInspection();
                }
            }, 750);

            try {
                const unsubscribe = await Framework.ResourceScanner.on(
                    "resource:content",
                    event => {
                        const data = event?.data || {};

                        this.publish(
                            {
                                body: typeof data.content === "string"
                                    ? data.content
                                    : typeof data.body === "string"
                                        ? data.body
                                        : "",
                                url: data.url || location.href,
                                status: data.status
                                    ?? data.httpStatus
                                    ?? data.record?.httpStatus
                                    ?? 0,
                                method: data.method || "GET",
                                headers: data.headers || {},
                                contentType: data.contentType || null,
                                truncated: data.truncated === true
                            },
                            data.source || "ResourceScanner"
                        );
                    }
                );

                if (typeof unsubscribe === "function") {
                    this.resourceUnsubscribe = unsubscribe;
                }
            } catch (error) {
                Framework.Diagnostics?.log(
                    "error",
                    "DebugModeInspector_Watcher",
                    "resource-subscription-failed",
                    { message: error?.message || String(error) }
                );
            }

            await this.inspectCurrentPageNow();

            Framework.Diagnostics?.log(
                "info",
                "DebugModeInspector_Watcher",
                "watcher-started",
                {
                    url: location.href,
                    resourceChannel: Boolean(this.resourceUnsubscribe),
                    domObserver: Boolean(this.pageObserver)
                }
            );

            return true;
        }

        publish(response, source) {
            window.dispatchEvent(
                new CustomEvent("aih:debugmode:observed-response", {
                    detail: {
                        response,
                        source,
                        observedAt: new Date().toISOString()
                    }
                })
            );
        }

        collectCurrentPageContent() {
            const chunks = [];
            const seen = new Set();

            const add = value => {
                if (typeof value === "string" && value.trim()) {
                    chunks.push(value);
                }
            };

            const walk = root => {
                if (!root || seen.has(root)) {
                    return;
                }

                seen.add(root);

                try {
                    if (root.documentElement) {
                        add(root.documentElement.outerHTML);
                        add(root.body?.innerText || root.body?.textContent || "");
                    } else if (root.nodeType === 11) {
                        add(root.textContent || "");
                    }

                    for (const element of root.querySelectorAll?.("*") || []) {
                        if (element.shadowRoot) {
                            walk(element.shadowRoot);
                        }

                        if (element.tagName === "IFRAME") {
                            try {
                                if (element.contentDocument?.documentElement) {
                                    walk(element.contentDocument);
                                }
                            } catch {
                                // Cross-origin iframe content is not accessible.
                            }
                        }
                    }
                } catch {
                    // Ignore inaccessible or detached DOM subtrees.
                }
            };

            walk(document);

            return chunks.join("\n").slice(0, 1024 * 1024);
        }

        async inspectCurrentPageNow() {
            if (!this.running) {
                return 0;
            }

            const body = this.collectCurrentPageContent();

            if (!body) {
                return 0;
            }

            let status = 0;

            try {
                status = Number(
                    performance.getEntriesByType?.("navigation")?.[0]?.responseStatus
                ) || 0;
            } catch {
                // Navigation timing may be unavailable.
            }

            this.publish(
                {
                    body,
                    url: location.href,
                    status,
                    method: "GET",
                    headers: {},
                    contentType: document.contentType || "text/html"
                },
                "CurrentPage"
            );

            return body.length;
        }

        scheduleCurrentPageInspection() {
            if (!this.running) {
                return;
            }

            if (this.pageInspectTimer) {
                clearTimeout(this.pageInspectTimer);
            }

            this.pageInspectTimer = setTimeout(() => {
                this.pageInspectTimer = null;

                this.inspectCurrentPageNow().catch(error => {
                    Framework.Diagnostics?.log(
                        "error",
                        "DebugModeInspector_Watcher",
                        "dom-observation-failed",
                        { message: error?.message || String(error) }
                    );
                });
            }, 250);
        }

        getMetadata() {
            return {
                id: DebugModeInspector_Watcher.id,
                title: DebugModeInspector_Watcher.title,
                description: DebugModeInspector_Watcher.description,
                icon: DebugModeInspector_Watcher.icon
            };
        }

        render() {
            return null;
        }

        destroy() {
            this.running = false;

            if (this.pageObserver) {
                this.pageObserver.disconnect();
            }
            this.pageObserver = null;

            window.removeEventListener("popstate", this.onPageNavigation);
            window.removeEventListener("hashchange", this.onPageNavigation);
            window.removeEventListener("pageshow", this.onPageNavigation);

            if (this.routeCheckTimer) {
                clearInterval(this.routeCheckTimer);
            }
            this.routeCheckTimer = null;

            if (this.pageInspectTimer) {
                clearTimeout(this.pageInspectTimer);
            }
            this.pageInspectTimer = null;

            if (typeof this.resourceUnsubscribe === "function") {
                this.resourceUnsubscribe();
            }
            this.resourceUnsubscribe = null;

            const namespace = globalThis.AnonymousInspectorDebugMode;

            if (namespace?.watcher === this) {
                delete namespace.watcher;
            }
        }
    }

    Framework.register(
        DebugModeInspector_Watcher.id,
        DebugModeInspector_Watcher
    );
})(Framework);
