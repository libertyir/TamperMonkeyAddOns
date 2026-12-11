(function(Framework){"use strict";
const ns=globalThis.AnonymousInspectorSensitiveData=globalThis.AnonymousInspectorSensitiveData||{};ns.detectors=ns.detectors||new Map();
function detect(s,emit){let m;
 const addr=/(?<![1-9A-HJ-NP-Za-km-z])(T[1-9A-HJ-NP-Za-km-z]{33})(?![1-9A-HJ-NP-Za-km-z])/g;
 while((m=addr.exec(s)))emit("TRON Base58 Address","TRON Addresses","high",m[1],m.index+m[0].indexOf(m[1]),m[1].length);
 const hex=/(?<![a-f0-9])(41[a-f0-9]{40})(?![a-f0-9])/gi;
 while((m=hex.exec(s))){const ctx=s.slice(Math.max(0,m.index-100),m.index).toLowerCase();if(/tron|trx|contract|wallet|address|owner|token/.test(ctx))emit("TRON Hex Address","TRON Addresses","high",m[1],m.index,m[1].length);}
 const pub=/(?<![a-f0-9])((?:02|03)[a-f0-9]{64}|04[a-f0-9]{128})(?![a-f0-9])/gi;
 while((m=pub.exec(s))){const ctx=s.slice(Math.max(0,m.index-180),m.index+40).toLowerCase();if(/tron|trx|trc20|trc-20|secp256k1|public[_ -]?key|pubkey/.test(ctx))emit("TRON secp256k1 Public Key","TRON Keys","high",m[1],m.index,m[1].length);}
 const raw=/(?<![a-f0-9])(?:0x)?([a-f0-9]{64})(?![a-f0-9])/gi;
 while((m=raw.exec(s))){const ctx=s.slice(Math.max(0,m.index-160),m.index).toLowerCase();if(/tron|trx|trc20|trc-20|private[_ -]?key|wallet|signer/.test(ctx))emit("TRON Private Key","TRON Private Keys","critical",m[0],m.index,m[0].length);}
}
class Detector{detect(s,emit){detect(s,emit);}}
ns.detectors.set("tron",new Detector());Framework.registerProvider("SensitiveData_Blockchain_TRON",Detector);
})(Framework);