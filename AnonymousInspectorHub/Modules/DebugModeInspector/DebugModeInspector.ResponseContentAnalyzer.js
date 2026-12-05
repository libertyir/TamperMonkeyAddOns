(function () {
"use strict";
const namespace=globalThis.AnonymousInspectorDebugMode;
if(!namespace) throw new Error("DebugModeInspector namespace is not initialized.");
class ResponseContentAnalyzer {
 constructor(options={}) {
  this.maxCandidates=options.maxCandidates??25;this.maxBodyLength=options.maxBodyLength??128*1024;
  this.pathPatterns=[
   {type:"physical-filesystem-path",confidence:0.99,pattern:/(?:[A-Z]:[\\/](?:inetpub|wwwroot|users|home|sites|app|xampp|wamp)[^\\/\s"'<>]*)|(?:\/(?:var\/www|home\/[^/]+|srv\/www|usr\/share\/nginx|opt\/[^/]+|app)\/[^\s"'<>]*)/gi},
   {type:"source-file-path",confidence:0.94,pattern:/(?:\.\.\/){1,}[\w.@/-]+\.(?:php|aspx?|jsp|py|rb|js|ts|java|go)(?::\d+)?|(?:[\w.-]+\/){1,}[\w.-]+\.(?:php|aspx?|jsp|py|rb|js|ts|java|go):\d+/gi}
  ];
  this.routePattern=/(?:href|src|action|route|endpoint|path|uri|location|redirect(?:ed)?\s+to|request\s+uri|url)\s*(?:=|:|\s+is\s+)?\s*["']?((?:https?:\/\/[^\s"'<>\x60]+)?\/(?!\/)[A-Za-z0-9._~!$&'()*+,;=:@%/?#-]{1,240})/gi;
  this.frameworkRoutePattern=/(?:No route found for|The requested URL|Request URI|Requested URL|Route \[|route\s+not\s+found|Cannot\s+(?:GET|POST|PUT|DELETE)\s+)(?:[^\s"'<>\x60]*\/)?(\/[^\s"'<>\x60]{1,200})/gi;
 }
 safeSnippet(value){return String(value||"").replace(/(password|passwd|token|secret|api[_-]?key|app_key|db_password|aws_secret_access_key)\s*[:=]\s*["']?[^\s"'&,;<>]+/gi,"$1=[REDACTED]").replace(/Bearer\s+[A-Za-z0-9._~+\/=-]+/gi,"Bearer [REDACTED]").replace(/https?:\/\/[^\s/@:]+:[^\s/@]+@/gi,"https://[REDACTED]@").slice(0,240);}
 normalizeCandidate(raw,origin){const value=String(raw||"").trim().replace(/[),.;]+$/,"");if(!value||value.length>500||/^(?:javascript:|data:|mailto:)/i.test(value))return null;try{const url=new URL(value,origin);if(!["http:","https:"].includes(url.protocol)||(origin&&url.origin!==origin))return null;return url.pathname+(url.search?url.search.slice(0,120):"");}catch{return value.startsWith("/")&&!value.startsWith("//")?value:null;}}
 analyze(response,options={}) {
  const status=Number(response?.status??response?.httpStatus);if(status!==403&&status!==404)return [];
  const body=typeof response?.body==="string"?response.body.slice(0,this.maxBodyLength):"";if(!body)return [];
  let origin=null;try{origin=new URL(options.url||response.url).origin;}catch{}
  const candidates=new Map(),add=(raw,type,confidence,context)=>{const path=this.normalizeCandidate(raw,origin);if(!path||path==="/"||/^\/(?:favicon\.ico|robots\.txt|sitemap\.xml)$/i.test(path))return;const key=type+"|"+path;if(!candidates.has(key))candidates.set(key,{path,type,confidence,evidence:this.safeSnippet(context||raw)});};
  for(const d of this.pathPatterns){d.pattern.lastIndex=0;for(const m of body.matchAll(d.pattern)){add(m[0],d.type,d.confidence,m[0]);if(candidates.size>=this.maxCandidates)break;}}
  this.routePattern.lastIndex=0;for(const m of body.matchAll(this.routePattern)){add(m[1],"route-or-endpoint",0.88,m[0]);if(candidates.size>=this.maxCandidates)break;}
  this.frameworkRoutePattern.lastIndex=0;for(const m of body.matchAll(this.frameworkRoutePattern)){add(m[1],"framework-route",0.91,m[0]);if(candidates.size>=this.maxCandidates)break;}
  if(!candidates.size)return [];const entries=[...candidates.values()].slice(0,this.maxCandidates),physical=entries.some(x=>x.type==="physical-filesystem-path");
  return [{id:"response-content-paths-"+status+"-"+entries.map(x=>x.path).join("|").slice(0,120).replace(/[^a-z0-9]+/gi,"-"),platform:"Generic",type:"response-content-path-disclosure",classification:physical?"internal-path-disclosed":"path-reference-disclosed",confidence:Math.max(...entries.map(x=>x.confidence)),severity:physical?"high":"medium",title:physical?"Internal filesystem paths found in HTTP error response":"Route or path references found in HTTP error response",description:"Path-like references were extracted from the bounded response body of an HTTP "+status+" result. Candidates are evidence for review, not proof that each referenced resource exists or is accessible.",httpStatus:status,method:response.method||"GET",url:options.url||response.url||null,candidates:entries,value:entries.map(x=>x.path).join("\n").slice(0,1800),source:options.source||"HTTP error response content analysis"}];
 }
}
namespace.ResponseContentAnalyzer=ResponseContentAnalyzer;
})();