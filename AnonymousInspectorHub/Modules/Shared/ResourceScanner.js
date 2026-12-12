
(function (root) {
    "use strict";

    const diagnosticLog = (level, event, details = {}) => root.AnonymousInspectorDiagnostics?.log(level, "ResourceScanner", event, details);

    class ModuleResourceScanner {
        constructor(options = {}) {
            if (!options.repository) {
                throw new Error(
                    "ResourceScanner requires ResourceRepository."
                );
            }

            this.repository = options.repository;
            this.gm = options.gm || {};
            this.temporaryPrefix = "aih_temp_";
            this.temporaryTTL = 15 * 60 * 1000;
            this.temporaryCleanupTimer = null;

            this.concurrency = Number.isInteger(options.concurrency)
                ? Math.max(1, options.concurrency)
                : 4;

            this.timeout = Number.isInteger(options.timeout)
                ? Math.max(1000, options.timeout)
                : 15000;

            this.maxContentSize =
                Number.isInteger(options.maxContentSize)
                    ? Math.max(1024, options.maxContentSize)
                    : 1024 * 1024;

            this.queue = [];
            this.activeCount = 0;
            this.inFlight = new Map();
            this.requestControllers = new Set();
            this.paused = false;
            this.activeOperationLeases = 0;
            this.restorePauseAfterOperations = false;

            // Read-only processing state for independent UI consumers.
            this.activeTasks = new Map();
            this.taskHistory = [];
            this.taskSequence = 0;
            this.maxTaskHistory = 100;
            this.responseBaselines = new Map();
            this.responseBaselineTTL = 30 * 60 * 1000;
            this.requestLogKey = "aih_resource_scanner_http_logs_v1";
            this.requestLogLimit = 1000;
            this.requestLogWrite = Promise.resolve();
            this.requestLogPending = [];
            this.requestLogTimer = null;
            this.requestLogSequence = 0;

            this.listeners = new Map();
            // Bounded replay buffer lets late-starting observers consume recent
            // response bodies without depending on event timing or re-fetching.
            this.contentHistory = [];
            this.contentHistoryBytes = 0;
            this.maxContentHistoryItems = 32;
            this.maxContentHistoryBytes = 4 * 1024 * 1024;
            this.maxContentHistoryItemBytes = 512 * 1024;

            this.onStateChange =
                typeof options.onStateChange === "function"
                    ? options.onStateChange
                    : null;

            this.initialized = false;
            this.destroyed = false;
        }

        on(eventName, callback) {
            if (typeof eventName !== "string" || !eventName.trim() || typeof callback !== "function") {
                throw new Error("Invalid resource scanner event subscription.");
            }
            if (!this.listeners.has(eventName)) this.listeners.set(eventName, new Set());
            this.listeners.get(eventName).add(callback);
            if (eventName === "resource:content" && this.contentHistory.length) {
                for (const previous of this.contentHistory) {
                    try {
                        callback({
                            ...previous,
                            replayed: true,
                            data: { ...previous.data, replayed: true }
                        });
                    } catch (error) {
                        console.error("[ResourceScanner] Replay listener failed:", eventName, error);
                    }
                }
            }
            return () => this.off(eventName, callback);
        }

        off(eventName, callback) {
            const callbacks = this.listeners.get(eventName);
            if (!callbacks) return false;
            const removed = callbacks.delete(callback);
            if (!callbacks.size) this.listeners.delete(eventName);
            return removed;
        }

        emit(eventName, data = {}) {
            const event = { type: eventName, timestamp: new Date().toISOString(), data };
            if (eventName === "resource:content" && typeof data.content === "string" && data.content.length) {
                const content = data.content.slice(0, this.maxContentHistoryItemBytes);
                const stored = {
                    type: event.type,
                    timestamp: event.timestamp,
                    data: {
                        ...data,
                        content,
                        truncated: data.truncated === true || content.length < data.content.length
                    }
                };
                this.contentHistory.push(stored);
                this.contentHistoryBytes += content.length;
                while (
                    this.contentHistory.length > this.maxContentHistoryItems ||
                    this.contentHistoryBytes > this.maxContentHistoryBytes
                ) {
                    const removed = this.contentHistory.shift();
                    this.contentHistoryBytes -= String(removed?.data?.content || "").length;
                }
            }
            for (const callback of [
                ...(this.listeners.get(eventName) || []),
                ...(this.listeners.get("*") || [])
            ]) {
                try { callback(event); }
                catch (error) { console.error("[ResourceScanner] Listener failed:", eventName, error); }
            }
        }

        hasContentObservers() {
            return (this.listeners.get("resource:content")?.size || 0) > 0;
        }

        publishContent(url, content, metadata = {}) {
            if (typeof url !== "string" || typeof content !== "string") return false;
            let normalizedUrl;
            try {
                const parsed = new URL(url);
                if (!["http:", "https:"].includes(parsed.protocol)) return false;
                parsed.hash = "";
                normalizedUrl = parsed.href;
            } catch { return false; }
            this.emit("resource:content", {
                url: normalizedUrl,
                content,
                contentType: metadata.contentType || null,
                status: Number(metadata.status ?? metadata.httpStatus) || 0,
                statusText: metadata.statusText || null,
                method: String(metadata.method || "GET").toUpperCase(),
                headers: metadata.headers && typeof metadata.headers === "object" ? { ...metadata.headers } : {},
                contentLength: Number(metadata.contentLength) || content.length,
                source: metadata.source || "ModuleResourceManager",
                truncated: metadata.truncated === true
            });
            return true;
        }

        publishScanResult(result, source) {
            // A size-limited response still contains useful leading content.
            // Publish that partial text and mark it, rather than dropping the
            // entire response merely because the body exceeded the read limit.
            const responseStatus = result?.httpStatus ?? result?.record?.httpStatus ??
                (typeof result?.status === "number" ? result.status : 0);
            if (typeof result?.content === "string" &&
                (result.content.length > 0 || responseStatus >= 400)) {
                this.publishContent(result.url, result.content, {
                    contentType: result.contentType || result.record?.contentType || null,
                    status: result.httpStatus ?? result.record?.httpStatus ?? (typeof result.status === "number" ? result.status : 0),
                    method: result.method || "GET",
                    headers: result.headers || result.record?.headers || {},
                    contentLength: result.record?.contentLength || result.content.length,
                    source: source || "ResourceScanner",
                    truncated: result.contentAvailable !== true
                });
            }
        }

        // --------------------------------------------------
        // INITIALIZATION
        // --------------------------------------------------

        initialize() {
            if (this.destroyed) {
                throw new Error(
                    "ResourceScanner has been destroyed."
                );
            }

            this.initialized = true;
            this.cleanupExpiredTemporaryEntries().catch(() => {});
            if (!this.temporaryCleanupTimer) {
                this.temporaryCleanupTimer = setInterval(() => {
                    this.cleanupExpiredTemporaryEntries().catch(() => {});
                }, 60 * 1000);
            }

            return this;
        }

        ensureInitialized() {
            if (!this.initialized || this.destroyed) {
                throw new Error(
                    "ResourceScanner is not initialized."
                );
            }
        }

        // --------------------------------------------------
        // URL VALIDATION
        // --------------------------------------------------

        normalizeUrl(value) {
            const url = this.repository.normalizeUrl(value);

            this.repository.validateOrigin(url);

            const parsed = new URL(url);

            if (parsed.username || parsed.password) {
                throw new Error(
                    "URLs containing credentials are not allowed."
                );
            }

            return url;
        }

        validateOptions(options = {}) {
            if (
                !options ||
                typeof options !== "object" ||
                Array.isArray(options)
            ) {
                throw new Error("Invalid scan options.");
            }

            const ttl = options.ttl || "7d";
            const source = options.source || null;

            this.repository.parseTTL(ttl);

            // Grabber is the shared GET producer for passive content observers.
            // Its legacy 64 KB request hint was too small for minified bundles,
            // so honor a 2 MB inspection window without changing Grabber itself.
            const grabberSource = source === "WebStructureInspector.Grabber";
            const requestedSize = Number.isInteger(options.maxContentSize)
                ? Math.max(1024, options.maxContentSize)
                : this.maxContentSize;
            const maxContentSize = grabberSource
                ? Math.min(Math.max(requestedSize, 2 * 1024 * 1024), 2 * 1024 * 1024)
                : Math.min(requestedSize, this.maxContentSize);

            return {
                force: options.force === true,
                needContent: options.needContent === true,
                validateContent: options.validateContent === true,
                allowErrorContent: options.allowErrorContent === true,
                ttl,
                source,
                expectedFormat: ["ds-store", "git-config"].includes(options.expectedFormat) ? options.expectedFormat : null,
                maxContentSize
            };
        }

        // --------------------------------------------------
        // PROCESSING OBSERVABILITY
        // --------------------------------------------------

        getTaskSnapshot(task) {
            return {
                id: task.id,
                url: task.url,
                source: task.source,
                status: task.status,
                method: task.method,
                phase: task.phase,
                httpStatus: task.httpStatus,
                error: task.error,
                createdAt: task.createdAt,
                startedAt: task.startedAt,
                completedAt: task.completedAt
            };
        }

        getStatus() {
            return {
                initialized: this.initialized,
                destroyed: this.destroyed,
                paused: this.paused,
                concurrency: this.concurrency,
                active: this.activeCount,
                queued: this.queue.length,
                inFlight: this.inFlight.size,

                processing:
                    this.activeCount > 0 ||
                    this.queue.length > 0,

                activeTasks: [...this.activeTasks.values()]
                    .map(task => this.getTaskSnapshot(task)),

                queuedTasks: this.queue
                    .map(task => this.getTaskSnapshot(task)),

                recentTasks: this.taskHistory
                    .map(task => this.getTaskSnapshot(task))
            };
        }

        notifyStateChange(reason, task = null) {
            const event = {
                reason,
                task: task ? this.getTaskSnapshot(task) : null,
                snapshot: this.getStatus()
            };
            this.emit("scanner:updated", event);
            if (typeof this.onStateChange !== "function") return;
            try { this.onStateChange(event); }
            catch (error) {
                console.error("[ResourceScanner] State listener failed:", error);
            }
        }

        sanitizeLogHeaders(headers = {}) {
            const result = {};
            const sensitive = /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token)$/i;
            for (const [name, rawValue] of Object.entries(headers || {}).slice(0, 40)) {
                const key = String(name).toLowerCase();
                result[key] = sensitive.test(key)
                    ? "[REDACTED]"
                    : String(rawValue).slice(0, 500);
            }
            return result;
        }

        getRequestLogLocation(value) {
            try {
                const parsed = new URL(value);
                for (const key of [...parsed.searchParams.keys()]) {
                    if (/(token|key|secret|password|passwd|auth|session|signature)/i.test(key)) {
                        parsed.searchParams.set(key, "[REDACTED]");
                    }
                }
                return {
                    origin: parsed.origin,
                    path: parsed.pathname + parsed.search
                };
            } catch {
                return { origin: "", path: String(value || "") };
            }
        }

        persistRequestLog(record) {
            const gm = this.gm;
            if (typeof gm.getValue !== "function" || typeof gm.setValue !== "function") {
                return Promise.resolve(false);
            }

            this.requestLogPending.push(record);
            if (this.requestLogPending.length > this.requestLogLimit) {
                this.requestLogPending.splice(0, this.requestLogPending.length - this.requestLogLimit);
            }
            if (!this.requestLogTimer) {
                this.requestLogTimer = setTimeout(() => {
                    this.requestLogTimer = null;
                    this.flushRequestLog();
                }, 200);
            }
            return this.requestLogWrite;
        }

        flushRequestLog() {
            const gm = this.gm;
            if (!this.requestLogPending.length ||
                typeof gm.getValue !== "function" ||
                typeof gm.setValue !== "function") {
                return this.requestLogWrite;
            }

            const batch = this.requestLogPending.splice(0, this.requestLogPending.length);
            this.requestLogWrite = this.requestLogWrite.then(async () => {
                try {
                    const stored = await gm.getValue(this.requestLogKey, []);
                    const logs = Array.isArray(stored) ? stored : [];
                    logs.push(...batch);
                    if (logs.length > this.requestLogLimit) {
                        logs.splice(0, logs.length - this.requestLogLimit);
                    }
                    await gm.setValue(this.requestLogKey, logs);
                    return true;
                } catch (error) {
                    this.requestLogPending = batch.concat(this.requestLogPending).slice(-this.requestLogLimit);
                    console.warn("[ResourceScanner] HTTP log persistence failed:", error);
                    return false;
                }
            }).catch(() => false);
            return this.requestLogWrite;
        }

        setTaskPhase(url, method, phase, httpStatus = null) {
            const task = [...this.activeTasks.values()].find(
                item => item.url === url &&
                    (item.method === null || item.method === method)
            );

            if (!task) {
                return;
            }

            task.method = method;
            task.phase = phase;

            if (httpStatus !== null) {
                task.httpStatus = httpStatus;
            }

            this.notifyStateChange("request", task);
        }

        // --------------------------------------------------
        // PUBLIC SCAN API
        // --------------------------------------------------

        async scan(url, options = {}) {
            const scanStartedAt = Date.now();
            diagnosticLog("debug", "resource-scan-requested", { url: String(url || "").slice(0, 500), source: options.source || null, force: options.force === true, needContent: options.needContent === true, validateContent: options.validateContent === true });
            this.ensureInitialized();

            if (this.paused) {
                throw new Error("ResourceScanner is paused.");
            }

            const normalizedUrl = this.normalizeUrl(url);
            const settings = this.validateOptions(options);

            const existing = this.inFlight.get(normalizedUrl);

            if (existing) {
                diagnosticLog("debug", "resource-scan-joined-inflight", { url: normalizedUrl });
                const result = await existing.promise;

                if (
                    (
                        settings.needContent &&
                        !result.contentAvailable &&
                        result.status >= 200 &&
                        result.status < 300
                    ) ||
                    (
                        settings.validateContent &&
                        result.semanticStatus === "unverified" &&
                        result.status >= 200 &&
                        result.status < 300
                    )
                ) {
                    this.ensureInitialized();

                    return this.scan(normalizedUrl, {
                        ...options,
                        force: true
                    });
                }

                // A concurrent request may have been started by another
                // module before Grabber joined it. The original request publishes
                // only under its own source; publish again for this observer so
                // passive consumers never miss joined response content.
                if (settings.needContent) {
                    this.publishScanResult(result, options.source);
                }

                return result;
            }

            const promise = this.enqueue(
                () => this.processResource(
                    normalizedUrl,
                    settings
                ),
                {
                    url: normalizedUrl,
                    source: settings.source
                }
            );

            this.inFlight.set(normalizedUrl, {
                promise,
                needContent: settings.needContent
            });

            try {
                const result = await promise;
                this.publishScanResult(result, options.source);
                diagnosticLog("debug", "resource-scan-completed", { url: normalizedUrl, source: settings.source, durationMs: Date.now() - scanStartedAt, status: result?.status, semanticStatus: result?.semanticStatus, contentAvailable: result?.contentAvailable === true, contentLength: result?.content?.length || 0 });
                return result;
            } catch (error) {
                diagnosticLog("error", "resource-scan-failed", { url: normalizedUrl, source: settings.source, durationMs: Date.now() - scanStartedAt, message: error?.message || String(error) });
                throw error;
            } finally {
                const current = this.inFlight.get(normalizedUrl);

                if (current?.promise === promise) {
                    this.inFlight.delete(normalizedUrl);
                }
            }
        }

        async fetch(url, requestOptions = {}) {
            const method = String(requestOptions.method || "GET").toUpperCase();
            if (method !== "GET") throw new Error("Module resource requests must use GET.");
            const scanOptions = {
                needContent: true,
                validateContent: true,
                source: requestOptions.source || "Module",
                force: requestOptions.force !== false
            };
            if (Number.isFinite(requestOptions.maxContentSize)) {
                scanOptions.maxContentSize = Math.min(2 * 1024 * 1024, Math.max(1024, Math.floor(requestOptions.maxContentSize)));
            }
            const result = await this.scan(url, scanOptions);
            const semanticStatus = result.semanticStatus || result.record?.semanticStatus || "unknown";
            let moduleValidationFailed = false;
            if (semanticStatus === "normal" && typeof requestOptions.moduleValidator === "function") {
                try {
                    moduleValidationFailed = await requestOptions.moduleValidator({
                        url: result.url || String(url),
                        finalUrl: result.responseClassification?.finalUrl || result.url || String(url),
                        status: result.status,
                        contentType: result.contentType || result.record?.contentType || "",
                        content: result.content || ""
                    }) === false;
                } catch {
                    moduleValidationFailed = true;
                }
            }
            let responseStatus = result.status || 0;
            if (["not-found", "soft-404"].includes(semanticStatus)) responseStatus = 404;
            else if (["forbidden", "soft-403", "authentication-required"].includes(semanticStatus)) responseStatus = 403;
            else if (semanticStatus === "soft-redirect" || semanticStatus === "redirect") responseStatus = 302;
            else if (semanticStatus === "invalid-content" || moduleValidationFailed) responseStatus = 422;
            const headers = { ...(result.record?.headers || {}) };
            if (result.contentType && !headers["content-type"]) headers["content-type"] = result.contentType;
            if (result.record?.contentLength != null && !headers["content-length"]) headers["content-length"] = String(result.record.contentLength);
            const body = result.content || "";
            const headerBag = {
                get(name) { return headers[String(name).toLowerCase()] ?? null; },
                entries() { return Object.entries(headers)[Symbol.iterator](); },
                forEach(callback) { Object.entries(headers).forEach(([key, value]) => callback(value, key)); }
            };
            return {
                ok: responseStatus >= 200 && responseStatus < 300,
                status: responseStatus,
                statusText: ({403:"Forbidden",404:"Not Found",302:"Found",422:"Unprocessable Content"})[responseStatus] || "",
                url: result.responseClassification?.finalUrl || result.url || String(url),
                redirected: Boolean(result.responseClassification?.redirected),
                type: "basic",
                headers: headerBag,
                async text() { return body; },
                async json() { return JSON.parse(body); },
                async arrayBuffer() { return new TextEncoder().encode(body).buffer; },
                async blob() { return new Blob([body], { type: headers["content-type"] || "" }); },
                clone() { return this; }
            };
        }

        // --------------------------------------------------
        // QUEUE MANAGEMENT
        // --------------------------------------------------

        enqueue(operation, metadata = {}) {
            return new Promise((resolve, reject) => {
                if (this.paused) {
                    reject(new Error("ResourceScanner is paused."));
                    return;
                }

                const task = {
                    id: ++this.taskSequence,
                    operation,
                    resolve,
                    reject,

                    url: metadata.url || null,
                    source: metadata.source || null,

                    status: "queued",
                    method: metadata.method || null,
                    phase: metadata.method
                        ? "Queued " + metadata.method
                        : "Waiting in queue",

                    httpStatus: null,
                    error: null,

                    createdAt: new Date().toISOString(),
                    startedAt: null,
                    completedAt: null
                };

                this.queue.push(task);
                this.taskHistory.push(task);

                if (this.taskHistory.length > this.maxTaskHistory) {
                    this.taskHistory.shift();
                }

                this.notifyStateChange("queued", task);

                this.processQueue();
            });
        }

        processQueue() {
            while (
                !this.destroyed &&
                !this.paused &&
                this.activeCount < this.concurrency &&
                this.queue.length
            ) {
                const task = this.queue.shift();

                this.activeCount++;

                task.status = "processing";
                task.phase = "Preparing request";
                task.startedAt = new Date().toISOString();

                this.activeTasks.set(task.id, task);

                this.notifyStateChange("started", task);

                Promise.resolve()
                    .then(() => {
                        if (this.destroyed) {
                            throw new Error(
                                "ResourceScanner has been destroyed."
                            );
                        }

                        return task.operation();
                    })
                    .then(
                        result => {
                            task.status = "completed";
                            task.phase = "Completed";

                            task.httpStatus =
                                result?.status ?? task.httpStatus;

                            task.completedAt =
                                new Date().toISOString();

                            this.notifyStateChange(
                                "completed",
                                task
                            );

                            task.resolve(result);
                        },
                        error => {
                            task.status = "failed";
                            task.phase = "Failed";

                            task.error =
                                error?.message || String(error);

                            task.completedAt =
                                new Date().toISOString();

                            this.notifyStateChange(
                                "failed",
                                task
                            );

                            task.reject(error);
                        }
                    )
                    .finally(() => {
                        this.activeTasks.delete(task.id);

                        this.activeCount--;

                        this.notifyStateChange("queue:updated");

                        this.processQueue();

                        if (
                            this.activeCount === 0 &&
                            this.queue.length === 0
                        ) {
                            this.notifyStateChange("idle");
                        }
                    });
            }
        }

        async withActive(callback) {
            if (typeof callback !== "function") {
                throw new Error("ResourceScanner.withActive requires a callback.");
            }

            // Explicit user operations may run after the automatic module
            // queue has paused the shared request engine. Temporarily resume
            // it and restore the prior state after the last overlapping
            // operation completes.
            if (this.activeOperationLeases === 0) {
                this.restorePauseAfterOperations = this.paused;
            }

            this.activeOperationLeases++;
            if (this.paused) {
                this.resume();
            }

            try {
                return await callback();
            } finally {
                this.activeOperationLeases = Math.max(
                    0,
                    this.activeOperationLeases - 1
                );

                if (this.activeOperationLeases === 0) {
                    const shouldRestorePause = this.restorePauseAfterOperations;
                    this.restorePauseAfterOperations = false;
                    if (shouldRestorePause && !this.paused) {
                        this.pause();
                    }
                }
            }
        }

        pause() {
            if (this.paused) {
                return false;
            }

            this.paused = true;
            if (this.temporaryCleanupTimer) {
                clearInterval(this.temporaryCleanupTimer);
                this.temporaryCleanupTimer = null;
            }

            for (const controller of this.requestControllers) {
                controller.abort();
            }

            const queuedTasks = this.queue.splice(0);

            for (const task of queuedTasks) {
                task.status = "cancelled";
                task.phase = "Cancelled";
                task.completedAt = new Date().toISOString();
                task.reject(new Error("ResourceScanner paused."));
            }

            this.notifyStateChange("paused");

            return true;
        }

        resume() {
            if (!this.paused) {
                return false;
            }

            this.paused = false;
            if (!this.temporaryCleanupTimer) {
                this.temporaryCleanupTimer = setInterval(() => {
                    this.cleanupExpiredTemporaryEntries().catch(() => {});
                }, 60 * 1000);
            }
            this.processQueue();
            this.notifyStateChange("resumed");

            return true;
        }

        // --------------------------------------------------
        // TEMPORARY RESOURCE CACHE
        // --------------------------------------------------

        async getTemporaryHash(url) {
            if (root.crypto?.subtle && root.TextEncoder) {
                const digest = await root.crypto.subtle.digest("SHA-256", new TextEncoder().encode(url));
                return Array.from(new Uint8Array(digest)).map(value => value.toString(16).padStart(2, "0")).join("");
            }
            let first = 2166136261;
            let second = 5381;
            for (let i = 0; i < url.length; i++) {
                first = Math.imul(first ^ url.charCodeAt(i), 16777619);
                second = Math.imul(second, 33) ^ url.charCodeAt(i);
            }
            return (first >>> 0).toString(16) + (second >>> 0).toString(16);
        }

        isTemporaryMimeAllowed(contentType) {
            const mime = String(contentType || "").split(";")[0].trim().toLowerCase();
            return ["text/html", "text/css", "text/javascript", "application/javascript", "application/x-javascript", "text/plain"].includes(mime);
        }

        bytesToBase64(bytes) {
            let binary = "";
            for (let i = 0; i < bytes.length; i += 0x8000) {
                binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
            }
            return btoa(binary);
        }

        async encodeTemporaryContent(content) {
            const bytes = new TextEncoder().encode(content);
            if (typeof CompressionStream === "function") {
                try {
                    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
                    const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
                    return { encoding: "gzip-base64", data: this.bytesToBase64(compressed) };
                } catch { }
            }
            return { encoding: "utf8-base64", data: this.bytesToBase64(bytes) };
        }

        async decodeTemporaryContent(value) {
            if (!value || typeof value.data !== "string") return null;
            const bytes = Uint8Array.from(atob(value.data), character => character.charCodeAt(0));
            if (value.encoding === "gzip-base64") {
                if (typeof DecompressionStream !== "function") return null;
                const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
                return await new Response(stream).text();
            }
            return value.encoding === "utf8-base64" ? new TextDecoder().decode(bytes) : null;
        }

        async cleanupExpiredTemporaryEntries() {
            const gm = this.gm;
            if (typeof gm.listValues !== "function" || typeof gm.deleteValue !== "function") return 0;
            const keys = await gm.listValues();
            const expired = keys.filter(key => {
                if (typeof key !== "string" || !key.startsWith(this.temporaryPrefix)) return false;
                const match = key.match(/^aih_temp_(\d+)_(\d+)_([a-f0-9]+)(?:_([a-f0-9]+))?$/i);
                return !match || Number(match[1]) <= Date.now();
            });
            await Promise.all(expired.map(key => gm.deleteValue(key)));
            return expired.length;
        }

        async getTemporaryContent(url) {
            const gm = this.gm;
            if (typeof gm.listValues !== "function" || typeof gm.getValue !== "function" || typeof gm.deleteValue !== "function") return null;
            const hash = await this.getTemporaryHash(url);
            const keys = await gm.listValues();
            const matching = keys.filter(key => typeof key === "string" && key.startsWith(this.temporaryPrefix) && key.endsWith("_" + hash));
            let selected = null;
            for (const key of matching) {
                const match = key.match(/^aih_temp_(\d+)_(\d+)_([a-f0-9]+)(?:_([a-f0-9]+))?$/i);
                if (!match || Number(match[1]) <= Date.now()) {
                    await gm.deleteValue(key);
                    continue;
                }
                if (!selected || Number(match[1]) > selected.expiresAt) selected = { key, expiresAt: Number(match[1]) };
            }
            if (!selected) return null;
            const stored = await gm.getValue(selected.key, undefined);
            if (!stored) return null;
            try {
                const content = await this.decodeTemporaryContent(stored);
                return typeof content === "string" ? { content, contentType: stored.contentType || null } : null;
            } catch {
                await gm.deleteValue(selected.key);
                return null;
            }
        }

        async storeTemporaryContent(url, content, contentType) {
            const gm = this.gm;
            if (!this.isTemporaryMimeAllowed(contentType) || typeof content !== "string" || typeof gm.setValue !== "function" || typeof gm.listValues !== "function" || typeof gm.deleteValue !== "function") return false;
            const hash = await this.getTemporaryHash(url);
            const keys = await gm.listValues();
            for (const key of keys) {
                if (typeof key === "string" && key.startsWith(this.temporaryPrefix) && key.endsWith("_" + hash)) await gm.deleteValue(key);
            }
            const encoded = await this.encodeTemporaryContent(content);
            const expiresAt = Date.now() + this.temporaryTTL;
            const origin = new URL(url).origin;
            const originHash = await this.getTemporaryHash(origin);
            const key = this.temporaryPrefix +
                expiresAt + "_" +
                encoded.data.length + "_" +
                originHash + "_" +
                hash;

            await gm.setValue(key, {
                version: 1,
                origin,
                encoding: encoded.encoding,
                contentType: String(contentType || ""),
                data: encoded.data
            });
            return true;
        }

        async clearTemporaryCache(origin = null) {
            const gm = this.gm;

            if (
                typeof gm.listValues !== "function" ||
                typeof gm.deleteValue !== "function"
            ) {
                return 0;
            }

            const keys = await gm.listValues();
            let temporaryKeys;

            if (origin) {
                const normalizedOrigin = new URL(origin).origin;
                const originHash = await this.getTemporaryHash(
                    normalizedOrigin
                );

                const knownResourceHashes = new Set();

                if (this.repository) {
                    const records = await this.repository.getAll();

                    for (const record of records) {
                        if (!record || typeof record.url !== "string") {
                            continue;
                        }

                        knownResourceHashes.add(
                            await this.getTemporaryHash(record.url)
                        );
                    }
                }

                temporaryKeys = keys.filter(key => {
                    if (typeof key !== "string") {
                        return false;
                    }

                    const scopedMatch = key.match(
                        /^aih_temp_(\d+)_(\d+)_([a-f0-9]+)_([a-f0-9]+)$/i
                    );

                    if (scopedMatch) {
                        return scopedMatch[3] === originHash;
                    }

                    const legacyMatch = key.match(
                        /^aih_temp_(\d+)_(\d+)_([a-f0-9]+)$/i
                    );

                    return Boolean(
                        legacyMatch &&
                        knownResourceHashes.has(legacyMatch[3])
                    );
                });
            } else {
                temporaryKeys = keys.filter(key =>
                    typeof key === "string" &&
                    key.startsWith(this.temporaryPrefix)
                );
            }

            await Promise.all(
                temporaryKeys.map(key => gm.deleteValue(key))
            );

            // Soft-error response baselines are also per-site memory cache.
            this.responseBaselines.clear();

            return temporaryKeys.length;
        }

        // --------------------------------------------------
        // RESOURCE PROCESSING
        // --------------------------------------------------

        async processResource(url, options) {
            // Every resource validation must reach the network. Cached records
            // and temporary bodies are storage optimizations only; they must
            // never bypass the HEAD gate or hide a newly returned 404/403.
            const head = await this.request(url, "HEAD");
            return this.processHeadResult(url, head, options);
        }

        // --------------------------------------------------
        // HEAD RESULT
        // --------------------------------------------------

        async processHeadResult(url, response, options) {
            try {
                this.validateFinalUrl(response.url || url);

                const status = response.status;
                const headers = response.headers;

                // Only explicit access-denied and missing-resource responses
                // are terminal at the core layer. All other outcomes continue
                // to GET so the requesting module can validate the body.
                const observeErrorContent = this.hasContentObservers();
                if ((status === 403 || status === 404) && !options.allowErrorContent && !options.needContent && !observeErrorContent) {
                    return this.saveHttpFailure(url, response, options);
                }

                // Passive observers need error-page bodies even when the requesting
                // module (for example Grabber) did not ask ResourceScanner to return them.
                return this.processGet(url, { ...options, observeErrorContent });

            } finally {
                this.releaseResponse(response);
            }
        }

        // --------------------------------------------------
        // GET FALLBACK
        // --------------------------------------------------

        async processGetFallback(url, options) {
            return this.processGet(url, options);
        }

        // --------------------------------------------------
        // GET
        // --------------------------------------------------

        async processGet(url, options) {
            const response = await this.request(url, "GET");

            try {
                this.validateFinalUrl(response.url || url);
                const status = response.status;

                // The core only owns transport/access checks for explicit
                // 403 and 404 responses. Every other HTTP response body is
                // handed to the requesting module without semantic inspection.
                if ((status === 403 || status === 404) && !options.allowErrorContent && !options.observeErrorContent) {
                    return this.saveHttpFailure(url, response, options);
                }

                const bodyRead = await this.readLimited(
                    response,
                    options.maxContentSize
                );
                const content = bodyRead.content;
                const contentComplete = !bodyRead.truncated;
                const headers = response.headers;

                if (status === 403 || status === 404) {
                    if (options.observeErrorContent && content) {
                        this.publishContent(url, content, {
                            status, contentType: headers["content-type"] || null,
                            headers, method: "GET", source: options.source || "ResourceScanner",
                            contentLength: this.parseLength(headers["content-length"]) || content.length,
                            truncated: bodyRead.truncated === true
                        });
                    }
                    const failure = await this.saveHttpFailure(url, response, options);
                    return {
                        ...failure,
                        content: options.needContent ? content : null,
                        contentAvailable: Boolean(options.needContent && contentComplete),
                        contentType: headers["content-type"] || null,
                        headers,
                        contentValidated: false
                    };
                }

                // Error bodies (including 5xx) are useful to passive diagnostics
                // even when the requesting module only needs the HTTP result.
                if (status >= 400 && options.observeErrorContent && content) {
                    this.publishContent(url, content, {
                        status, contentType: headers["content-type"] || null,
                        headers, method: "GET", source: options.source || "ResourceScanner",
                        contentLength: this.parseLength(headers["content-length"]) || content.length,
                        truncated: bodyRead.truncated === true
                    });
                }
                // Detect generic custom 403/404 pages even when the server
                // incorrectly returns HTTP 200. Domain-specific validation
                // remains the responsibility of the requesting module.
                const classification = await this.classifyResponseContent(
                    url,
                    response,
                    content,
                    { ...options, expectedFormat: null }
                );

                if (
                    classification.confidence >= 0.85 &&
                    (classification.semanticStatus === "soft-403" ||
                     classification.semanticStatus === "soft-404")
                ) {
                    return this.saveCustomHttpFailure(
                        url,
                        response,
                        options,
                        classification
                    );
                }

                if (options.needContent && contentComplete) {
                    await this.storeTemporaryContent(
                        url,
                        content,
                        headers["content-type"] || ""
                    );
                }

                const result = await this.saveResult(
                    url,
                    {
                        status: "accessible",
                        httpStatus: status,
                        contentType: headers["content-type"] || null,
                        contentLength: this.parseLength(headers["content-length"]),
                        headers,
                        source: options.source,
                        semanticStatus: "normal",
                        responseClassification: classification
                    },
                    null
                );

                return {
                    ...result,
                    content: options.needContent ? content : null,
                    contentAvailable: Boolean(options.needContent && contentComplete),
                    // This layer deliberately does not validate content semantics.
                    contentValidated: false,
                    contentType: headers["content-type"] || null,
                    semanticStatus: "normal",
                    responseClassification: classification
                };
            } finally {
                this.releaseResponse(response);
            }
        }

        // --------------------------------------------------
        // HTTP FAILURE
        // --------------------------------------------------

        async saveHttpFailure(url, response, options) {
            const status = response.status;
            const location = response.headers?.location || null;
            await this.cancelResponse(response);

            let resourceStatus = "http-error";
            let semanticStatus = "http-error";

            if (status === 404) {
                resourceStatus = "not-found";
                semanticStatus = "not-found";
            } else if (status === 403) {
                resourceStatus = "access-denied";
                semanticStatus = "forbidden";
            } else if (
                (status >= 300 && status < 400) ||
                response.responseType === "opaqueredirect" ||
                status === 0
            ) {
                resourceStatus = "redirect";
                semanticStatus = this.isAuthenticationRedirect(location)
                    ? "authentication-required"
                    : "redirect";
            }

            const classification = {
                semanticStatus,
                confidence: semanticStatus === "redirect" && !location ? 0.35 : 1,
                evidence: [
                    "HTTP status: " + status,
                    ...(location ? ["Redirect location: " + location] : [])
                ],
                finalUrl: response.url || url,
                redirectUrl: location,
                redirected: semanticStatus === "redirect" ||
                    semanticStatus === "authentication-required"
            };

            return this.saveResult(
                url,
                {
                    status: resourceStatus,
                    httpStatus: status,
                    contentType: response.headers?.["content-type"] || null,
                    contentLength: this.parseLength(response.headers?.["content-length"]),
                    headers: response.headers || {},
                    source: options.source,
                    semanticStatus,
                    responseClassification: classification
                },
                null
            );
        }

        async saveCustomHttpFailure(url, response, options, classification) {
            const notFound = classification.semanticStatus === "soft-404";
            const resourceStatus = notFound ? "not-found" : "access-denied";
            const semanticStatus = notFound ? "not-found" : "forbidden";

            const responseClassification = {
                ...classification,
                semanticStatus: notFound ? "soft-404" : "soft-403",
                evidence: [
                    ...(classification.evidence || []),
                    "Custom HTTP error page detected despite a non-error HTTP status."
                ]
            };

            return this.saveResult(
                url,
                {
                    status: resourceStatus,
                    httpStatus: response.status,
                    contentType: response.headers?.["content-type"] || null,
                    contentLength: this.parseLength(response.headers?.["content-length"]),
                    headers: response.headers || {},
                    source: options.source,
                    semanticStatus,
                    responseClassification
                },
                null
            );
        }

        // --------------------------------------------------
        // RESULT PERSISTENCE
        // --------------------------------------------------

        async saveResult(url, validation, contentData) {
            await this.repository.registerValidation(url, validation);
            const record = await this.repository.get(url);

            return {
                url,
                source: "network",
                status: validation.httpStatus,
                semanticStatus: validation.semanticStatus || "unknown",
                responseClassification: validation.responseClassification || null,
                record,
                content: null,
                contentAvailable: false
            };
        }

        // --------------------------------------------------
        // HTTP REQUEST
        // --------------------------------------------------

        async requestRaw(url, options = {}) {
            this.ensureInitialized();
            const method = String(options.method || "GET").toUpperCase();
            const allowed = new Set(["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE", "PROPFIND", "COPY", "MOVE", "LOCK", "UNLOCK", "SEARCH"]);
            if (!allowed.has(method)) throw new Error("Unsupported diagnostic HTTP method: " + method);
            const normalizedUrl = this.normalizeUrl(url);

            // Raw diagnostic requests must be visible to the shared processing
            // UI just like normal scans, but must not run the HEAD/GET scan flow.
            return this.enqueue(async () => {
                const response = await this.request(normalizedUrl, method, options);
                try {
                    const limit = Number.isInteger(options.maxResponseSize)
                        ? Math.max(1024, Math.min(options.maxResponseSize, this.maxContentSize))
                        : this.maxContentSize;
                    const read = method === "HEAD"
                        ? { content: "", truncated: false }
                        : await this.readLimited(response, limit);
                    const result = {
                        url: response.url || normalizedUrl,
                        finalUrl: response.url || normalizedUrl,
                        method,
                        status: response.status,
                        responseType: response.responseType,
                        headers: response.headers || {},
                        body: read.content,
                        size: new TextEncoder().encode(read.content).byteLength,
                        truncated: read.truncated,
                        ok: response.status >= 200 && response.status < 300,
                        redirected: response.status >= 300 && response.status < 400
                    };
                    if (read.content || response.status >= 400) {
                        this.publishContent(result.url, read.content, {
                            status: result.status,
                            method,
                            headers: result.headers,
                            contentType: result.headers["content-type"] || null,
                            contentLength: result.size,
                            source: options.source || "ResourceScanner.requestRaw",
                            truncated: result.truncated
                        });
                    }
                    return result;
                } finally {
                    this.releaseResponse(response);
                }
            }, {
                url: normalizedUrl,
                source: options.source || "Raw HTTP request",
                method
            });
        }

        async request(url, method, options = {}) {
            if (this.paused) {
                throw new Error("ResourceScanner is paused.");
            }

            this.setTaskPhase(
                url,
                method,
                method + " request"
            );

            const requestHeaders = {
                "Cache-Control": "no-cache, no-store",
                "Pragma": "no-cache",
                ...(options.headers || {})
            };
            const logLocation = this.getRequestLogLocation(url);
            const logId = Date.now().toString(36) + "-" + (++this.requestLogSequence).toString(36);

            const controller = new AbortController();
            this.requestControllers.add(controller);

            const requestTimeout = Number.isFinite(options.timeout)
                ? Math.min(Math.max(options.timeout, 1000), this.timeout)
                : this.timeout;
            const timeoutId = setTimeout(
                () => controller.abort(),
                requestTimeout
            );

            let released = false;

            const release = () => {
                if (released) {
                    return;
                }

                released = true;
                clearTimeout(timeoutId);
                this.requestControllers.delete(controller);
            };

            try {
                const response = await fetch(url, {
                    method,
                    credentials: "same-origin",
                    redirect: "manual",
                    cache: "no-store",
                    signal: controller.signal,
                    headers: requestHeaders,
                    ...(options.body !== undefined && !["GET", "HEAD"].includes(method)
                        ? { body: options.body }
                        : {})
                });

                this.setTaskPhase(
                    url,
                    method,
                    method + " response: HTTP " + response.status,
                    response.status
                );

                this.persistRequestLog({
                    id: logId,
                    timestamp: new Date().toISOString(),
                    origin: logLocation.origin,
                    path: logLocation.path,
                    method,
                    requestHeaders: this.sanitizeLogHeaders(requestHeaders),
                    status: response.status,
                    responseHeaders: this.sanitizeLogHeaders(
                        this.extractHeaders(response.headers)
                    ),
                    error: null
                });

                return {
                    status: response.type === "opaqueredirect"
                        ? 0
                        : response.status,
                    responseType: response.type,
                    url: response.url || url,
                    headers: this.extractHeaders(
                        response.headers
                    ),
                    body: response.body,
                    release
                };

            } catch (error) {
                this.persistRequestLog({
                    id: logId,
                    timestamp: new Date().toISOString(),
                    origin: logLocation.origin,
                    path: logLocation.path,
                    method,
                    requestHeaders: this.sanitizeLogHeaders(requestHeaders),
                    status: null,
                    responseHeaders: {},
                    error: String(error?.message || error).slice(0, 300)
                });
                release();

                if (error.name === "AbortError") {
                    throw new Error(
                        "Request timed out: " + url
                    );
                }

                throw error;
            }
        }

        releaseResponse(response) {
            if (
                response &&
                typeof response.release === "function"
            ) {
                response.release();
            }
        }

        async cancelResponse(response) {
            if (!response?.body) {
                return;
            }

            try {
                await response.body.cancel();
            } catch {
                // Ignore cancellation errors.
            }
        }

        // --------------------------------------------------
        // RESPONSE VALIDATION
        // --------------------------------------------------

        validateFinalUrl(value) {
            let finalUrl;

            try {
                finalUrl = new URL(value);
            } catch {
                throw new Error("Invalid final response URL.");
            }

            if (
                finalUrl.origin !== this.repository.origin ||
                finalUrl.username ||
                finalUrl.password
            ) {
                throw new Error(
                    "Cross-origin redirects are not allowed."
                );
            }
        }

        extractHeaders(headers) {
            const result = {};

            for (const [name, value] of headers.entries()) {
                result[name.toLowerCase()] = value;
            }

            return result;
        }

        parseLength(value) {
            if (value === undefined || value === null) {
                return null;
            }

            const length = Number(value);

            return Number.isSafeInteger(length) && length >= 0
                ? length
                : null;
        }

        // --------------------------------------------------
        // GENERIC RESPONSE CONTENT VALIDATION
        // --------------------------------------------------

        isAuthenticationRedirect(location) {
            if (!location) return false;
            try {
                const target = new URL(location, this.repository.origin);
                return /(?:^|\/)(?:login|log-in|signin|sign-in|authenticate|auth)(?:\/|$)/i
                    .test(target.pathname);
            } catch {
                return /(?:login|signin|authenticate|auth)/i.test(location);
            }
        }

        isTextResponse(contentType, content) {
            const type = String(contentType || "").split(";")[0].trim().toLowerCase();
            return /^(?:text\/|application\/(?:json|xml|javascript|x-javascript)|[^/]+\/[^;]+\+(?:json|xml)$)/i.test(type) ||
                /^\s*(?:<!doctype\s+html|<html|<head|<body|\{\s*["']|\[\s*\{)/i.test(content || "");
        }

        normalizeResponseContent(content) {
            return String(content || "")
                .replace(/<!--[\s\S]*?-->/g, " ")
                .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
                .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
                .replace(/\b(?:nonce|csrf|xsrf|request[-_]?id)\s*[:=]\s*["']?[^\s"'<>;,]+/gi, " ")
                .replace(/\b[0-9a-f]{8}-[0-9a-f-]{20,}\b/gi, " ")
                .replace(/\b[0-9a-f]{20,}\b/gi, " ")
                .replace(/\b\d{10,}\b/g, " ")
                .replace(/\s+/g, " ")
                .trim()
                .toLowerCase();
        }

        getContentFingerprint(content) {
            const normalized = this.normalizeResponseContent(content);
            let hash = 2166136261;
            for (let i = 0; i < normalized.length; i++) {
                hash = Math.imul(hash ^ normalized.charCodeAt(i), 16777619);
            }
            return (hash >>> 0).toString(16).padStart(8, "0");
        }

        calculateContentSimilarity(first, second) {
            const a = this.normalizeResponseContent(first);
            const b = this.normalizeResponseContent(second);
            if (!a || !b || a.length < 120 || b.length < 120) return 0;
            if (a === b) return 1;
            const lengthRatio = Math.min(a.length, b.length) / Math.max(a.length, b.length);
            if (lengthRatio < 0.85) return 0;

            const aTokens = new Set(a.match(/[a-z0-9_]{3,}/g) || []);
            const bTokens = new Set(b.match(/[a-z0-9_]{3,}/g) || []);
            if (aTokens.size < 8 || bTokens.size < 8) return 0;
            let intersection = 0;
            for (const token of aTokens) {
                if (bTokens.has(token)) intersection++;
            }
            return intersection / (aTokens.size + bTokens.size - intersection);
        }

        async getResponseBaseline(url, contentType, maxSize) {
            const target = new URL(url);
            const extension = (target.pathname.match(/\.([a-z0-9]{1,12})$/i) || [])[1] || "";
            const parentPath = target.pathname.slice(0, target.pathname.lastIndexOf("/") + 1) || "/";
            const key = parentPath + "|" + extension.toLowerCase() + "|" +
                String(contentType || "").split(";")[0].toLowerCase();
            const cached = this.responseBaselines.get(key);
            if (cached && cached.expiresAt > Date.now()) {
                return cached.promise;
            }

            const token = Math.random().toString(36).slice(2, 12) +
                Date.now().toString(36);
            const probe = new URL(parentPath + ".aih-probe-" + token +
                (extension ? "." + extension : ""), target.origin);

            const promise = (async () => {
                let response = null;
                try {
                    response = await this.request(probe.href, "GET");
                    if (response.status < 200 || response.status >= 300) {
                        await this.cancelResponse(response);
                        return null;
                    }
                    this.validateFinalUrl(response.url || probe.href);
                    const result = await this.readLimited(response, Math.min(maxSize, 32 * 1024));
                    if (result.truncated || !result.content) return null;
                    return {
                        status: response.status,
                        contentType: response.headers["content-type"] || "",
                        content: result.content,
                        fingerprint: this.getContentFingerprint(result.content)
                    };
                } catch {
                    return null;
                } finally {
                    if (response) this.releaseResponse(response);
                }
            })();

            if (this.responseBaselines.size >= 100 && !this.responseBaselines.has(key)) {
                this.responseBaselines.delete(this.responseBaselines.keys().next().value);
            }
            this.responseBaselines.set(key, {
                expiresAt: Date.now() + this.responseBaselineTTL,
                promise
            });
            return promise;
        }

        async classifyResponseContent(url, response, content, options) {
            const contentType = response.headers["content-type"] || "";
            const finalUrl = response.url || url;
            const classification = {
                semanticStatus: "normal",
                confidence: 0.75,
                evidence: [],
                finalUrl,
                redirected: finalUrl !== url,
                fingerprint: this.getContentFingerprint(content)
            };

            // Known binary formats are validated by their own file signature.
            if (options.expectedFormat === "ds-store") {
                if (typeof content !== "string" || content.length < 8) {
                    classification.semanticStatus = "unknown";
                    classification.confidence = 0.2;
                    classification.evidence.push("DS_Store signature is unavailable in the response body.");
                    return classification;
                }
                const signature = content.charCodeAt(0) === 0 &&
                    content.charCodeAt(1) === 0 && content.charCodeAt(2) === 0 &&
                    content.charCodeAt(3) === 1 && content.slice(4, 8) === "Bud1";
                classification.semanticStatus = signature ? "normal" : "invalid-content";
                classification.confidence = signature ? 0.99 : 0.98;
                classification.evidence.push(signature
                    ? "Valid DS_Store magic signature detected."
                    : "Response does not contain the expected DS_Store magic signature.");
                return classification;
            }

            // Git configuration files are plain-text INI documents and
            // commonly arrive without a Content-Type header. Validate their
            // structure explicitly instead of treating them as unknown.
            if (options.expectedFormat === "git-config") {
                const text = typeof content === "string" ? content.trim() : "";
                const hasSection = /^\s*\[[^\]\r\n]+\]\s*$/m.test(text);
                const hasAssignment = /^\s*[\w.-]+\s*=\s*.*$/m.test(text);
                const looksLikeHtml = /<(?:!doctype\s+html|html|head|body)\b/i.test(text);
                const looksLikeJson = /^\s*\{/.test(text);

                if (response.url && response.url !== url) {
                    classification.semanticStatus = "soft-redirect";
                    classification.confidence = 1;
                    classification.evidence.push("Final response URL differs from the requested Git config URL.");
                    classification.redirectUrl = response.url;
                    classification.redirected = true;
                } else if (looksLikeHtml || looksLikeJson || !text || !hasSection || !hasAssignment) {
                    classification.semanticStatus = "invalid-content";
                    classification.confidence = 0.99;
                    classification.evidence.push("Response does not contain a valid Git INI section and key=value assignment.");
                } else {
                    classification.semanticStatus = "normal";
                    classification.confidence = 0.99;
                    classification.evidence.push("Git INI section and key=value assignment detected.");
                }
                return classification;
            }

            if (!content || !this.isTextResponse(contentType, content)) {
                classification.semanticStatus = "unknown";
                classification.confidence = 0.2;
                classification.evidence.push("Response is empty or not recognizably textual.");
                return classification;
            }

            const normalized = this.normalizeResponseContent(content);

            // JSON APIs often encode routing errors in a structured body while
            // still returning HTTP 200. Inspect only top-level error fields so
            // ordinary OpenAPI descriptions mentioning 404 are not rejected.
            if (/json/i.test(contentType) || /^[\\s]*[\\[{]/.test(content)) {
                try {
                    const payload = JSON.parse(content);
                    if (payload && typeof payload === "object" && !Array.isArray(payload)) {
                        const fields = [
                            payload.message,
                            payload.error,
                            payload.title,
                            payload.detail,
                            payload.status,
                            payload.statusCode,
                            payload.code
                        ];
                        if (payload.error && typeof payload.error === "object") {
                            fields.push(
                                payload.error.message,
                                payload.error.title,
                                payload.error.detail,
                                payload.error.status,
                                payload.error.statusCode,
                                payload.error.code
                            );
                        }
                        const structuredNotFound = fields.some(value =>
                            (typeof value === "number" && value === 404) ||
                            (typeof value === "string" &&
                                /(?:\\b404\\b|not found|cannot\\s+(?:get|find)|no route matches|unknown endpoint)/i.test(value))
                        );
                        if (structuredNotFound) {
                            classification.semanticStatus = "soft-404";
                            classification.confidence = 0.96;
                            classification.evidence.push(
                                "Structured JSON error indicates that the requested resource or route was not found."
                            );
                            return classification;
                        }
                    }
                } catch {
                    // Invalid JSON continues through generic response checks.
                }
            }

            // A server may return HTTP 200 while embedding a redirect in HTML.
            // Detect explicit browser navigation mechanisms before classifying
            // ordinary page text or invoking a module-specific validator.
            const embeddedRedirect =
                /<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/i.test(content) ||
                /(?:window|top|parent|document)\s*\.\s*location(?:\s*\.\s*(?:href|assign|replace))?\s*(?:=|\()/i.test(content) ||
                /<script\b[^>]*>[\s\S]{0,4000}(?:location\s*\.\s*(?:replace|assign)\s*\(|(?:window\s*\.\s*)?location(?:\s*\.\s*href)?\s*=\s*["'])[\s\S]{0,4000}<\/script>/i.test(content)

            if (response.url && response.url !== url) {
                classification.semanticStatus = "soft-redirect";
                classification.confidence = 1;
                classification.evidence.push("Final response URL differs from the requested URL.");
                classification.redirectUrl = response.url;
                classification.redirected = true;
                return classification;
            }

            if (embeddedRedirect) {
                classification.semanticStatus = "soft-redirect";
                classification.confidence = 0.94;
                classification.evidence.push("Embedded HTML/JavaScript redirect mechanism detected.");
                classification.redirected = true;
                return classification;
            }

            const headline = [
                ...(content.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || []).slice(1),
                ...(content.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i) || []).slice(1)
            ].join(" ");
            const leadingText = normalized.slice(0, 900);
            const visibleText = normalized
                .replace(/<[^>]*>/g, " ")
                .replace(/&nbsp;|&#160;/gi, " ")
                .replace(/&amp;/gi, "&")
                .replace(/&quot;|&#34;/gi, '"')
                .replace(/&#39;|&apos;/gi, "'")
                .replace(/\s+/g, " ")
                .trim();

            // Explicit 404 page labels are stronger evidence than dynamic
            // error-page similarity. Check the full visible response for the
            // exact phrase, but scope the broader phrase to early page content.
            const explicit404Page =
                /\b404\s*(?:[-:—]\s*)?page\s+not\s+found\b/i.test(visibleText) ||
                /\bpage\s+not\s+found\b/i.test(
                    headline + " " + visibleText.slice(0, 2000)
                );
            if (explicit404Page && classification.semanticStatus === "normal") {
                classification.semanticStatus = "soft-404";
                classification.confidence = 0.99;
                classification.evidence.push(
                    'Explicit "404 Page Not Found" text detected in the response.'
                );
                return classification;
            }

            const isLoginPage =
                /<form\b[^>]*(?:login|signin|authenticate)|\b(?:sign in|log in|login required|authentication required)\b/i.test(content) &&
                /(?:password|username|email)/i.test(content);
            if (isLoginPage) {
                classification.semanticStatus = "authentication-required";
                classification.confidence = 0.88;
                classification.evidence.push("Login form or authentication prompt detected.");
            }

            const accessDenied = /(?:access denied|access is denied|forbidden|you do not have permission|permission denied|not authorized|unauthorized access)/i.test(headline + " " + leadingText);
            if (accessDenied && classification.semanticStatus === "normal") {
                classification.semanticStatus = "soft-403";
                classification.confidence = 0.86;
                classification.evidence.push("Access-denied language detected near the start of HTTP 2xx content.");
            }

            const notFound = /(?:\b404\b[\s\S]{0,80}\b(?:not found|error)\b|\b(?:not found|error)\b[\s\S]{0,80}\b404\b|\bnot found\b|no route matches)/i.test(headline + " " + leadingText);
            if (notFound && classification.semanticStatus === "normal") {
                classification.semanticStatus = "soft-404";
                classification.confidence = 0.86;
                classification.evidence.push("Not-found language detected near the start of HTTP 2xx content.");
            }

            if (classification.semanticStatus === "normal") {
                const baseline = await this.getResponseBaseline(
                    url,
                    contentType,
                    options.maxContentSize
                );
                if (baseline && this.isTextResponse(baseline.contentType, baseline.content)) {
                    const similarity = this.calculateContentSimilarity(content, baseline.content);
                    classification.baselineFingerprint = baseline.fingerprint;
                    classification.baselineSimilarity = Number(similarity.toFixed(3));
                    if (similarity >= 0.95) {
                        classification.semanticStatus = "soft-404";
                        classification.confidence = 0.97;
                        classification.evidence.push(
                            "Response closely matches the site's random nonexistent-URL baseline."
                        );
                    }
                }
            }

            // Module-specific content validation belongs to the caller.
            // This layer only rejects generic HTTP/error/redirect responses.

            if (!classification.evidence.length) {
                classification.evidence.push("Text response received; no generic error signature detected.");
            }
            return classification;
        }

        // --------------------------------------------------
        // LIMITED CONTENT READING
        // --------------------------------------------------

        async readLimited(response, maxSize) {
            if (!response.body) {
                return {
                    content: "",
                    truncated: false
                };
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder();

            let content = "";
            let total = 0;
            let truncated = false;

            try {
                while (true) {
                    const { done, value } = await reader.read();

                    if (done) {
                        break;
                    }

                    if (!value) {
                        continue;
                    }

                    const remaining = maxSize - total;

                    if (remaining <= 0) {
                        truncated = true;
                        break;
                    }

                    const chunk = value.subarray(
                        0,
                        remaining
                    );

                    content += decoder.decode(
                        chunk,
                        { stream: true }
                    );

                    total += chunk.length;

                    if (chunk.length < value.length) {
                        truncated = true;
                        break;
                    }

                    if (total >= maxSize) {
                        const next = await reader.read();

                        if (!next.done) {
                            truncated = true;
                        }

                        break;
                    }
                }

                content += decoder.decode();

                return {
                    content,
                    truncated
                };

            } finally {
                if (truncated) {
                    await reader.cancel().catch(() => {});
                }

                reader.releaseLock();
            }
        }

        // --------------------------------------------------
        // CACHE FRESHNESS
        // --------------------------------------------------

        isTimestampFresh(timestamp, ttl) {
            if (!timestamp) {
                return false;
            }

            const parsed = Date.parse(timestamp);

            if (!Number.isFinite(parsed)) {
                return false;
            }

            const duration = this.repository.parseTTL(ttl);

            if (duration === "always") {
                return false;
            }

            if (duration === "permanent") {
                return true;
            }

            return Date.now() - parsed < duration;
        }

        // --------------------------------------------------
        // SHUTDOWN
        // --------------------------------------------------

        destroy() {
            this.destroyed = true;
            this.initialized = false;
            if (this.temporaryCleanupTimer) {
                clearInterval(this.temporaryCleanupTimer);
                this.temporaryCleanupTimer = null;
            }
            if (this.requestLogTimer) {
                clearTimeout(this.requestLogTimer);
                this.requestLogTimer = null;
            }
            this.flushRequestLog();

            const pending = this.queue.splice(0);

            for (const task of pending) {
                task.status = "failed";
                task.phase = "Cancelled";
                task.error = "ResourceScanner has been destroyed.";
                task.completedAt = new Date().toISOString();

                this.notifyStateChange("failed", task);

                task.reject(
                    new Error(
                        "ResourceScanner has been destroyed."
                    )
                );
            }

            this.notifyStateChange("destroyed");

            // Active fetch operations finish or timeout naturally.
        }
    }

    root.AnonymousInspectorModuleResourceScanner =
        ModuleResourceScanner;

})(globalThis);
