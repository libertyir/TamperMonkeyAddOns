(function(Framework){ "use strict";
const ns=globalThis.AnonymousInspectorSensitiveData=globalThis.AnonymousInspectorSensitiveData||{};
ns.blockchainDetectors=ns.blockchainDetectors||new Map();
const ORDER=BigInt("0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141");
const valid=v=>{try{const n=BigInt("0x"+v.replace(/^0x/i,""));return n>0n&&n<ORDER;}catch{return false;}};
function detect(s,emit){
 let m;const labeledOffsets=new Set();
 const labeled=/\b(?:private[_ -]?key|secret[_ -]?key|wallet[_ -]?key|ethereum[_ -]?key|signing[_ -]?key)\b\s*[:=]\s*["']?((?:0x)?[a-f0-9]{64})/gi;
 while((m=labeled.exec(s))){const ctx=s.slice(Math.max(0,m.index-180),m.index).toLowerCase();if(valid(m[1])&&/(?:ethereum|\beth\b|web3|ethers|metamask|evm)/.test(ctx)){const offset=m.index+m[0].lastIndexOf(m[1]);labeledOffsets.add(offset);emit("Ethereum Private Key","Blockchain Secrets","critical",m[1],offset,m[1].length);}}
 const bare=/(?<![a-f0-9x])(?:0x)?[a-f0-9]{64}(?![a-f0-9])/gi;
 while((m=bare.exec(s))){if(labeledOffsets.has(m.index))continue;const ctx=s.slice(Math.max(0,m.index-180),m.index).toLowerCase();if(valid(m[0])&&/(?:ethereum|\beth\b|web3|ethers|metamask|evm)/.test(ctx))emit("Ethereum Private Key (contextual)","Blockchain Secrets","high",m[0],m.index,m[0].length);}
 const pub=/(?<![a-f0-9x])(?:0x)?(04[a-f0-9]{128}|(?:02|03)[a-f0-9]{64})(?![a-f0-9])/gi;
 while((m=pub.exec(s))){const ctx=s.slice(Math.max(0,m.index-180),m.index+40).toLowerCase();if(/(?:ethereum|\beth\b|web3|ethers|metamask|evm)/.test(ctx)&&/(?:public[_ -]?key|pubkey|ecdh|ecdsa)/.test(ctx))emit("Ethereum / secp256k1 Public Key","Blockchain Keys","high",m[0],m.index,m[0].length);}
 const addr=/(?<![a-f0-9])0x[a-f0-9]{40}(?![a-f0-9])/gi;
 while((m=addr.exec(s))){const ctx=s.slice(Math.max(0,m.index-100),m.index).toLowerCase();if(/contract|token|wallet|owner|recipient|sender|treasury|address/.test(ctx))emit("Ethereum Address (not a public key)","Blockchain Identifiers","medium",m[0],m.index,m[0].length);}
}
class Detector{detect(s,emit,context){detect(s,emit,context);}}
ns.blockchainDetectors.set("ethereum",new Detector());
Framework.registerProvider("SensitiveData_Blockchain_Ethereum",Detector);
})(Framework);
