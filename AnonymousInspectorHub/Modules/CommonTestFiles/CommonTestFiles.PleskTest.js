(function (root) {
    "use strict";
    class CommonTestFilesPleskTest {
        static id = "CommonTestFiles_PleskTest";
        constructor() {
            this.candidates = [
                "test/aspnet/test.aspx",
                "test/aspnet/trace_info.aspx",
                "test/asp/test_mysql.asp",
                "test/asp/test_mssql.asp",
                "test/asp/test_msaccess.asp",
                "test/asp/test_mail.asp",
                "test/php/test.html",
                "test/coldfusion/test.html",
                "test/perl/test.html",
                "test/python/test.html"
            ];
        }
        getCandidates() { return [...this.candidates]; }
        analyze(content, responseUrl) {
            const html = String(content || "");
            if (!html.trim()) return null;
            const signals = [];
            const add = (name, pattern, weight) => {
                if (pattern.test(html)) signals.push({ name, weight });
            };
            add("Plesk product branding", /Parallels\s+Plesk|products\/panel\/intro/i, 0.45);
            add("Plesk copyright", /Copyright\s+1999[-–]2014[^<>]{0,100}Parallels\s+IP\s+Holdings/i, 0.35);
            add("Plesk panel logo asset", /(?:src|href)=["'][^"']*(?:panel-logo|parallels-logo)\.(?:png|svg)/i, 0.25);
            add("Plesk test-page heading", /<(?:h1|h2)[^>]*>[^<]*(?:ASP(?:\.NET)?|PHP|Perl|Python|ColdFusion)[^<]*(?:possibilities\s+)?test\s+page/i, 0.3);
            add("Plesk test-page footer", /This\s+page\s+was\s+generated\s+by[^<]{0,80}Parallels\s+Plesk/i, 0.35);
            add("Plesk test form structure", /(?:Test\s+MySQL\s+Connection|Test\s+MSSQL\s+Connection|ASP\.NET\s+possibilities\s+test\s+page)/i, 0.2);
            const score = Math.min(1, signals.reduce((sum, item) => sum + item.weight, 0));
            if (score < 0.55) return null;
            let url;
            try { url = new URL(responseUrl).href; } catch { url = String(responseUrl || ""); }
            return {
                path: (() => { try { return new URL(url).pathname; } catch { return url; } })(),
                url,
                type: "plesk-test-page",
                title: "Plesk Default Test Page",
                platform: "Plesk",
                confidence: score >= 0.8 ? 0.99 : 0.9,
                signals: signals.map(item => item.name)
            };
        }
    }
    root.AnonymousInspectorCommonTestFilesPleskTest = CommonTestFilesPleskTest;
})(globalThis);