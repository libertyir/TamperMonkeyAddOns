(function(Framework){"use strict";
const ns=globalThis.AnonymousInspectorSensitiveData=globalThis.AnonymousInspectorSensitiveData||{};ns.detectors=ns.detectors||new Map();
function detect(s,emit){
 let m;
 // Bitcoin mainnet and testnet legacy Base58Check address families (P2PKH/P2SH).
 const legacy=/(?<![1-9A-HJ-NP-Za-km-z])([13mn2][1-9A-HJ-NP-Za-km-z]{25,34})(?![1-9A-HJ-NP-Za-km-z])/g;
 while((m=legacy.exec(s))){const v=m[1];const main=/^[13]/.test(v),test=/^[mn2]/.test(v);if((main&&v.length>=26&&v.length<=35)||(test&&v.length>=26&&v.length<=35))emit("Bitcoin "+(v[0]==="1"||v[0]==="m"||v[0]==="n"?"P2PKH":"P2SH")+" Address","Bitcoin Addresses","high",v,m.index+m[0].indexOf(v),v.length);}
 // Native SegWit: v0 bech32 (P2WPKH/P2WSH), v1+ bech32m (Taproot and future witness programs).
 const segwit=/(?<![a-zA-Z0-9])((?:bc1|tb1|bcrt1)[ac-hj-np-z02-9]{11,87})(?![a-zA-Z0-9])/gi;
 while((m=segwit.exec(s))){const v=m[1].toLowerCase();const kind=/^(?:bc1p|tb1p|bcrt1p)/.test(v)?"Taproot / P2TR":/^(?:bc1q|tb1q|bcrt1q)/.test(v)?"Native SegWit v0 / P2WPKH-P2WSH":"Witness Address";emit("Bitcoin "+kind+" Address","Bitcoin Addresses","high",m[1],m.index+ m[0].indexOf(m[1]),m[1].length);}
 // WIF private keys: 5/K/L mainnet, 9/c testnet.
 const wif=/(?<![1-9A-HJ-NP-Za-km-z])([5KL9c][1-9A-HJ-NP-Za-km-z]{50,51})(?![1-9A-HJ-NP-Za-km-z])/g;
 while((m=wif.exec(s)))emit("Bitcoin WIF Private Key","Bitcoin Private Keys","critical",m[1],m.index+m[0].indexOf(m[1]),m[1].length);
 // BIP32 extended public/private keys and common SLIP-132 variants.
 const extended=/(?<![1-9A-HJ-NP-Za-km-z])((?:xpub|ypub|zpub|Ypub|Zpub|tpub|upub|vpub|xprv|yprv|zprv|Yprv|Zprv|tprv|uprv|vprv)[1-9A-HJ-NP-Za-km-z]{40,120})(?![1-9A-HJ-NP-Za-km-z])/g;
 while((m=extended.exec(s))){const priv=/prv$/.test(m[1].slice(0,4))||/prv/.test(m[1].slice(0,4));emit("Bitcoin BIP32 Extended "+(priv?"Private":"Public")+" Key","Bitcoin Keys",priv?"critical":"high",m[1],m.index+m[0].indexOf(m[1]),m[1].length);}
 // SEC public keys, only when source context identifies Bitcoin.
 const pub=/(?<![a-f0-9])((?:02|03)[a-f0-9]{64}|04[a-f0-9]{128})(?![a-f0-9])/gi;
 while((m=pub.exec(s))){const ctx=s.slice(Math.max(0,m.index-180),m.index+40).toLowerCase();if(/bitcoin|btc|secp256k1|public[_ -]?key|pubkey|scriptpubkey|p2pkh|p2wpkh/.test(ctx))emit("Bitcoin SEC Public Key","Bitcoin Keys","high",m[1],m.index+m[0].indexOf(m[1]),m[1].length);}
 // Raw 32-byte private scalars only with explicit Bitcoin/wallet/private-key context.
 const raw=/(?<![a-f0-9])(?:0x)?([a-f0-9]{64})(?![a-f0-9])/gi;
 while((m=raw.exec(s))){const ctx=s.slice(Math.max(0,m.index-160),m.index).toLowerCase();if(/bitcoin|btc|wallet|private[_ -]?key|wif|signer|secp256k1/.test(ctx))emit("Bitcoin Raw Private Key (contextual)","Bitcoin Private Keys","high",m[0],m.index,m[0].length);}
}
class Detector{detect(s,emit){detect(s,emit);}}
ns.detectors.set("bitcoin",new Detector());Framework.registerProvider("SensitiveData_Blockchain_Bitcoin",Detector);
})(Framework);