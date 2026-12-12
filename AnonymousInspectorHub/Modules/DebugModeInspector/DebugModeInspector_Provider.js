(function (Framework) {
    "use strict";

    class DebugModeInspector_Provider extends Framework.BaseProvider {
        static moduleId = "DebugModeInspector";

        normalizeSite(value = location.hostname) {
            return String(value || "").trim().toLowerCase().replace(/\.$/, "");
        }

        sanitizeFinding(finding) {
            const sanitized = { ...finding };

            for (const key of [
                "body",
                "content",
                "rawContent",
                "responseBody",
                "pageContent",
                "html",
                "requestHistory",
                "resourceData",
                "responseText",
                "headers"
            ]) {
                delete sanitized[key];
            }

            sanitized.site = this.normalizeSite();
            return sanitized;
        }

        async getFindings(context = {}) {
            if (typeof Framework.Data?.Findings?.getAll !== "function") {
                throw Error("Framework.Data.Findings.getAll unavailable");
            }

            const site = this.normalizeSite(
                context.site || context.hostname || location.hostname
            );
            const rows = await Framework.Data.Findings.getAll();
            const findings = [];

            for (const row of rows || []) {
                if (
                    row?.ModuleId !== DebugModeInspector_Provider.moduleId ||
                    this.normalizeSite(row.Site) !== site ||
                    !row.Payload ||
                    typeof row.Payload !== "object"
                ) {
                    continue;
                }

                const finding = this.sanitizeFinding(row.Payload);
                finding.id = row.Id || finding.id || null;
                finding.site = site;
                finding.url = finding.url || row.Url || null;
                finding.type = finding.type || row.Type || "debug-observation";
                finding.observedAt = finding.observedAt || row.FoundAt || null;

                findings.push(finding);
            }

            findings.sort((a, b) =>
                String(b.observedAt || "").localeCompare(String(a.observedAt || ""))
            );

            return findings;
        }

        async getResult(context = {}) {
            const findings = await this.getFindings(context);

            return {
                available: true,
                site: this.normalizeSite(
                    context.site || context.hostname || location.hostname
                ),
                totalFindings: findings.length,
                scannedAt: findings.reduce(
                    (latest, finding) =>
                        !latest || String(finding.observedAt || "") > latest
                            ? String(finding.observedAt || "")
                            : latest,
                    null
                ),
                findings
            };
        }

        async saveFinding(finding) {
            if (!finding || typeof finding !== "object") {
                throw Error("Invalid finding");
            }

            if (typeof Framework.Data?.Findings?.save !== "function") {
                throw Error("Framework.Data.Findings.save unavailable");
            }

            const id = String(finding.id || "");
            if (!id) {
                throw Error("Finding ID required");
            }

            const record = {
                Id: id,
                Site: this.normalizeSite(),
                ModuleId: DebugModeInspector_Provider.moduleId,
                Url: finding.url || location.href,
                Type: finding.type || "debug-observation",
                FoundAt: finding.observedAt || new Date().toISOString(),
                Payload: this.sanitizeFinding(finding)
            };

            await Framework.Data.Findings.save(record, id);

            if (
                typeof Framework.Data.Findings.get === "function" &&
                !await Framework.Data.Findings.get(id)
            ) {
                throw Error("Finding not readable after save: " + id);
            }

            return record;
        }

        async clearSite(context = {}) {
            if (
                typeof Framework.Data?.Findings?.getAll !== "function" ||
                typeof Framework.Data.Findings.delete !== "function"
            ) {
                throw Error("Findings read/delete APIs unavailable");
            }

            const site = this.normalizeSite(
                context.site || context.hostname || location.hostname
            );
            const rows = await Framework.Data.Findings.getAll();
            let deleted = 0;

            for (const row of rows || []) {
                if (
                    row?.ModuleId !== DebugModeInspector_Provider.moduleId ||
                    this.normalizeSite(row.Site) !== site
                ) {
                    continue;
                }

                const key = row.Id || row.Key;
                if (key !== undefined && key !== null) {
                    await Framework.Data.Findings.delete(key);
                    deleted++;
                }
            }

            return { site, deleted };
        }

        async shouldScan() {
            return true;
        }

        async getStatus(context = {}) {
            const result = await this.getResult(context);

            return {
                available: true,
                site: result.site,
                totalFindings: result.totalFindings,
                scannedAt: result.scannedAt
            };
        }
    }

    Framework.registerProvider(
        "DebugModeInspector_Provider",
        DebugModeInspector_Provider
    );
})(Framework);
