(function(Framework){"use strict";
const ns=globalThis.AnonymousInspectorSensitiveData=globalThis.AnonymousInspectorSensitiveData||{};ns.blockchainDetectors=ns.blockchainDetectors||new Map();
function detect(s,emit){let m;
 // Raw TON address: workchain:256-bit account id.
 const rawAddr=/(?<![a-z0-9])(-?1|0):([a-f0-9]{64})(?![a-f0-9])/gi;
 while((m=rawAddr.exec(s)))emit("TON Raw Address","TON Addresses","high",m[0],m.index,m[0].length);
 // User-friendly bounceable/non-bounceable and test-only addresses (base64/base64url).
 const friendly=/(?<![A-Za-z0-9_-])((?:EQ|UQ|kQ|0Q|Ef|Uf|kf|0f)[A-Za-z0-9_-]{46})(?![A-Za-z0-9_-])/g;
 while((m=friendly.exec(s)))emit("TON Friendly Address","TON Addresses","high",m[1],m.index+m[0].indexOf(m[1]),m[1].length);
 // TON wallets use Ed25519; label/context is needed to avoid treating arbitrary 32-byte values as keys.
 const pub=/(?<![a-f0-9x])(?:0x)?([a-f0-9]{64})(?![a-f0-9])/gi;
 while((m=pub.exec(s))){const ctx=s.slice(Math.max(0,m.index-180),m.index).toLowerCase();if(/ton|toncoin|tonkeeper|toncenter/.test(ctx)&&/(?:public[_ -]?key|pubkey|ed25519[_ -]?public)/.test(ctx)&&ctx.lastIndexOf("public")>ctx.lastIndexOf("private"))emit("TON Ed25519 Public Key","TON Keys","high",m[1],m.index,m[1].length);}
 const priv=/(?<![a-f0-9x])(?:0x)?([a-f0-9]{64}|[a-f0-9]{128})(?![a-f0-9])/gi;
 while((m=priv.exec(s))){const ctx=s.slice(Math.max(0,m.index-180),m.index).toLowerCase();if(/ton|toncoin|tonkeeper|toncenter/.test(ctx)&&/(?:private|secret|seed)/.test(ctx)&&ctx.lastIndexOf("private")>ctx.lastIndexOf("public"))emit("TON Ed25519 Private Key / Seed","TON Private Keys","critical",m[1],m.index+m[0].indexOf(m[1]),m[1].length);}
}
class Detector{detect(s,emit){detect(s,emit);}}
ns.blockchainDetectors.set("ton",new Detector());Framework.registerProvider("SensitiveData_Blockchain_TON",Detector);
})(Framework);