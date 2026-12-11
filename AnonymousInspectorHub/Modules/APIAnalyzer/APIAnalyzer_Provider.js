(function (Framework) {
    "use strict";

    class APIAnalyzerProvider extends Framework.BaseProvider {
        matchesResource(resource) {
            const rawUrl = typeof resource === "string"
                ? resource
                : resource?.url || resource?.path || "";
            if (!rawUrl) return false;
            try {
                const url = new URL(rawUrl, location.href);
                const host = url.hostname.toLowerCase();
                const current = location.hostname.toLowerCase();
                const labels = current.split(".").filter(Boolean);
                const suffixes = new Set(["co.uk","org.uk","gov.uk","ac.uk","com.au","net.au","org.au","co.nz","com.br","com.cn","com.sg","com.tr","co.in","co.jp","com.mx","co.za","com.tw","com.hk","com.my","com.ar"]);
                const root = labels.slice(-(suffixes.has(labels.slice(-2).join(".")) ? 3 : 2)).join(".");
                return ["http:", "https:"].includes(url.protocol) &&
                    (host === root || host.endsWith("." + root));
            } catch {
                return false;
            }
        }

        async getResult(context = {}) {
            let origin;
            try {
                origin = new URL(context.url || context.origin || location.href, location.href).origin;
            } catch {
                return null;
            }
            try {
                const saved = await Framework.Storage.getMetadata("api-analyzer-network:" + origin);
                if (!saved || saved.version !== 1 || saved.origin !== origin ||
                    !Array.isArray(saved.endpoints) || !saved.endpoints.length) return null;
                return {
                    origin,
                    capturedAt: saved.updatedAt || null,
                    endpoints: saved.endpoints,
                    records: Array.isArray(saved.records) ? saved.records : []
                };
            } catch (error) {
                console.warn("[API Analyzer] Cached result could not be restored:", error);
                return null;
            }
        }
    }

    Framework.registerProvider("APIAnalyzer_Provider", APIAnalyzerProvider);
})(Framework);
