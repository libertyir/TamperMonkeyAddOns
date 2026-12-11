(function(Framework){"use strict";
const ns=globalThis.AnonymousInspectorSensitiveData=globalThis.AnonymousInspectorSensitiveData||{};ns.detectors=ns.detectors||new Map();
function detect(s,emit){let m;
 // Dogecoin mainnet P2PKH (D...) and P2SH (A...); testnet P2PKH/P2SH (n.../2...).
 const addr=/(?<![1-9A-HJ-NP-Za-km-z])([DA n2][1-9A-HJ-NP-Za-km-z]{25,34})(?![1-9A-HJ-NP-Za-km-z])/g;
 while((m=addr.exec(s))){const v=m[1];if(v[0]===" ")continue;const kind=v[0]==="D"||v[0]==="n"?"P2PKH":"P2SH";emit("Dogecoin "+kind+" Address","Dogecoin Addresses","high",v,m.index+m[0].indexOf(v),v.length);}
 // Dogecoin WIF: uncompressed 6..., compressed Q..., testnet 9...
 const wif=/(?<![1-9A-HJ-NP-Za-km-z])([6Q9][1-9A-HJ-NP-Za-km-z]{50,51})(?![1-9A-HJ-NP-Za-km-z])/g;
 while((m=wif.exec(s)))emit("Dogecoin WIF Private Key","Dogecoin Private Keys","critical",m[1],m.index+m[0].indexOf(m[1]),m[1].length);
 const pub=/(?<![a-f0-9])((?:02|03)[a-f0-9]{64}|04[a-f0-9]{128})(?![a-f0-9])/gi;
 while((m=pub.exec(s))){const ctx=s.slice(Math.max(0,m.index-180),m.index+40).toLowerCase();if(/dogecoin|doge|public[_ -]?key|pubkey|secp256k1/.test(ctx))emit("Dogecoin SEC Public Key","Dogecoin Keys","high",m[1],m.index+m[0].indexOf(m[1]),m[1].length);}
 const raw=/(?<![a-f0-9])(?:0x)?([a-f0-9]{64})(?![a-f0-9])/gi;
 while((m=raw.exec(s))){const ctx=s.slice(Math.max(0,m.index-160),m.index).toLowerCase();if(/dogecoin|doge|private[_ -]?key|wallet|signer|secp256k1/.test(ctx))emit("Dogecoin Raw Private Key (contextual)","Dogecoin Private Keys","high",m[0],m.index,m[0].length);}
}
class Detector{detect(s,emit){detect(s,emit);}}
ns.detectors.set("dogecoin",new Detector());Framework.registerProvider("SensitiveData_Blockchain_Dogecoin",Detector);
})(Framework);