(function(Framework){"use strict";
const ns=globalThis.AnonymousInspectorSensitiveData=globalThis.AnonymousInspectorSensitiveData||{};ns.detectors=ns.detectors||new Map();
function plausible(value,key){
 const v=String(value||"").trim();
 if(v.length<12||v.length>4096)return false;
 if(/^(?:example|sample|changeme|placeholder|your[_ -]|redacted|\[redacted\]|null|undefined|true|false|basic|bearer)$/i.test(v))return false;
 if(/^(?:[\w$]+\.)+[\w$]+$/.test(v)||/^(?:password|apiKey|secret|token)(?:\.|\[)/i.test(v))return false;
 if(/[\r\n]/.test(v)||/[;{}<>]/.test(v))return false;
 if(/^(?:\+|=|\.|\)|\]|,)/.test(v)||/(?:\+|\)|\]|,)$/.test(v))return false;
 if(/\b(?:return|function|prototype|Array|Object|NodesmithProvider|Provider)\b/.test(v))return false;
 if(/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$/.test(v))return false;
 if(/^[A-Za-z_$][\w$]*$/.test(v)&&!/[0-9]/.test(v))return false;
 return true;
}
function detect(s,emit){
 const rules=[
 ["Credential / Secret Assignment","Credentials","high",/(?<![\w$.])(?:password|passwd|pwd|secret|client_secret|api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|bearer|authorization|webhook[_-]?secret)\b\s*[:=]\s*(?:"([^"\r\n]{12,4096})"|'([^'\r\n]{12,4096})'|([A-Za-z0-9_./+=:-]{16,4096}))/gi],
 ["Crypto Recovery Phrase","Blockchain Secrets","critical",/\b(?:mnemonic|seed\s*phrase|recovery\s*phrase|secret\s*phrase)\b\s*[:=]\s*["']?([a-z]{3,12}(?:\s+[a-z]{3,12}){11,23})["']?/gi]
 ];
 for(const [t,c,q,r] of rules){let m;while((m=r.exec(s))){const v=m[1]||m[2]||m[3];if(!v)continue;if(t==="Credential / Secret Assignment"&&!plausible(v,m[0]))continue;if(t==="Crypto Recovery Phrase"&&/^(?:word ){11}/i.test(v))continue;emit(t,c,q,v,m.index,m[0].length);}}
 const b=/\bBasic\s+([A-Za-z0-9+/]{12,}={0,2})(?![A-Za-z0-9+/=])/g;let m;
 while((m=b.exec(s))){try{const d=atob(m[1]);if(d.includes(":")&&d.length>=8)emit("HTTP Basic Credential","Credentials","high",m[1],m.index+m[0].lastIndexOf(m[1]),m[1].length);}catch{}}
}
class Detector{detect(s,emit){detect(s,emit);}}
ns.detectors.set("credentials",new Detector());Framework.registerProvider("SensitiveData_Credentials",Detector);
})(Framework);
