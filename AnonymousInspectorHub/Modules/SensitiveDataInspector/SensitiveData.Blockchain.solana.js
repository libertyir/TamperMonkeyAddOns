(function (Framework) {
    "use strict";

    const ns = globalThis.AnonymousInspectorSensitiveData =
        globalThis.AnonymousInspectorSensitiveData || {};
    ns.blockchainDetectors = ns.blockchainDetectors || new Map();

    const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

    function isSolanaPublicKey(value) {
        if (typeof value !== "string" || value.length < 32 || value.length > 44) return false;
        let number = 0n;
        for (const character of value) {
            const digit = BASE58.indexOf(character);
            if (digit < 0) return false;
            number = number * 58n + BigInt(digit);
        }

        let byteLength = 0;
        while (number > 0n) {
            number >>= 8n;
            byteLength++;
        }
        let leadingZeroBytes = 0;
        while (leadingZeroBytes < value.length && value[leadingZeroBytes] === "1") {
            leadingZeroBytes++;
        }
        return byteLength + leadingZeroBytes === 32;
    }

    function detect(source, emit) {
        const expression = /(?<![1-9A-HJ-NP-Za-km-z])([1-9A-HJ-NP-Za-km-z]{32,44})(?![1-9A-HJ-NP-Za-km-z])/g;
        let match;

        while ((match = expression.exec(source))) {
            const context = source.slice(
                Math.max(0, match.index - 180),
                Math.min(source.length, match.index + match[0].length + 100)
            );
            if (!isSolanaPublicKey(match[1])) continue;

            // Require Solana/public-key context to avoid reporting arbitrary
            // Base58 strings. This includes minified web3.js bundles.
            if (!/(?:solana|public[_ -]?key|pubkey|programId|tokenAccount|associatedToken|wallet|owner|mint|toBase58|PublicKey)/i.test(context)) {
                continue;
            }

            emit(
                "Solana Public Key / Address",
                "Blockchain Identifiers",
                "high",
                match[1],
                match.index,
                match[1].length
            );
        }
    }

    class Detector {
        detect(source, emit, context) {
            detect(source, emit, context);
        }
    }

    ns.blockchainDetectors.set("solana", new Detector());
    Framework.registerProvider("SensitiveData_Blockchain_Solana", Detector);
})(Framework);
