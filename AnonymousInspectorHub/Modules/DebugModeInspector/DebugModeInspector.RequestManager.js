(function () {
    "use strict";

    const namespace =
        globalThis.AnonymousInspectorDebugMode;

    if (!namespace) {
        throw new Error(
            "DebugModeInspector namespace is not initialized."
        );
    }

    class RequestManager {

        // ==================================================
        // CONSTRUCTOR
        // ==================================================

        constructor(options = {}) {
            this.Framework = options.Framework;

            this.origin =
                options.origin || location.origin;

            this.timeout =
                options.timeout || 7000;

            this.maxRequests =
                options.maxRequests || 20;

            this.maxResponseSize =
                options.maxResponseSize || 128 * 1024;

            this.allowedMethods = new Set(
                Array.isArray(options.allowedMethods)
                    ? options.allowedMethods.map(method => String(method).toUpperCase())
                    : ["GET", "HEAD", "OPTIONS"]
            );

            this.requestCount = 0;

            this.activeRequests = 0;

            this.completedRequests = 0;

            this.failedRequests = 0;

            this.blockedRequests = 0;

            this.cache = new Map();

            this.history = [];
            this.contentAnalyzer = namespace.ResponseContentAnalyzer ? new namespace.ResponseContentAnalyzer() : null;
            this.contentFindings = [];

            this.destroyed = false;
        }

        // ==================================================
        // URL VALIDATION
        // ==================================================

        normalizeUrl(rawUrl) {
            let url;

            try {
                url = new URL(rawUrl, this.origin);
            } catch {
                throw new Error("Invalid request URL.");
            }

            if (
                url.protocol !== "http:" &&
                url.protocol !== "https:"
            ) {
                throw new Error(
                    "Unsupported URL protocol."
                );
            }

            if (url.origin !== this.origin) {
                throw new Error(
                    "Cross-origin requests are not allowed."
                );
            }

            return url;
        }

        // ==================================================
        // REQUEST VALIDATION
        // ==================================================

        validateMethod(method) {
            const normalized =
                String(method || "GET").toUpperCase();

            if (!this.allowedMethods.has(normalized)) {
                throw new Error(
                    "HTTP method is not allowed: " + normalized
                );
            }

            return normalized;
        }

        validateRequest(url, method) {
            if (this.destroyed) {
                throw new Error(
                    "RequestManager has been destroyed."
                );
            }

            const normalizedUrl =
                this.normalizeUrl(url);

            const normalizedMethod =
                this.validateMethod(method);

            return {
                url: normalizedUrl,
                method: normalizedMethod
            };
        }

        // ==================================================
        // CACHE
        // ==================================================

        getCacheKey(url, method) {
            return method + ":" + url.href;
        }

        getCached(url, method) {
            const key =
                this.getCacheKey(url, method);

            if (!this.cache.has(key)) {
                return null;
            }

            return this.cache.get(key);
        }

        setCached(url, method, result) {
            const key =
                this.getCacheKey(url, method);

            this.cache.set(key, result);
        }

        // ==================================================
        // RESPONSE SIZE
        // ==================================================

        getResponseSize(text) {
            if (typeof text !== "string") {
                return 0;
            }

            return new TextEncoder().encode(text).byteLength;
        }

        validateResponseSize(text) {
            const size = this.getResponseSize(text);

            if (size > this.maxResponseSize) {
                throw new Error(
                    "Response exceeds maximum allowed size."
                );
            }

            return size;
        }

        // ==================================================
        // HISTORY
        // ==================================================

        record(entry) {
            this.history.push({
                timestamp: new Date().toISOString(),
                ...entry
            });

            if (this.history.length > this.maxRequests) {
                this.history.shift();
            }
        }

        // ==================================================
        // RESPONSE NORMALIZATION
        // ==================================================

        normalizeResponse(response, url, method) {
            const body =
                typeof response === "string"
                    ? response
                    : "";

            const size =
                this.validateResponseSize(body);

            return {
                url: url.href,
                method,
                status: 200,
                ok: true,
                body,
                size,
                headers: {},
                redirected: false,
                error: null
            };
        }

        // ==================================================
        // NETWORK REQUEST
        // ==================================================

        async request(rawUrl, options = {}) {
            const method =
                options.method || "GET";

            let request;

            try {
                request = this.validateRequest(
                    rawUrl,
                    method
                );
            } catch (error) {
                this.blockedRequests++;

                this.record({
                    url: String(rawUrl),
                    method,
                    status: "Blocked",
                    error: error.message
                });

                throw error;
            }

            const url = request.url;
            const normalizedMethod = request.method;

            // GET responses are shared across all platform detectors. "force"
            // means bypass the core scanner, not repeat the same HTTP request.
            // Use fresh:true only when an actual second GET is required.
            const cacheEnabled =
                normalizedMethod === "GET" &&
                options.fresh !== true;

            if (cacheEnabled) {
                const cached = this.getCached(
                    url,
                    normalizedMethod
                );

                if (cached) {
                    return {
                        ...cached,
                        cached: true
                    };
                }
            }

            if (this.requestCount >= this.maxRequests) {
                throw new Error(
                    "Maximum request limit reached."
                );
            }

            this.requestCount++;
            this.activeRequests++;

            const startedAt = Date.now();

            try {
                const response =
                    await this.performRequest(
                        url,
                        normalizedMethod,
                        options
                    );

                const duration =
                    Date.now() - startedAt;

                const result = {
                    ...response,
                    duration,
                    cached: false
                };

                this.completedRequests++;

                this.record({
                    url: url.href,
                    method: normalizedMethod,
                    status: result.status,
                    duration,
                    size: result.size,
                    error: null
                });

                // A completed HTTP response is cacheable even when its
                // semantic result is 403/404. Network failures are thrown
                // before reaching this point and are never cached.
                if (cacheEnabled) {
                    this.setCached(
                        url,
                        normalizedMethod,
                        result
                    );
                }

                return result;

            } catch (error) {
                this.failedRequests++;

                this.record({
                    url: url.href,
                    method: normalizedMethod,
                    status: "Failed",
                    duration: Date.now() - startedAt,
                    error: error.message
                });

                throw error;

            } finally {
                this.activeRequests--;
            }
        }

        // ==================================================
        // PERFORM REQUEST
        // ==================================================

        async performRequest(url, method, options = {}) {
            const timeout =
                Number.isFinite(options.timeout)
                    ? Math.min(
                        Math.max(options.timeout, 1000),
                        this.timeout
                    )
                    : this.timeout;

            const headers = {
                "Accept": "text/html,application/json,text/plain,*/*",
                "Cache-Control": "no-cache",
                ...(options.headers || {})
            };

            // Use one transport for every HTTP method. The former GET path
            // invoked SiteIntelligence.scan(), which could run HEAD+GET,
            // hide non-2xx bodies and make each module repeat the origin scan.
            return this.performRawRequest(url, method, timeout, headers, options);
        }

        // ==================================================
        // GET REQUEST
        // ==================================================

        async performRawRequest(url, method, timeout, headers, options = {}) {
            const service = this.Framework?.SiteIntelligence;
            if (!service || typeof service.requestRaw !== "function") {
                throw new Error("Core raw-request transport is unavailable.");
            }
            const response = await service.requestRaw(url.href, {
                source: "DebugModeInspector.RequestManager",
                method, headers, body: options.body, timeout,
                maxResponseSize: this.maxResponseSize
            });
            const body = typeof response.body === "string" ? response.body : "";
            const status = Number(response.status) || 0;
            const result = {
                url: response.url || url.href, finalUrl: response.finalUrl || response.url || url.href,
                method, status, httpStatus: status, ok: status >= 200 && status < 300,
                body, size: this.getResponseSize(body), truncated: response.truncated === true,
                headers: response.headers || {}, contentType: response.headers?.["content-type"] || null,
                redirected: response.redirected === true, responseType: response.responseType || null,
                semanticStatus: status >= 200 && status < 300 ? "accessible" :
                    status === 401 || status === 403 ? "forbidden" : status === 404 ? "not-found" :
                    status >= 400 ? "http-error" : "network-error",
                error: status >= 400 ? "HTTP " + status : null
            };
            // Analyze every captured 403/404 response body across all modules; never retain bodies.
            if ((status === 403 || status === 404) && this.contentAnalyzer) {
                const findings = this.contentAnalyzer.analyze(result, { url: result.url, source: "RequestManager HTTP " + status });
                for (const finding of findings) {
                    const signature = (finding.candidates || [])
                        .map(candidate => String(candidate.path || "").toLowerCase())
                        .sort()
                        .join("|");
                    const duplicate = this.contentFindings.find(item =>
                        item.httpStatus === finding.httpStatus &&
                        (item.candidates || []).map(candidate => String(candidate.path || "").toLowerCase()).sort().join("|") === signature
                    );
                    if (duplicate) {
                        duplicate.occurrences = (Number(duplicate.occurrences) || 1) + 1;
                        duplicate.observedUrls = Array.isArray(duplicate.observedUrls) ? duplicate.observedUrls : [duplicate.url].filter(Boolean);
                        if (finding.url && !duplicate.observedUrls.includes(finding.url) && duplicate.observedUrls.length < 5) {
                            duplicate.observedUrls.push(finding.url);
                        }
                    } else {
                        finding.occurrences = 1;
                        finding.observedUrls = finding.url ? [finding.url] : [];
                        this.contentFindings.push(finding);
                        if (this.contentFindings.length > 100) this.contentFindings.shift();
                    }
                }
            }
            return result;
        }

        async performGetRequest(url, timeout, headers, options = {}) {
            if (!this.Framework?.SiteIntelligence ||
                typeof this.Framework.SiteIntelligence.scan !== "function") {
                throw new Error("Core SiteIntelligence scanner is unavailable.");
            }

            let timer;
            let scanResult;
            try {
                const scanPromise = this.Framework.SiteIntelligence.scan(url.href, {
                    source: "DebugModeInspector",
                    force: true,
                    needContent: true,
                    validateContent: false,
                    allowErrorContent: options.allowErrorContent === true,
                    maxContentSize: this.maxResponseSize
                });
                scanResult = await Promise.race([
                    scanPromise,
                    new Promise((_, reject) => {
                        timer = setTimeout(
                            () => reject(new Error("Request timed out.")),
                            timeout
                        );
                    })
                ]);
            } finally {
                if (timer) clearTimeout(timer);
            }

            if (!scanResult || typeof scanResult !== "object") {
                throw new Error("Core scanner returned no response record.");
            }

            const record = scanResult.record || {};
            const httpStatus = record.httpStatus ?? scanResult.httpStatus ??
                (typeof scanResult.status === "number" ? scanResult.status : null);
            const semanticStatus = record.semanticStatus ?? scanResult.semanticStatus ?? null;
            const normalizedStatus = String(scanResult.status || "").toLowerCase();
            const denied = httpStatus === 403 || semanticStatus === "forbidden" ||
                ["forbidden", "access-denied"].includes(normalizedStatus);
            const missing = httpStatus === 404 || semanticStatus === "not-found" ||
                normalizedStatus === "not-found";

            if (denied || missing) {
                const errorBody = options.allowErrorContent === true &&
                    scanResult.contentAvailable && typeof scanResult.content === "string"
                    ? scanResult.content
                    : "";
                return {
                    url: url.href,
                    method: "GET",
                    status: httpStatus || (denied ? 403 : 404),
                    ok: false,
                    body: errorBody,
                    size: this.validateResponseSize(errorBody),
                    headers: record.headers || scanResult.headers || {},
                    redirected: false,
                    semanticStatus: denied ? "forbidden" : "not-found",
                    error: denied ? "Access denied by the target." : "Resource not found."
                };
            }

            if (!scanResult.contentAvailable || typeof scanResult.content !== "string") {
                throw new Error("Response content is unavailable; HTTP status was not assumed.");
            }

            const body = scanResult.content;
            const size = this.validateResponseSize(body);
            return {
                url: url.href,
                method: "GET",
                status: httpStatus ?? "accessible",
                httpStatus,
                semanticStatus,
                ok: httpStatus === null || httpStatus === undefined ||
                    (httpStatus >= 200 && httpStatus < 300),
                body,
                size,
                headers: record.headers || {},
                redirected: false,
                error: httpStatus >= 400 ? "HTTP " + httpStatus : null
            };
        }

        // ==================================================
        // CONVENIENCE METHODS
        // ==================================================

        async get(url, options = {}) {
            return this.request(url, {
                ...options,
                method: "GET"
            });
        }

        async head(url, options = {}) {
            return this.request(url, { ...options, method: "HEAD", raw: true, cache: false });
        }

        async options(url, options = {}) {
            return this.request(url, { ...options, method: "OPTIONS", raw: true, cache: false });
        }

        async send(url, method, options = {}) {
            return this.request(url, { ...options, method, raw: true, cache: false });
        }

        // ==================================================
        // TEXT RESPONSE
        // ==================================================

        async getText(url, options = {}) {
            const result = await this.get(url, options);

            return result.body;
        }

        // ==================================================
        // JSON RESPONSE
        // ==================================================

        async getJSON(url, options = {}) {
            const result = await this.get(url, options);

            try {
                return JSON.parse(result.body);
            } catch {
                throw new Error(
                    "Response is not valid JSON."
                );
            }
        }

        // ==================================================
        // STATISTICS
        // ==================================================

        getStatistics() {
            return {
                requestCount: this.requestCount,
                activeRequests: this.activeRequests,
                completedRequests: this.completedRequests,
                failedRequests: this.failedRequests,
                blockedRequests: this.blockedRequests,
                remainingRequests: Math.max(
                    0,
                    this.maxRequests - this.requestCount
                ),
                maxRequests: this.maxRequests
            };
        }

        // ==================================================
        // REQUEST HISTORY
        // ==================================================

        getHistory() {
            return this.history.map(item => ({
                ...item
            }));
        }

        getContentFindings() {
            return this.contentFindings.map(item => ({
                ...item,
                candidates: Array.isArray(item.candidates) ? item.candidates.map(candidate => ({ ...candidate })) : []
            }));
        }

        // ==================================================
        // CACHE MANAGEMENT
        // ==================================================

        clearCache() {
            this.cache.clear();
        }

        // ==================================================
        // DESTROY
        // ==================================================

        destroy() {
            this.destroyed = true;

            this.clearCache();

            this.history = [];
            this.contentFindings = [];
        }
    }

    // ==================================================
    // REGISTER SERVICE
    // ==================================================

    namespace.RequestManager = RequestManager;

})();