(function(Framework){"use strict";
const ns=globalThis.AnonymousInspectorSensitiveData=globalThis.AnonymousInspectorSensitiveData||{};ns.blockchainDetectors=ns.blockchainDetectors||new Map();
function detect(s,emit){
 let m;
 const seed=/(?<![1-9A-HJ-NP-Za-km-z])(s[1-9A-HJ-NP-Za-km-z]{27,30})(?![1-9A-HJ-NP-Za-km-z])/g;
 while((m=seed.exec(s))){
  const value=m[1];
  if(ns.validation?.rippleBase58Check(value,[33],[17]))
   emit("XRP Family Seed","XRP Private Keys","critical",value,m.index+m[0].indexOf(value),value.length);
 }
}
class Detector{detect(s,emit){detect(s,emit);}}
ns.blockchainDetectors.set("ripple",new Detector());Framework.registerProvider("SensitiveData_Blockchain_Ripple",Detector);
})(Framework);
