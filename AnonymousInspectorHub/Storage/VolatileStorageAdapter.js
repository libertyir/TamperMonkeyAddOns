(function (root) {
    "use strict";

    const StorageAdapter = root.AnonymousInspectorStorageAdapter;

    if (typeof StorageAdapter !== "function") {
        throw new Error("StorageAdapter must be loaded before VolatileStorageAdapter.");
    }

    class VolatileStorageAdapter extends StorageAdapter {
        constructor() {
            super({ name: "volatile" });
            this.storeNames = ["websites", "results", "metadata", "executions"];
            this.stores = new Map();
            for (const name of this.storeNames) this.stores.set(name, new Map());
        }

        async initialize() {
            if (this.initialized && !this.destroyed) return this;
            this.destroyed = false;
            this.initialized = true;
            return this;
        }

        validateStore(name) {
            if (!this.storeNames.includes(name)) throw new Error("Unknown volatile store: " + name);
            return name;
        }

        async get(store, key) {
            this.ensureInitialized();
            this.validateStore(store);
            this.validateKey(key);
            return this.stores.get(store).get(String(key));
        }

        async put(store, key, value) {
            this.ensureInitialized();
            this.validateStore(store);
            this.validateKey(key);
            if (value === undefined) throw new Error("Cannot store undefined values.");
            this.stores.get(store).set(String(key), value);
            return key;
        }

        async delete(store, key) {
            this.ensureInitialized();
            this.validateStore(store);
            this.validateKey(key);
            return this.stores.get(store).delete(String(key));
        }

        async getAll(store) {
            this.ensureInitialized();
            this.validateStore(store);
            return [...this.stores.get(store).values()];
        }

        async clear(store) {
            this.ensureInitialized();
            this.validateStore(store);
            this.stores.get(store).clear();
            return true;
        }

        async getDatabaseInfo() {
            this.ensureInitialized();
            const counts = {};
            for (const name of this.storeNames) counts[name] = this.stores.get(name).size;
            return { name: "AIH Runtime Memory", type: "Volatile Memory (no persistence)", stores: counts };
        }

        async destroy() {
            for (const store of this.stores.values()) store.clear();
            this.initialized = false;
            this.destroyed = true;
        }
    }

    root.AnonymousInspectorVolatileStorageAdapter = VolatileStorageAdapter;
})(globalThis);
