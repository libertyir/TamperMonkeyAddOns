(function () {
"use strict";
const namespace=globalThis.AnonymousInspectorDebugMode;
if(!namespace)throw new Error("DebugModeInspector namespace is not initialized.");
class ThinkPHP{
 static id="ThinkPHP"; static title="ThinkPHP";
 constructor(options={}){
  this.baseline=options.baseline||new namespace.ResponseBaseline();
  this.errorAnalyzer=options.errorAnalyzer||new namespace.ErrorSignatureAnalyzer();
  this.maxBodyLength=128*1024;
  this.versionPattern=/ThinkPHP(?:\s+(?:Framework\s*)?)?\s*[vV]?\s*(\d+(?:\.\d+){1,2})/i;
  this.signatures=[
   {id:"thinkphp-exception",regex:/think[\\/]exception[\\/](?:ErrorException|Handle|HttpException)|think\\(?:Error|exception\\ErrorException)/i,confidence:0.97,severity:"high",title:"ThinkPHP exception details exposed",description:"ThinkPHP exception handler information is visible in an HTTP response."},
   {id:"thinkphp-stack-trace",regex:/(?:thinkphp[\\/]library[\\/]think|vendor[\\/]topthink[\\/]framework)[\s\S]{0,500}(?:Stack trace|#\d+|Exception)/i,confidence:0.95,severity:"high",title:"ThinkPHP stack trace exposed",description:"A ThinkPHP framework stack trace or source location is visible."},
   {id:"thinkphp-debug-config",regex:/\b(?:APP_DEBUG|SHOW_ERROR_MSG|app_debug)\s*[:=]\s*(?:true|1|on)\b/i,confidence:0.88,severity:"medium",title:"ThinkPHP debug configuration disclosed",description:"A debug-related ThinkPHP configuration value appears in the response."},
   {id:"thinkphp-database-error",regex:/(?:think\\db\\|PDOException|SQLSTATE\[[A-Z0-9]+\])/i,confidence:0.91,severity:"high",title:"ThinkPHP database exception exposed",description:"Database exception details appear in a ThinkPHP response."},
   {id:"thinkphp-source-path",regex:/(?:\/(?:var\/www|home|srv|www|app)\/[^<>\r\n"]*(?:thinkphp|topthink|application)[^<>\r\n"]*\.php|[A-Z]:\\[^<>\r\n"]*(?:thinkphp|topthink)[^<>\r\n"]*\.php)/i,confidence:0.94,severity:"high",title:"ThinkPHP internal source path disclosed",description:"An internal ThinkPHP source filesystem path is visible."}
  ];
 }
 safeSnippet(value){return String(value||"").replace(/(password|passwd|token|secret|api[_-]?key|app_key|db_password|aws_secret_access_key)\s*[:=]\s*["']?[^\s"'&,;<>]+/gi,"$1=[REDACTED]").replace(/Bearer\s+[A-Za-z0-9._~+\/=-]+/gi,"Bearer [REDACTED]").replace(/https?:\/\/[^\s/@:]+:[^\s/@]+@/gi,"https://[REDACTED]@").slice(0,320);}
 analyzeBody(body,url,status,source){
  if(typeof body!=="string"||!body)return [];
  const sample=body.slice(0,this.maxBodyLength),findings=[],version=sample.match(this.versionPattern);
  if(version)findings.push({id:"thinkphp-version-disclosure",platform:ThinkPHP.id,type:"framework-version-fingerprint",classification:"exposed",confidence:0.88,severity:"info",title:"ThinkPHP framework version disclosed",description:"The ThinkPHP framework version is present in a public response. It is used for version-aware advisory lookup, not treated as proof of vulnerability.",value:version[1],version:version[1],source,url});
  for(const signature of this.signatures){const match=sample.match(signature.regex);if(!match)continue;findings.push({id:signature.id,platform:ThinkPHP.id,type:"thinkphp-debug-disclosure",classification:"exposed",confidence:signature.confidence,severity:signature.severity,title:signature.title,description:signature.description,value:this.safeSnippet(match[0]),source,url,httpStatus:Number(status)||null});}
  if(this.errorAnalyzer)findings.push(...this.errorAnalyzer.analyze({body:sample,status,url},{source,url}).filter(item=>item.platform===ThinkPHP.id));
  return findings;
 }
 nonce(){return Math.random().toString(36).slice(2,10)+Date.now().toString(36);}
 async run(context={}){
  const manager=context.requestManager,origin=context.origin||location.origin;
  if(!manager||typeof manager.get!=="function")return{findings:[],metadata:{completed:false,error:"RequestManager is unavailable.",probes:0}};
  const findings=[],errors=[],observations=[],token=this.nonce();
  const targets=[
   {label:"current-page",url:context.url||location.href,fresh:false},
   {label:"random-error-baseline",url:new URL("/.aih-probe-"+token+".html",origin).href,fresh:true},
   {label:"random-error-comparison",url:new URL("/.aih-probe-"+token+".txt",origin).href,fresh:true}
  ];
  let baselineResponse=null,comparisonResponse=null,probes=0;
  for(const target of targets){try{
   const response=await manager.get(target.url,{fresh:target.fresh});probes++;
   observations.push({label:target.label,status:response.status,contentType:response.contentType||null,responseSize:response.size||0});
   findings.push(...this.analyzeBody(response.body,target.url,response.status,target.label));
   if(target.label==="random-error-baseline")baselineResponse=response;
   if(target.label==="random-error-comparison")comparisonResponse=response;
  }catch(error){probes++;errors.push({target:target.label,url:target.url,message:error.message});}}
  let comparison=null;
  if(baselineResponse&&comparisonResponse){
   comparison=this.baseline.compare(baselineResponse,comparisonResponse,token);
   if(comparison.different){
    const isThinkPHP=[baselineResponse.body,comparisonResponse.body].some(body=>/ThinkPHP|think[\\/]exception[\\/]|vendor[\\/]topthink[\\/]framework/i.test(String(body||"")));
    if(isThinkPHP)findings.push({id:"thinkphp-random-route-response-variance",platform:ThinkPHP.id,type:"response-baseline-difference",classification:"suspected",confidence:comparison.statusChanged||comparison.contentTypeChanged?0.78:0.64,severity:"info",title:"ThinkPHP random-route responses differ from baseline",description:"Two independent random nonexistent paths returned materially different responses. This may indicate route-specific exception handling or dynamic error rendering; it does not prove a debug endpoint or exploitable condition.",value:JSON.stringify({baselineStatus:comparison.baseline.status,candidateStatus:comparison.candidate.status,baselineContentType:comparison.baseline.contentType,candidateContentType:comparison.candidate.contentType,sizeDelta:comparison.sizeDelta}),source:"Randomized ThinkPHP route baseline comparison",url:comparisonResponse.url||targets[2].url});
   }
  }
  return{findings,metadata:{platform:ThinkPHP.id,completed:errors.length===0,probes,maxResponseSize:this.maxBodyLength,observations,baselineComparison:comparison?{different:comparison.different,statusChanged:comparison.statusChanged,contentTypeChanged:comparison.contentTypeChanged,sizeDelta:comparison.sizeDelta}:null,errors}};
 }
}
namespace.registerPlatform(ThinkPHP.id,new ThinkPHP());
})();