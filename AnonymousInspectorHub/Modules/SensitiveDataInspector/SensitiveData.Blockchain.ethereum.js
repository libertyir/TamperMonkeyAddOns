(function (Framework) {
    "use strict";

    const ns = globalThis.AnonymousInspectorSensitiveData =
        globalThis.AnonymousInspectorSensitiveData || {};
    ns.blockchainDetectors = ns.blockchainDetectors || new Map();

    const ORDER = BigInt("0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141");
    const validPrivateKey = value => {
        try {
            const number = BigInt("0x" + value.replace(/^0x/i, ""));
            return number > 0n && number < ORDER;
        } catch {
            return false;
        }
    };

    function detect(source, emit) {
        let match;
        const labeledOffsets = new Set();

        const labeled = /\b(?:private[_ -]?key|secret[_ -]?key|wallet[_ -]?key|ethereum[_ -]?key|signing[_ -]?key)\b\s*[:=]\s*["']?((?:0x)?[a-f0-9]{64})/gi;
        while ((match = labeled.exec(source))) {
            const context = source.slice(Math.max(0, match.index - 180), match.index).toLowerCase();
            if (validPrivateKey(match[1]) && /(?:ethereum|\beth\b|web3|ethers|metamask|evm)/.test(context)) {
                const offset = match.index + match[0].lastIndexOf(match[1]);
                labeledOffsets.add(offset);
                emit("Ethereum Private Key", "Blockchain Secrets", "critical", match[1], offset, match[1].length);
            }
        }

        const bare = /(?<![a-f0-9x])(?:0x)?[a-f0-9]{64}(?![a-f0-9])/gi;
        while ((match = bare.exec(source))) {
            if (labeledOffsets.has(match.index)) continue;
            const context = source.slice(Math.max(0, match.index - 180), match.index).toLowerCase();
            if (validPrivateKey(match[0]) && /(?:ethereum|\beth\b|web3|ethers|metamask|evm)/.test(context)) {
                emit("Ethereum Private Key (contextual)", "Blockchain Secrets", "high", match[0], match.index, match[0].length);
            }
        }

        const publicKey = /(?<![a-f0-9x])(?:0x)?(04[a-f0-9]{128}|(?:02|03)[a-f0-9]{64})(?![a-f0-9])/gi;
        while ((match = publicKey.exec(source))) {
            const context = source.slice(Math.max(0, match.index - 180), match.index + match[0].length + 80).toLowerCase();
            if (/(?:ethereum|\beth\b|web3|ethers|metamask|evm)/.test(context) &&
                /(?:public[_ -]?key|pubkey|ecdh|ecdsa)/.test(context)) {
                emit("Ethereum / secp256k1 Public Key", "Blockchain Keys", "high", match[0], match.index, match[0].length);
            }
        }

        // An Ethereum address is a public identifier, not a public key.
        // Do not require a nearby label: minified bundles commonly store
        // addresses in arrays, constants, and constructor arguments.
        const address = /(?<![a-f0-9])0x[a-f0-9]{40}(?![a-f0-9])/gi;
        while ((match = address.exec(source))) {
            const context = source.slice(
                Math.max(0, match.index - 100),
                Math.min(source.length, match.index + match[0].length + 100)
            ).toLowerCase();
            const labeledContext = /contract|token|wallet|owner|recipient|sender|treasury|address|ethereum|\beth\b|ethers|web3|metamask|evm/.test(context);
            emit(
                "Ethereum Address",
                "Blockchain Identifiers",
                labeledContext ? "high" : "medium",
                match[0],
                match.index,
                match[0].length
            );
        }
    }

    class Detector {
        detect(source, emit, context) {
            detect(source, emit, context);
        }
    }

    ns.blockchainDetectors.set("ethereum", new Detector());
    Framework.registerProvider("SensitiveData_Blockchain_Ethereum", Detector);
})(Framework);
