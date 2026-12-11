(function(Framework){ "use strict";
const ns=globalThis.AnonymousInspectorSensitiveData=globalThis.AnonymousInspectorSensitiveData||{};
ns.blockchainDetectors=ns.blockchainDetectors||new Map();
function detect(s,emit,context){
 for(const [id,detector] of ns.blockchainDetectors){
  if(!detector||typeof detector.detect!=="function")continue;
  try{detector.detect(s,emit,context);}
  catch(error){console.warn("[SensitiveDataInspector] Blockchain detector failed:",id,error);}
 }
}
class Detector{detect(s,emit,context){detect(s,emit,context);}}
Framework.registerProvider("SensitiveData_Blockchain",Detector);
})(Framework);
