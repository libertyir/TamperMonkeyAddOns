(function (root) {
    "use strict";

    // The repository is the sole owner of resource records.
    // This class provides query and on-demand tree projection only.
    class SiteStructureManager {
        constructor(options = {}) {
            if (!options.repository) throw new Error("SiteStructureManager requires ResourceRepository.");
            this.repository = options.repository;
            this.origin = null;
            this.initialized = false;
            this.lastRefreshAt = null;
        }

        initialize(options = {}) {
            if (this.initialized) return this;
            const origin = options.origin || this.repository.origin;
            if (!origin) throw new Error("SiteStructureManager requires a valid origin.");
            this.origin = new URL(origin).origin;
            if (this.origin !== this.repository.origin) throw new Error("SiteStructureManager origin does not match ResourceRepository.");
            this.initialized = true;
            this.lastRefreshAt = new Date().toISOString();
            return this;
        }

        ensureInitialized() {
            if (!this.initialized) throw new Error("SiteStructureManager has not been initialized.");
        }

        normalizeUrl(value) {
            this.ensureInitialized();
            const normalized = this.repository.normalizeUrl(value);
            this.repository.validateOrigin(normalized);
            return normalized;
        }

        getPathParts(pathname) {
            return String(pathname || "/").split("/").filter(Boolean);
        }

        getParentPath(pathname) {
            if (!pathname || pathname === "/") return null;
            const normalized = pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
            const index = normalized.lastIndexOf("/");
            return index <= 0 ? "/" : normalized.slice(0, index + 1);
        }

        async registerResource(url, options = {}) {
            this.ensureInitialized();
            const normalized = this.normalizeUrl(url);
            if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Invalid resource registration options.");
            const source = typeof options.source === "string" && options.source.trim() ? options.source.trim() : null;
            const tags = Array.isArray(options.tags) ? options.tags.filter(tag => typeof tag === "string" && tag.trim()) : [];
            const record = await this.repository.registerDiscovery(normalized, {
                source, tags, metadata: options.metadata || {}
            });
            return record;
        }

        async registerResources(resources, options = {}) {
            this.ensureInitialized();
            if (!Array.isArray(resources)) throw new Error("Resources must be an array.");
            if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Invalid resource registration options.");

            const unique = new Map();
            for (const item of resources) {
                const value = typeof item === "string" ? item : item?.url;
                if (typeof value !== "string") continue;
                const normalized = this.normalizeUrl(value);
                const incoming = item && typeof item === "object" ? item : {};
                const previous = unique.get(normalized) || {};
                unique.set(normalized, { ...previous, ...incoming, url: normalized });
            }

            const results = [];
            for (const item of unique.values()) {
                const itemOptions = { ...options, ...item };
                const source = typeof itemOptions.source === "string" && itemOptions.source.trim() ? itemOptions.source.trim() : null;
                results.push(await this.repository.registerDiscovery(item.url, {
                    source,
                    tags: Array.isArray(itemOptions.tags) ? itemOptions.tags : [],
                    metadata: itemOptions.metadata || {}
                }));
            }
            return results;
        }

        // Refresh updates metadata only. It never copies records or builds a tree.
        async refresh() {
            this.ensureInitialized();
            this.lastRefreshAt = new Date().toISOString();
            return this.getStructure();
        }

        createNode(name, path, type = "directory") {
            return { name, path, type, resources: [], children: [] };
        }

        async buildTree() {
            this.ensureInitialized();
            const records = await this.repository.getStructureRecords();
            const rootNode = this.createNode(this.origin, "/", "directory");
            const nodeIndex = new Map([["/", rootNode]]);

            records.sort((a, b) => a.url.localeCompare(b.url));
            for (const record of records) {
                let parsed;
                try { parsed = new URL(record.url); } catch { continue; }
                const parts = this.getPathParts(parsed.pathname);
                if (!parts.length) {
                    rootNode.resources.push(record);
                    continue;
                }

                let current = rootNode;
                let path = "/";
                for (let i = 0; i < parts.length; i++) {
                    const part = parts[i];
                    path += part;
                    const last = i === parts.length - 1;
                    const directory = !last || parsed.pathname.endsWith("/");
                    let node = nodeIndex.get(path);
                    if (!node) {
                        node = this.createNode(part, path, directory ? "directory" : "resource");
                        nodeIndex.set(path, node);
                        current.children.push(node);
                    } else if (directory) {
                        node.type = "directory";
                    }
                    current = node;
                    if (!last) path += "/";
                }
                current.resources.push(record);
            }
            this.sortTree(rootNode);
            return rootNode;
        }

        sortTree(node) {
            node.children.sort((a, b) => a.name.localeCompare(b.name));
            node.resources.sort((a, b) => a.url.localeCompare(b.url));
            for (const child of node.children) this.sortTree(child);
        }

        findNodeInTree(rootNode, pathname) {
            let normalized = pathname || "/";
            if (!normalized.startsWith("/")) normalized = "/" + normalized;
            let current = rootNode;
            for (const part of this.getPathParts(normalized)) {
                current = current.children.find(child => child.name === part);
                if (!current) return null;
            }
            return current;
        }

        async getStructure() {
            this.ensureInitialized();
            // The caller owns this one-shot projection; the manager retains no tree.
            return this.buildTree();
        }

        async findNode(pathname) {
            const tree = await this.buildTree();
            return this.findNodeInTree(tree, pathname);
        }

        async getNode(url) {
            const normalized = this.normalizeUrl(url);
            return this.findNode(new URL(normalized).pathname);
        }

        async getChildren(url = "/") {
            const pathname = url === "/" ? "/" : new URL(this.normalizeUrl(url)).pathname;
            const node = await this.findNode(pathname);
            return node ? node.children : [];
        }

        async getParent(url) {
            const parsed = new URL(this.normalizeUrl(url));
            const parentPath = this.getParentPath(parsed.pathname);
            return parentPath ? this.findNode(parentPath) : null;
        }

        async getAncestors(url) {
            const parsed = new URL(this.normalizeUrl(url));
            const parts = this.getPathParts(parsed.pathname);
            const tree = await this.buildTree();
            const result = [];
            let currentPath = "/";
            for (const part of parts) {
                const node = this.findNodeInTree(tree, currentPath);
                if (node) result.push(node);
                currentPath += part + "/";
            }
            return result;
        }

        async getResource(url) {
            this.ensureInitialized();
            return this.repository.get(url);
        }

        async getAllResources() {
            this.ensureInitialized();
            return this.repository.getAll();
        }

        async findResources(predicate) {
            this.ensureInitialized();
            if (typeof predicate !== "function") throw new Error("Resource predicate must be a function.");
            return (await this.repository.getAll()).filter(predicate);
        }

        async getResourcesByStatus(status) {
            return this.findResources(record => record.status === status);
        }

        async getResourcesBySource(source) {
            return this.findResources(record => Array.isArray(record.sources) && record.sources.includes(source));
        }

        calculateStatistics(node) {
            if (!node) return { directories: 0, resources: 0, totalNodes: 0 };
            let directories = node.type === "directory" ? 1 : 0;
            let resources = node.resources.length;
            for (const child of node.children) {
                const stats = this.calculateStatistics(child);
                directories += stats.directories;
                resources += stats.resources;
            }
            return { directories, resources, totalNodes: directories + resources };
        }

        async getStatistics() {
            this.ensureInitialized();
            const tree = await this.buildTree();
            return { ...this.calculateStatistics(tree), lastRefreshAt: this.lastRefreshAt };
        }

        async getStatus() {
            this.ensureInitialized();
            return {
                initialized: this.initialized,
                origin: this.origin,
                resources: this.repository.getStatus().totalResources,
                statistics: await this.getStatistics(),
                lastRefreshAt: this.lastRefreshAt,
                retainedTree: false,
                retainedRecordCopies: false
            };
        }

        destroy() {
            this.origin = null;
            this.lastRefreshAt = null;
            this.initialized = false;
        }
    }

    root.AnonymousInspectorSiteStructureManager = SiteStructureManager;
})(globalThis);
