(function(Framework){"use strict";const ns=globalThis.AnonymousInspectorSensitiveData=globalThis.AnonymousInspectorSensitiveData||{};ns.detectors=ns.detectors||new Map();function detect(s,emit){const rules=[
["MongoDB Connection String","Connection Strings","high",/\bmongodb(?:\+srv)?:\/\/[^\s"'<>]{12,}/gi],
["Database Connection URI","Connection Strings","high",/\b(?:postgres(?:ql)?|mysql|mariadb|redis|mssql|sqlserver):\/\/[^\s"'<>]{12,}/gi],
["Database Connection String","Connection Strings","high",/\b(?:Server|Data Source|Initial Catalog|Database|Host)\s*=\s*[^;\r\n]{1,160}(?:;[^\r\n]{1,500})?/gi],
["Azure Storage Connection String","Cloud Credentials","critical",/DefaultEndpointsProtocol=https?;\s*AccountName=[^;\s]+;\s*AccountKey=[A-Za-z0-9+/=]{40,}(?:;[^\r\n"'<>]*)?/gi],
["GitHub Token","API Tokens","critical",/\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g],
["AWS Access Key","Cloud Credentials","high",/\bAKIA[0-9A-Z]{16}\b/g],["Google API Key","Cloud Credentials","high",/\bAIza[0-9A-Za-z_-]{30,}\b/g],
["Slack Token","API Tokens","critical",/\bxox[baprs]-[A-Za-z0-9-]{20,}\b/g],["Stripe Secret Key","API Tokens","critical",/\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g]];
for(const [t,c,q,re] of rules){let m;while((m=re.exec(s)))emit(t,c,q,m[0],m.index,m[0].length);}}class Detector{detect(s,emit){detect(s,emit);}}ns.detectors.set("cloud",new Detector());Framework.registerProvider("SensitiveData_Cloud",Detector);})(Framework);