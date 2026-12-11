(function(Framework){"use strict";const ns=globalThis.AnonymousInspectorSensitiveData=globalThis.AnonymousInspectorSensitiveData||{};ns.detectors=ns.detectors||new Map();function detect(s,emit){const rules=[
["PEM RSA Private Key","Cryptographic Keys","critical",/-----BEGIN RSA PRIVATE KEY-----[\s\S]{32,32768}?-----END RSA PRIVATE KEY-----/g],
["PEM EC Private Key","Cryptographic Keys","critical",/-----BEGIN EC PRIVATE KEY-----[\s\S]{32,32768}?-----END EC PRIVATE KEY-----/g],
["PEM Private Key","Cryptographic Keys","critical",/-----BEGIN PRIVATE KEY-----[\s\S]{32,32768}?-----END PRIVATE KEY-----/g],
["PEM Encrypted Private Key","Cryptographic Keys","high",/-----BEGIN ENCRYPTED PRIVATE KEY-----[\s\S]{32,32768}?-----END ENCRYPTED PRIVATE KEY-----/g],
["PEM Public Key","Cryptographic Keys","high",/-----BEGIN PUBLIC KEY-----[\s\S]{32,16384}?-----END PUBLIC KEY-----/g],
["PEM Certificate","Certificates","high",/-----BEGIN CERTIFICATE-----[\s\S]{32,32768}?-----END CERTIFICATE-----/g],
["SSH Public Key","Cryptographic Keys","high",/\b(?:ssh-rsa|ssh-ed25519|ecdsa-sha2-nistp(?:256|384|521))\s+[A-Za-z0-9+/]{40,}={0,3}(?:\s+[^\r\n]{0,120})?/g]];
for(const [t,c,q,re] of rules){let m;while((m=re.exec(s)))emit(t,c,q,m[0],m.index,m[0].length);}}class Detector{detect(s,emit){detect(s,emit);}}ns.detectors.set("pem",new Detector());Framework.registerProvider("SensitiveData_PEM",Detector);})(Framework);