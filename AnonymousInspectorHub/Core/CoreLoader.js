(function (root) {
    "use strict";

    class CoreLoader {
        constructor(options = {}) {
            if (!options.assetManager || typeof options.assetManager.getTextById !== "function") {
                throw new Error("CoreLoader requires AssetManager.");
            }
            if (typeof options.getStorageAdapterDefinition !== "function") {
                throw new Error("CoreLoader requires a storage adapter definition provider.");
            }
            this.assetManager = options.assetManager;
            this.getStorageAdapterDefinition = options.getStorageAdapterDefinition;
            this.loadedAssets = [];
            this.loading = false;
            this.loaded = false;
        }

        getAssetIds() {
            const ids = [
                "Core_Application",
                "Core_Framework",
                "Core_ModuleManager",
                "Core_ViewerRegistry",
                "Core_ViewerHost",
                "Core_SettingsManager",
                "Core_SiteManager",
                "Core_CryptoManager",
                "Core_StorageManager",
                "Core_RestSyncAdapter",
                "Core_SyncManager",
                "Core_SiteIntelligence_ResourceRepository",
                "Core_SiteIntelligence_ResourceScanner",
                "Core_SiteIntelligence_SiteStructureManager",
                "Core_SiteIntelligence_SiteIntelligenceService",
                "Core_SiteIntelligence_SiteIntelligenceDialog",
                "Storage_StorageAdapter",
                "Core_UIManager"
            ];
            const adapter = this.getStorageAdapterDefinition();
            if (!adapter || typeof adapter.assetId !== "string") {
                throw new Error("Invalid storage adapter asset definition.");
            }
            ids.push(adapter.assetId);
            return { ids, adapter };
        }

        getRequiredComponents(adapter) {
            return [
                "AnonymousInspectorApplication",
                "AnonymousInspectorFrameworkFactory",
                "AnonymousInspectorModuleManager",
                "AnonymousInspectorViewerRegistry",
                "AnonymousInspectorViewerHost",
                "AnonymousInspectorSettingsManager",
                "AnonymousInspectorSiteManager",
                "AnonymousInspectorCryptoManager",
                "AnonymousInspectorStorageManager",
                "AnonymousInspectorRestSyncAdapter",
                "AnonymousInspectorSyncManager",
                "AnonymousInspectorStorageAdapter",
                adapter.className,
                "AnonymousInspectorUIManager",
                "AnonymousInspectorResourceRepository",
                "AnonymousInspectorResourceScanner",
                "AnonymousInspectorSiteStructureManager",
                "AnonymousInspectorSiteIntelligenceService",
                "AnonymousInspectorSiteIntelligenceDialog"
            ];
        }

        async loadAsset(assetId) {
            const source = this.assetManager.getTextById(assetId);
            if (typeof source !== "string" || !source.trim()) {
                throw new Error("Required core asset is not cached: " + assetId);
            }
            try {
                new Function(source + "\n//# sourceURL=asset://" + assetId)();
            } catch (error) {
                throw new Error("Failed to execute core asset " + assetId + ": " + error.message);
            }
            this.loadedAssets.push(assetId);
        }

        validateComponents(adapter) {
            const missing = this.getRequiredComponents(adapter).filter(name => typeof root[name] !== "function");
            if (missing.length) throw new Error("Core components not loaded: " + missing.join(", "));
        }

        async load() {
            if (this.loaded) return this.getStatus();
            if (this.loading) throw new Error("CoreLoader is already loading.");
            this.loading = true;
            this.loadedAssets = [];
            try {
                const { ids, adapter } = this.getAssetIds();
                for (const id of ids) await this.loadAsset(id);
                this.validateComponents(adapter);
                this.loaded = true;
                return this.getStatus();
            } finally {
                this.loading = false;
            }
        }

        getStatus() {
            return { loaded: this.loaded, loading: this.loading, loadedAssets: [...this.loadedAssets], totalAssets: this.loadedAssets.length };
        }
    }

    root.AnonymousInspectorCoreLoader = CoreLoader;
})(globalThis);
