(function () {
    "use strict";
    const namespace = globalThis.AnonymousInspectorDebugMode;
    if (!namespace) throw new Error("DebugModeInspector namespace is not initialized.");

    class ResponseBaseline {
        hash(value) {
            let hash = 2166136261;
            for (let i = 0; i < value.length; i++) {
                hash ^= value.charCodeAt(i);
                hash = Math.imul(hash, 16777619);
            }
            return (hash >>> 0).toString(16);
        }

        normalizeBody(body, nonce) {
            let value = String(body || "");
            if (nonce) value = value.split(nonce).join("[nonce]");
            value = value.replace(/\/\.aih-probe-\[nonce\](?:\.[a-z0-9]+)?/gi, "/.aih-probe-[nonce]");
            value = value.replace(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/gi, "[guid]");
            value = value.replace(/\b\d{10,13}\b/g, "[timestamp]");
            value = value.replace(/(csrf|xsrf)[-_ ]?(token)?["'\s:=]+[a-z0-9._-]{12,}/gi, "$1=[token]");
            return value.replace(/\s+/g, " ").trim().slice(0, 100000);
        }

        fingerprint(response, nonce) {
            const body = this.normalizeBody(response?.body, nonce);
            const contentType = String(
                response?.contentType ||
                response?.headers?.["content-type"] ||
                ""
            ).split(";")[0].trim().toLowerCase();

            return {
                status: Number(response?.status) || 0,
                contentType,
                bodyLength: body.length,
                bodyHash: this.hash(body)
            };
        }

        compare(baseline, candidate, nonce) {
            const left = this.fingerprint(baseline, nonce);
            const right = this.fingerprint(candidate, nonce);
            const sizeDelta = Math.abs(left.bodyLength - right.bodyLength) /
                Math.max(1, left.bodyLength, right.bodyLength);
            const statusChanged = left.status !== right.status;
            const contentTypeChanged = left.contentType !== right.contentType;
            const bodyChanged = left.bodyHash !== right.bodyHash;
            const materiallyDifferent = statusChanged ||
                contentTypeChanged ||
                sizeDelta >= 0.25 ||
                (bodyChanged && sizeDelta >= 0.12);

            return {
                different: materiallyDifferent,
                statusChanged,
                contentTypeChanged,
                bodyChanged,
                sizeDelta: Number(sizeDelta.toFixed(3)),
                baseline: left,
                candidate: right
            };
        }
    }

    namespace.ResponseBaseline = ResponseBaseline;
})();