# Anonymous Inspector Hub
### Modular Tampermonkey inspection toolkit

[Complete bilingual system guide / راهنمای کامل دوزبانه](https://libertyir.github.io/TamperMonkeyAddOns/AnonymousInspectorHub/help/) · [Project landing page / صفحهٔ اصلی](https://libertyir.github.io/TamperMonkeyAddOns/AnonymousInspectorHub/index.html) · [Source](https://github.com/libertyir/TamperMonkeyAddOns/tree/main/AnonymousInspectorHub)

**Anonymous Inspector Hub (AIH)** is a modular browser-side inspection hub distributed as a Tampermonkey userscript. It organizes passive observation and explicit, bounded inspection workflows for website resources, API activity, exposed development artifacts and security-relevant findings.

**Anonymous Inspector Hub** یک هاب ماژولار سمت مرورگر است که از طریق Tampermonkey اجرا می‌شود. این سیستم مشاهدهٔ passive و عملیات بررسی صریح و محدود را برای منابع وب‌سایت، تبادل API، فایل‌های توسعه‌ای افشاشده و یافته‌های امنیتی سازمان‌دهی می‌کند.

## Features / قابلیت‌ها

- **Web Structure Inspector:** persistent resource explorer for observed routes, files, pages and directory evidence. / نمایشگر پایدار منابع، مسیرها، فایل‌ها، صفحات و شواهد پوشه‌ای.
- **Sensitive Data Inspector:** observes current page and managed response content for exposed secrets/credentials. / پایش صفحه و محتوای پاسخ‌های مدیریت‌شده برای secret و credential افشاشده.
- **Debug Mode Inspector:** passive evidence collection, domain-scoped findings and controlled diagnostic operation. / جمع‌آوری passive شواهد، یافته‌های دامنه‌محور و بررسی تشخیصی کنترل‌شده.
- **API Analyzer:** passive same-site/subdomain network/API observation. / مشاهدهٔ passive تبادل API و شبکه.
- **Exposure inspectors:** admin panels, server status, env files, Git artifacts, directory listings, API docs, metrics, health checks and development workspace artifacts. / بررسی پنل مدیریت، وضعیت سرور، فایل env، داده‌های Git، directory listing، مستندات API، metrics و داده‌های توسعه.
- **Internal viewers:** text/source, JavaScript and image viewers. / نمایشگرهای داخلی متن، سورس، JavaScript و تصویر.

## Installation / نصب

1. Install [Tampermonkey](https://www.tampermonkey.net/).
2. Open and install the [AIH userscript](https://raw.githubusercontent.com/libertyir/TamperMonkeyAddOns/main/AnonymousInspectorHub/AnonymousInspectorHub.user.js).
3. Review permissions and enable the script.
4. Visit an HTTP/HTTPS page and open the floating AIH menu button or Tampermonkey menu command.
5. Configure site rules, modules and the operational data adapter in Settings.

۱. [Tampermonkey](https://www.tampermonkey.net/) را نصب کنید.  
۲. [Userscript برنامه](https://raw.githubusercontent.com/libertyir/TamperMonkeyAddOns/main/AnonymousInspectorHub/AnonymousInspectorHub.user.js) را باز و نصب کنید.  
۳. مجوزها را بررسی و اسکریپت را فعال کنید.  
۴. یک صفحهٔ HTTP/HTTPS باز و منوی شناور AIH یا فرمان Tampermonkey را اجرا کنید.  
۵. قوانین سایت، ماژول‌ها و Adapter دادهٔ عملیاتی را در Settings تنظیم کنید.

## Architecture / معماری

| Layer | Responsibility |
|---|---|
| Userscript + main.js | Entry point and bootstrap / نقطهٔ ورود و راه‌اندازی |
| AssetManager + Manifest | Version checks and GM asset cache / بررسی نسخه و cache |
| Kernel + Framework | Lifecycle, services and shared APIs / چرخهٔ عمر و API مشترک |
| ModuleManager + ModuleRunner | Component loading, lifecycle, scanner scheduling / بارگذاری و مدیریت ماژول |
| SiteIntelligence | Resource aggregation and managed response delivery / تجمیع منابع و تحویل پاسخ |
| Modules | Feature-specific behavior / منطق اختصاصی قابلیت‌ها |
| Storage adapters | Operational data persistence / ذخیره‌سازی دادهٔ عملیاتی |
| Settings + UI | Configuration, menu and viewers / تنظیمات، منو و نمایشگرها |

**Loading is not execution. Passive observation is not crawling.** A listed component is not automatically executed. Observing a URL must not trigger an independent network request.

**بارگذاری به معنی اجرا نیست و مشاهدهٔ passive به معنی crawl نیست.** مشاهدهٔ URL نباید به‌تنهایی درخواست مستقل شبکه ایجاد کند.

## Storage / ذخیره‌سازی

Base settings, module configuration, adapter credentials and AssetManager cache remain in GM storage. Operational data uses the selected GM, Web API or WebSocket adapter. Changing adapters does not automatically migrate or synchronize existing data.

تنظیمات پایه، پیکربندی ماژول، اطلاعات اتصال و cache AssetManager در GM می‌مانند. دادهٔ عملیاتی از Adapter انتخابی GM، Web API یا WebSocket استفاده می‌کند. تغییر Adapter انتقال یا Sync خودکار انجام نمی‌دهد.

The [Local Agent](Agent/README.md) provides the HTTP/WebSocket server and database layer. SQLite is the default; MySQL and SQL Server are optional.

[Local Agent](Agent/README.md) لایهٔ سرور HTTP/WebSocket و پایگاه داده را فراهم می‌کند. SQLite پیش‌فرض است و MySQL و SQL Server اختیاری‌اند.

## Security / امنیت

Use AIH only on websites you own or are authorized to assess. Explicit scans must respect configured scope, request limits, timeouts and response-size bounds. Passive observers must not create duplicate requests. Do not expose the development Agent publicly without HTTPS and a deliberate security configuration.

از AIH فقط روی سایت‌هایی استفاده کنید که مالک آن هستید یا مجوز بررسی آن‌ها را دارید. اسکن صریح باید محدوده، تعداد درخواست، timeout و اندازهٔ پاسخ را رعایت کند. Observerهای passive نباید درخواست تکراری بسازند. Agent توسعه را بدون HTTPS و پیکربندی امنیتی مناسب عمومی نکنید.

## Development history / تاریخچهٔ توسعه

- **Foundation:** modular Tampermonkey hub, settings and site rules. / هاب ماژولار، تنظیمات و قوانین دامنه.
- **Nov 7–8, 2026:** Storage UI, temporary resource cache, AssetManager and component lifecycle. / مدیریت Storage، cache موقت، AssetManager و چرخهٔ عمر component.
- **Nov 14, 2026:** startup/sandbox fixes, Git inspection, Sensitive Data Inspector and Grabber improvements. / اصلاح startup و sandbox، بررسی Git، SensitiveData و Grabber.
- **Nov 29, 2026:** passive WebStructure discovery, route/file classification, tree and Viewer lifecycle. / کشف passive ساختار وب، تفکیک مسیر/فایل، Tree و چرخهٔ Viewer.
- **Nov 30, 2026:** central semantic response validation. / اعتبارسنجی معنایی مرکزی پاسخ.
- **Dec 9–13, 2026:** GM memory investigation, diagnostics separation and DebugMode lifecycle/dependency fixes. / بررسی حافظهٔ GM، جداسازی Diagnostics و اصلاح چرخهٔ عمر و وابستگی DebugMode.

See [AI_PROJECT_CONTEXT.md](AI_PROJECT_CONTEXT.md) for the full engineering memory, architecture contracts and verified history.

## Repository map / ساختار

- `main.js`, `AssetManager.js`, `AssetManifest.json` — bootstrap and assets.
- `Core/` — Kernel, Framework, module lifecycle, services and UI.
- `Core/SiteIntelligence/` — resource aggregation and response pipeline.
- `Modules/` — feature descriptors and components.
- `Settings/` — settings UI.
- `Storage/` — adapter implementations.
- `Agent/` — Python/FastAPI local API and database.
- `CloudBackend/` — earlier sync examples, not current adapter architecture.
- `help/` — bilingual system guide and local assets.

## Audited snapshot / نسخهٔ بررسی‌شده

AssetManifest **1.1.250** · ForceLoad **false** · Userscript metadata **1.1.7** · Module entries **27** · Audit date **2026-12-13**.

These are snapshot values; the live manifest is authoritative.
