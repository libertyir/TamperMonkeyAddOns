(function (root) {
    "use strict";

    const VERSION = "1.0.14";
    const BASE_URL =
        "https://libertyir.github.io/TamperMonkeyAddOns/AnonymousInspectorHub/";
    const MANIFEST_URL = BASE_URL + "AssetManifest.json";
    const MANIFEST_CACHE_KEY = "aih_asset_manager_v1:manifest";
    const ASSET_CACHE_PREFIX = "aih_asset_manager_v1:asset:";
    const REQUEST_TIMEOUT = 20000;

    const gm = {
        get: typeof GM_getValue === "function" ? GM_getValue : null,
        set: typeof GM_setValue === "function" ? GM_setValue : null,
        request: typeof GM_xmlhttpRequest === "function"
            ? GM_xmlhttpRequest
            : null,
        list: typeof GM_listValues === "function"
            ? GM_listValues
            : null,
        delete: typeof GM_deleteValue === "function"
            ? GM_deleteValue
            : null
    };

    class AssetManager {
        constructor() {
            this.version = VERSION;
            // Runtime content is indexed exclusively by globally unique Asset ID.
            // Physical paths remain private to the manifest/download layer.
            this.assets = new Map();
            this.assetEncodings = new Map();
            this.assetDefinitions = new Map();
            this.componentAssetIds = new Map();
            this.moduleEntryAssetIds = new Map();
            this.manifest = null;
            this.initializePromise = null;
            this.initialized = false;
            this.stats = {
                total: 0,
                downloaded: 0,
                cacheHits: 0,
                failed: 0
            };
        }

        request(url, timeout = REQUEST_TIMEOUT, headers = {}, responseType = "text") {
            return new Promise((resolve, reject) => {
                if (!gm.request) {
                    reject(new Error("GM_xmlhttpRequest is unavailable."));
                    return;
                }

                gm.request({
                    method: "GET",
                    url,
                    responseType,
                    timeout,
                    headers,
                    onload: response => {
                        if (response.status >= 200 && response.status < 300) {
                            resolve(responseType === "arraybuffer" ? response.response : response.responseText);
                            return;
                        }
                        reject(new Error("HTTP " + response.status + ": " + url));
                    },
                    onerror: () => reject(new Error("Network request failed: " + url)),
                    ontimeout: () => reject(new Error("Request timed out: " + url))
                });
            });
        }

        encodeBinary(buffer) {
            if (!(buffer instanceof ArrayBuffer)) {
                throw new Error("Binary asset response is not an ArrayBuffer.");
            }
            const bytes = new Uint8Array(buffer);
            let binary = "";
            const chunkSize = 0x8000;
            for (let offset = 0; offset < bytes.length; offset += chunkSize) {
                binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
            }
            return btoa(binary);
        }

        decodeBinary(base64) {
            const binary = atob(String(base64 || ""));
            const bytes = new Uint8Array(binary.length);
            for (let index = 0; index < binary.length; index++) {
                bytes[index] = binary.charCodeAt(index);
            }
            return bytes.buffer;
        }

        getAssetResponseType(asset) {
            if (asset.responseType === "arraybuffer" || asset.binary === true) return "arraybuffer";
            if (["video", "image", "audio", "font", "binary"].includes(String(asset.type || "").toLowerCase())) {
                return "arraybuffer";
            }
            return "text";
        }

        async readCache(key) {
            if (!gm.get) return null;
            try {
                const value = await gm.get(key, null);

                // Support legacy JSON-string entries and native GM objects.
                if (typeof value === "string") {
                    try {
                        const parsed = JSON.parse(value);
                        return parsed && typeof parsed === "object" ? parsed : null;
                    } catch {
                        return null;
                    }
                }

                return value && typeof value === "object" ? value : null;
            } catch (error) {
                console.warn("[AIH AssetManager] GM cache read failed:", error);
                return null;
            }
        }

        async writeCache(key, value) {
            if (!gm.set) return false;

            // Store structured values directly; avoid creating a second large
            // serialized copy of every cached asset in memory.
            await gm.set(key, value);
            return true;
        }

        async fetchManifestFromServer() {
            const source = await this.request(
                MANIFEST_URL + "?_aih=" + Date.now(),
                REQUEST_TIMEOUT,
                {
                    "Cache-Control": "no-cache, no-store, max-age=0",
                    "Pragma": "no-cache",
                    "Expires": "0"
                }
            );
            const manifest = JSON.parse(source);

            // Validate the remote manifest without replacing the active runtime
            // asset definitions. A settings check must not change loaded assets.
            const previous = {
                assetDefinitions: this.assetDefinitions,
                componentAssetIds: this.componentAssetIds,
                moduleEntryAssetIds: this.moduleEntryAssetIds
            };
            this.assetDefinitions = new Map();
            this.componentAssetIds = new Map();
            this.moduleEntryAssetIds = new Map();
            try {
                this.validateManifest(manifest);
            } finally {
                this.assetDefinitions = previous.assetDefinitions;
                this.componentAssetIds = previous.componentAssetIds;
                this.moduleEntryAssetIds = previous.moduleEntryAssetIds;
            }

            await this.writeCache(MANIFEST_CACHE_KEY, {
                content: source,
                savedAt: Date.now()
            });
            return manifest;
        }

        async loadManifest() {
            try {
                return await this.fetchManifestFromServer();
            } catch (error) {
                console.warn(
                    "[AIH AssetManager] Manifest download failed; trying last known manifest.",
                    error
                );
            }

            const cached = await this.readCache(MANIFEST_CACHE_KEY);
            if (!cached || typeof cached.content !== "string") {
                throw new Error(
                    "AssetManifest.json is unavailable and no cached manifest exists."
                );
            }

            const manifest = JSON.parse(cached.content);
            this.validateManifest(manifest);
            return manifest;
        }

        validateManifest(manifest) {
            if (!manifest || typeof manifest !== "object") {
                throw new Error("Invalid AssetManifest.json structure.");
            }

            // Flatten grouped definitions for ID-based lookup while preserving
            // each group's load and force-load policy on its asset definitions.
            if (manifest.Groups && typeof manifest.Groups === "object" && !Array.isArray(manifest.Groups)) {
                const assets = [];
                for (const [groupId, group] of Object.entries(manifest.Groups)) {
                    if (!group || typeof group !== "object" || !Array.isArray(group.Assets)) {
                        throw new Error("Invalid asset group: " + groupId);
                    }
                    if (group.enabled !== undefined && typeof group.enabled !== "boolean") {
                        throw new Error("Invalid enabled flag for asset group: " + groupId);
                    }
                    if (group.forceLoad !== undefined && typeof group.forceLoad !== "boolean") {
                        throw new Error("Invalid forceLoad flag for asset group: " + groupId);
                    }
                    const groupForceLoad = typeof group.forceLoad === "boolean"
                        ? group.forceLoad
                        : manifest.ForceLoad === true;
                    for (const definition of group.Assets) {
                        assets.push({
                            ...definition,
                            groupId,
                            groupEnabled: group.enabled !== false,
                            effectiveForceLoad: groupForceLoad
                        });
                    }
                }
                manifest.Assets = assets;
            } else if (Array.isArray(manifest.Assets)) {
                // Backward compatibility with the previous flat manifest.
                manifest.Assets = manifest.Assets.map(asset => ({
                    ...asset,
                    groupId: asset.groupId || "Default",
                    groupEnabled: true,
                    effectiveForceLoad: manifest.ForceLoad === true
                }));
            } else {
                throw new Error("AssetManifest.json must define Groups.");
            }

            const paths = new Set();
            const ids = new Set();
            const componentKeys = new Set();
            const moduleEntryKeys = new Set();

            this.assetDefinitions.clear();
            this.componentAssetIds.clear();
            this.moduleEntryAssetIds.clear();

            for (const asset of manifest.Assets) {
                if (
                    !asset ||
                    typeof asset.id !== "string" ||
                    !asset.id.trim() ||
                    (typeof asset.path !== "string" && typeof asset.url !== "string") ||
                    typeof asset.version !== "string" ||
                    !asset.version.trim()
                ) {
                    throw new Error("Invalid asset entry in AssetManifest.json.");
                }

                if (asset.responseType && !["text", "arraybuffer"].includes(asset.responseType)) {
                    throw new Error("Invalid asset responseType: " + asset.id);
                }

                if (ids.has(asset.id)) {
                    throw new Error("Duplicate asset ID: " + asset.id);
                }
                ids.add(asset.id);

                if (typeof asset.path === "string") {
                    const normalizedPath = asset.path.replace(/^\/+/, "");
                    if (normalizedPath.split("/").some(part => !part || part === "." || part === "..")) {
                        throw new Error("Invalid asset path: " + asset.path);
                    }
                    if (paths.has(normalizedPath)) throw new Error("Duplicate asset path: " + normalizedPath);
                    paths.add(normalizedPath);
                    asset.path = normalizedPath;
                } else {
                    try {
                        const externalUrl = new URL(asset.url);
                        if (!["https:", "http:"].includes(externalUrl.protocol)) throw new Error();
                        asset.url = externalUrl.href;
                    } catch {
                        throw new Error("Invalid external asset URL: " + asset.url);
                    }
                }

                const hasModuleId = typeof asset.moduleId === "string" && !!asset.moduleId.trim();
                const hasComponentId = typeof asset.componentId === "string" && !!asset.componentId.trim();
                const role = asset.role || (hasComponentId ? "component" : null);

                if (hasModuleId !== hasComponentId && role !== "entry") {
                    throw new Error("Asset ownership must define moduleId and componentId together: " + asset.id);
                }

                if (hasModuleId && hasComponentId) {
                    const componentKey = asset.moduleId + "::" + asset.componentId;
                    if (componentKeys.has(componentKey)) {
                        throw new Error("Duplicate module component asset mapping: " + componentKey);
                    }
                    componentKeys.add(componentKey);
                    this.componentAssetIds.set(componentKey, asset.id);
                }

                if (role === "entry") {
                    if (!hasModuleId || hasComponentId) {
                        throw new Error("Module entry asset must define moduleId only: " + asset.id);
                    }
                    if (moduleEntryKeys.has(asset.moduleId)) {
                        throw new Error("Duplicate module entry asset: " + asset.moduleId);
                    }
                    moduleEntryKeys.add(asset.moduleId);
                    this.moduleEntryAssetIds.set(asset.moduleId, asset.id);
                } else if (role && !["component", "settings", "external"].includes(role)) {
                    throw new Error("Invalid asset role: " + role);
                }

                this.assetDefinitions.set(asset.id, asset);
            }
        }

        getAssetCacheKey(assetId) {
            return ASSET_CACHE_PREFIX + encodeURIComponent(assetId);
        }

        getAssetMetadata(assetId) {
            const asset = this.assetDefinitions.get(String(assetId || ""));
            if (!asset) return null;
            return Object.freeze({
                id: asset.id,
                version: asset.version,
                type: asset.type || null,
                responseType: this.getAssetResponseType(asset),
                required: asset.required === true,
                moduleId: asset.moduleId || null,
                componentId: asset.componentId || null,
                role: asset.role || null
            });
        }

        getComponentAssetId(moduleId, componentId) {
            if (!moduleId || !componentId) return null;
            return this.componentAssetIds.get(String(moduleId) + "::" + String(componentId)) || null;
        }

        getModuleEntryAssetId(moduleId) {
            return this.moduleEntryAssetIds.get(String(moduleId || "")) || null;
        }

        getAssetIdsByRole(role) {
            return [...this.assetDefinitions.values()]
                .filter(asset => asset.role === role)
                .map(asset => asset.id);
        }

        getTextById(assetId) {
            const id = String(assetId || "");
            if (!this.initialized || !this.assetDefinitions.has(id) ||
                this.assetEncodings.get(id) === "base64") return null;
            return this.assets.has(id) ? this.assets.get(id) : null;
        }

        getBinaryById(assetId) {
            const id = String(assetId || "");
            if (!this.initialized || !this.assetDefinitions.has(id) ||
                this.assetEncodings.get(id) !== "base64") return null;
            const encoded = this.assets.get(id);
            return typeof encoded === "string" ? this.decodeBinary(encoded) : null;
        }

        getDataById(assetId) {
            const id = String(assetId || "");
            if (!this.initialized || !this.assetDefinitions.has(id)) return null;
            return this.assetEncodings.get(id) === "base64"
                ? this.getBinaryById(id)
                : this.getTextById(id);
        }

        hasAsset(assetId) {
            return this.assetDefinitions.has(String(assetId || ""));
        }

        async downloadAsset(asset, forceLoad) {
            const cacheKey = this.getAssetCacheKey(asset.id);
            const cached = await this.readCache(cacheKey);

            if (
                !forceLoad &&
                cached &&
                cached.version === asset.version &&
                typeof cached.content === "string"
            ) {
                this.assets.set(asset.id, cached.content);
                this.assetEncodings.set(asset.id, cached.encoding === "base64" ? "base64" : "text");
                this.stats.cacheHits++;
                return;
            }

            const assetUrl = asset.url || (BASE_URL + asset.path);
            const url = assetUrl +
                (assetUrl.includes("?") ? "&" : "?") + "v=" + encodeURIComponent(asset.version) +
                (forceLoad ? "&_aih=" + Date.now() : "");

            try {
                const responseType = this.getAssetResponseType(asset);
                const response = await this.request(
                    url,
                    this.manifest.RequestTimeout || REQUEST_TIMEOUT,
                    forceLoad
                        ? {
                            "Cache-Control": "no-cache, no-store",
                            "Pragma": "no-cache",
                            "Expires": "0"
                        }
                        : {},
                    responseType
                );

                const encoding = responseType === "arraybuffer" ? "base64" : "text";
                const content = responseType === "arraybuffer"
                    ? this.encodeBinary(response)
                    : response;
                if (typeof content !== "string") throw new Error("Empty asset response.");

                this.assets.set(asset.id, content);
                this.assetEncodings.set(asset.id, encoding);
                this.stats.downloaded++;

                try {
                    await this.writeCache(cacheKey, {
                        version: asset.version,
                        content,
                        encoding,
                        savedAt: Date.now()
                    });
                } catch (cacheError) {
                    console.warn(
                        "[AIH AssetManager] GM cache write failed:",
                        asset.path,
                        cacheError
                    );
                }
            } catch (error) {
                this.stats.failed++;

                if (cached && typeof cached.content === "string") {
                    this.assets.set(asset.id, cached.content);
                    this.assetEncodings.set(asset.id, cached.encoding === "base64" ? "base64" : "text");
                    console.warn(
                        "[AIH AssetManager] Using previous cached copy:",
                        asset.path,
                        error
                    );
                    return;
                }

                if (asset.required === true) {
                    throw error;
                }

                console.warn(
                    "[AIH AssetManager] Optional asset unavailable:",
                    asset.path,
                    error
                );
            }
        }

        async cleanupRemovedAssets() {
            if (!gm.list || !gm.delete) return;
            const activeKeys = new Set(
                (this.manifest?.Assets || [])
                    .filter(asset => asset.groupEnabled !== false)
                    .map(asset => this.getAssetCacheKey(asset.id))
            );
            activeKeys.add(MANIFEST_CACHE_KEY);
            try {
                const keys = await gm.list();
                const staleKeys = keys.filter(key =>
                    typeof key === "string" &&
                    key.startsWith(ASSET_CACHE_PREFIX) &&
                    !activeKeys.has(key)
                );
                await Promise.all(staleKeys.map(key => gm.delete(key)));
            } catch (error) {
                console.warn("[AIH AssetManager] Cache cleanup failed:", error);
            }
        }

        async loadAssets() {
            const assets = this.manifest.Assets.filter(asset => asset.groupEnabled !== false);
            const concurrency = Math.max(
                1,
                Math.min(32, Number(this.manifest.MaxConcurrency) || 16)
            );

            this.stats.total = assets.length;
            let nextIndex = 0;
            const failures = [];

            const worker = async () => {
                while (true) {
                    const index = nextIndex++;
                    if (index >= assets.length) return;

                    const asset = assets[index];
                    try {
                        await this.downloadAsset(asset, asset.effectiveForceLoad === true);
                    } catch (error) {
                        failures.push({
                            id: asset.id,
                            error: error.message
                        });
                    }
                }
            };

            await Promise.all(
                Array.from(
                    { length: Math.min(concurrency, assets.length) },
                    () => worker()
                )
            );

            if (failures.length) {
                throw new Error(
                    "Required project assets failed: " +
                    failures.map(item => item.id).join(", ")
                );
            }
        }

        initialize() {
            if (this.initializePromise) return this.initializePromise;

            this.initializePromise = (async () => {
                if (!gm.request) {
                    throw new Error(
                        "AssetManager requires GM_getValue, GM_setValue and GM_xmlhttpRequest."
                    );
                }

                this.manifest = await this.loadManifest();
                // fetchManifestFromServer validates in an isolated temporary map.
                // Rebuild the active Asset ID indexes before downloading and exposing assets.
                this.validateManifest(this.manifest);
                await this.cleanupRemovedAssets();
                await this.loadAssets();
                this.initialized = true;

                console.info("[AIH AssetManager] Ready.", this.getStatus());
                return this;
            })().catch(error => {
                this.initializePromise = null;
                this.initialized = false;
                throw error;
            });

            return this.initializePromise;
        }

        handleRequest(details) {
            if (!this.initialized || !details || typeof details.url !== "string") {
                return false;
            }

            let url;
            try {
                url = new URL(details.url);
            } catch {
                return false;
            }

            const base = new URL(BASE_URL);
            if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) {
                return false;
            }

            const path = decodeURIComponent(
                url.pathname.slice(base.pathname.length)
            );
            const definition = this.manifest?.Assets?.find(item => item.path === path);
            const content = definition
                ? (details.responseType === "arraybuffer"
                    ? this.getBinaryById(definition.id)
                    : this.getTextById(definition.id))
                : null;

            const respond = () => {
                if (typeof details.onload !== "function") return;

                if (content === null) {
                    details.onload({
                        status: 404,
                        statusText: "Not Found",
                        responseText: "",
                        response: null,
                        finalUrl: details.url
                    });
                    return;
                }

                const response = content;

                details.onload({
                    status: 200,
                    statusText: "OK",
                    responseText: isArrayBuffer ? "" : content,
                    response,
                    finalUrl: details.url,
                    readyState: 4
                });
            };

            Promise.resolve().then(respond);
            return { abort() {} };
        }

        async getVersionReport() {
            if (!this.manifest) throw new Error("AssetManager manifest is unavailable.");

            // Always compare against a freshly fetched server manifest. Do not
            // silently fall back to the GM manifest cache during an explicit check.
            const serverManifest = await this.fetchManifestFromServer();
            const checkedAt = Date.now();
            const assets = await Promise.all(serverManifest.Assets.map(async asset => {
                const cached = await this.readCache(this.getAssetCacheKey(asset.id));
                return {
                    id: asset.id,
                    path: asset.path || asset.url || asset.id,
                    server: asset.version,
                    local: typeof cached?.version === "string" ? cached.version : null
                };
            }));
            return {
                Version: serverManifest.Version,
                ForceLoad: serverManifest.ForceLoad === true,
                Groups: Object.fromEntries(
                    Object.entries(serverManifest.Groups || {}).map(([id, group]) => [
                        id,
                        {
                            enabled: group.enabled !== false,
                            forceLoad: typeof group.forceLoad === "boolean"
                                ? group.forceLoad
                                : serverManifest.ForceLoad === true,
                            assetCount: group.Assets.length
                        }
                    ])
                ),
                CheckedAt: checkedAt,
                Assets: assets
            };
        }

        getStatus() {
            return {
                version: this.version,
                manifestVersion: this.manifest ? this.manifest.Version : null,
                forceLoad: this.manifest ? this.manifest.ForceLoad === true : null,
                initialized: this.initialized,
                ...this.stats
            };
        }
    }

    root.AnonymousInspectorAssetManager = new AssetManager();
})(globalThis);
