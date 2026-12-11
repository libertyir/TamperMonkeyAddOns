(function(Framework){
    "use strict";
    const ns = globalThis.AnonymousInspectorSensitiveData = globalThis.AnonymousInspectorSensitiveData || {};
    ns.detectors = ns.detectors || new Map();

    const URL_SETTING = /^\s*url\s*=\s*(.*?)\s*$/i;

    function parseRemoteUrl(raw) {
        let value = String(raw || "").trim();
        value = value.replace(/\s+(?:#|;).*$/, "").trim();
        value = value.replace(/^["']|["']$/g, "");
        if (!value || value.length < 8 || value.length > 2048) return "";
        if (/^https?:\/\/[^/\s]+\/\S+$/i.test(value)) return value;
        if (/^(?:ssh|git):\/\/[^/\s]+\/\S+$/i.test(value)) return value;
        if (/^git@[^:\s]+:\S+$/i.test(value)) return value;
        return "";
    }

    class Detector {
        detect(content, emit) {
            if (typeof content !== "string" || !content) return;

            let inRemoteSection = false;
            let offset = 0;
            const lines = content.split(/\r?\n/);

            for (const line of lines) {
                const section = line.match(/^\s*\[([^\]]+)\]\s*(?:[#;].*)?$/);
                if (section) {
                    inRemoteSection = /^\s*remote\s+"[^"]+"\s*$/i.test(section[1]);
                    offset += line.length + 1;
                    continue;
                }

                if (inRemoteSection) {
                    const setting = line.match(URL_SETTING);
                    if (setting) {
                        const value = parseRemoteUrl(setting[1]);
                        if (value) {
                            const valueOffset = offset + line.indexOf(setting[1]);
                            emit("GitUrl", "Git Repositories", "high", value, valueOffset, value.length);
                        }
                    }
                }
                offset += line.length + 1;
            }
        }
    }

    ns.detectors.set("git-url", new Detector());
    Framework.registerProvider("SensitiveData_GitUrl", Detector);
})(Framework);
