(function(Framework){"use strict";
const ns=globalThis.AnonymousInspectorSensitiveData=globalThis.AnonymousInspectorSensitiveData||{};ns.detectors=ns.detectors||new Map();
function detect(s,emit){let m;
 const classic=/(?<![1-9A-HJ-NP-Za-km-z])(r[1-9A-HJ-NP-Za-km-z]{24,34})(?![1-9A-HJ-NP-Za-km-z])/g;
 while((m=classic.exec(s)))emit("XRP Classic Address","XRP Addresses","high",m[1],m.index+m[0].indexOf(m[1]),m[1].length);
 const xaddr=/(?<![A-Za-z0-9])(X[1-9A-HJ-NP-Za-km-z]{45,50})(?![A-Za-z0-9])/g;
 while((m=xaddr.exec(s)))emit("XRP X-Address","XRP Addresses","high",m[1],m.index+m[0].indexOf(m[1]),m[1].length);
 const seed=/(?<![1-9A-HJ-NP-Za-km-z])(s[1-9A-HJ-NP-Za-km-z]{27,30})(?![1-9A-HJ-NP-Za-km-z])/g;
 while((m=seed.exec(s)))emit("XRP Family Seed","XRP Private Keys","critical",m[1],m.index+m[0].indexOf(m[1]),m[1].length);
 const pub=/(?<![a-f0-9])((?:02|03)[a-f0-9]{64}|ED[a-f0-9]{64})(?![a-f0-9])/gi;
 while((m=pub.exec(s))){const ctx=s.slice(Math.max(0,m.index-180),m.index+40).toLowerCase();if(/ripple|xrpl|xrp|public[_ -]?key|pubkey|secp256k1|ed25519/.test(ctx))emit("XRP "+(m[1].slice(0,2).toLowerCase()==="ed"?"Ed25519":"secp256k1")+" Public Key","XRP Keys","high",m[1],m.index+m[0].indexOf(m[1]),m[1].length);}
 const raw=/(?<![a-f0-9])(?:0x)?([a-f0-9]{64})(?![a-f0-9])/gi;
 while((m=raw.exec(s))){const ctx=s.slice(Math.max(0,m.index-160),m.index).toLowerCase();if(/ripple|xrpl|xrp|private[_ -]?key|secret[_ -]?key|wallet|signer/.test(ctx))emit("XRP Raw Private Key","XRP Private Keys","critical",m[1],m.index+m[0].indexOf(m[1]),m[1].length);}
}
class Detector{detect(s,emit){detect(s,emit);}}
ns.detectors.set("ripple",new Detector());Framework.registerProvider("SensitiveData_Blockchain_Ripple",Detector);
})(Framework);