# Anonymous Inspector Hub — Canonical Project Memory
# حافظهٔ مرجع پروژه

**Audit date:** 2026-12-13 | **Branch:** main | **Manifest:** 1.1.250 | **ForceLoad:** false  
**Repository:** https://github.com/libertyir/TamperMonkeyAddOns  
**Project:** `AnonymousInspectorHub/`  
**Live:** https://libertyir.github.io/TamperMonkeyAddOns/AnonymousInspectorHub/  
**Guide:** https://libertyir.github.io/TamperMonkeyAddOns/AnonymousInspectorHub/help/

This is the canonical handover, working contract, architecture record and verified milestone history. Current GitHub source always overrides this document when they differ. Distinguish implemented behavior from proposals and unverified runtime behavior.

این فایل سند مرجع تحویل پروژه، قرارداد همکاری، معماری و تاریخچهٔ تغییرات تأییدشده است. در صورت اختلاف، کد فعلی GitHub بر این سند اولویت دارد. قابلیت پیاده‌سازی‌شده را با پیشنهاد یا رفتار تست‌نشده اشتباه نگیرید.

---

## 1. Identity and purpose / هویت و هدف

Anonymous Inspector Hub (AIH) is a modular browser-side inspection hub distributed as a Tampermonkey userscript. It provides a shared framework, settings, module lifecycle, resource intelligence, storage and viewers for inspecting website resources, API exchanges, exposed development artifacts and security-relevant disclosures.

AIH یک هاب ماژولار سمت مرورگر است که به‌صورت Userscript در Tampermonkey اجرا می‌شود. Framework، تنظیمات، چرخهٔ عمر ماژول، هوشمندی منابع، ذخیره‌سازی و نمایشگرهای مشترکی برای بررسی منابع سایت، تبادل API، فایل‌های توسعه‌ای افشاشده و اطلاعات امنیتی ارائه می‌کند.

Core purpose:
- Observe and organize evidence about a website.
- Run explicit, bounded inspection workflows when requested.
- Detect and retain security-relevant findings without retaining whole page/response bodies.
- Keep feature logic in modules and common lifecycle/services in Core.
- Separate passive observation from active network operations.

هدف اصلی:
- مشاهده و مرتب‌سازی شواهد مربوط به وب‌سایت.
- اجرای عملیات بررسی صریح و محدود با درخواست کاربر.
- شناسایی و نگهداری یافته‌های امنیتی بدون ذخیرهٔ کل محتوای صفحه یا پاسخ.
- نگه‌داشتن منطق قابلیت‌ها در ماژول‌ها و سرویس‌های مشترک در Core.
- جداسازی مشاهدهٔ passive از عملیات فعال شبکه.

AIH is not intended to indiscriminately crawl every URL. Observing a resource does not authorize or trigger an independent request to it. Use only on sites the user owns or is authorized to assess.

## 2. Canonical paths / مسیرهای مرجع

- Repo: https://github.com/libertyir/TamperMonkeyAddOns
- Project root: `AnonymousInspectorHub/`
- Landing: https://libertyir.github.io/TamperMonkeyAddOns/AnonymousInspectorHub/index.html
- Full guide: https://libertyir.github.io/TamperMonkeyAddOns/AnonymousInspectorHub/help/
- Userscript: `AnonymousInspectorHub.user.js`
- Bootstrap: `main.js`
- Asset manager/manifest: `AssetManager.js`, `AssetManifest.json`
- Core: `Core/`
- Feature modules: `Modules/`
- Settings: `Settings/`
- Adapters: `Storage/`
- Local API: `Agent/`
- Historical server examples: `CloudBackend/`
- Project memory: `AI_PROJECT_CONTEXT.md`

All paths in this file are relative to `AnonymousInspectorHub/`.

## 3. Collaboration contract / قرارداد همکاری

1. Fetch the latest GitHub `main` and exact target files before source changes.
2. Direct GitHub edits are authorized for explicitly requested project work. This is task-scoped, not blanket permission for unrelated refactors.
3. Batch related changes into a coherent commit; avoid many tiny pushes.
4. Preserve established behavior and file structure. No unrelated cleanup or formatting churn.
5. Never edit `AnonymousInspectorHub.user.js` without explicit permission.
6. Every changed AssetManager-loaded runtime source requires its asset version bump and an `AssetManifest.json` Version increment. Do not change `ForceLoad` unless asked.
7. Documentation/help-site files are not runtime assets; do not add them to AssetManifest unless they become application code.
8. Re-fetch every changed file after writes; validate JSON/JS/HTML and relative links where possible.
9. Do not claim browser/Tampermonkey tests unless actually performed. Separate static validation, synthetic tests and browser tests.
10. Persian is the default conversation language. Keep code identifiers and UI strings English unless requested.

قرارداد:
۱. قبل از تغییر سورس، آخرین `main` و فایل‌های هدف را بخوان.  
۲. برای کار صریحاً درخواست‌شده، ویرایش مستقیم GitHub مجاز است؛ نه برای refactor نامرتبط.  
۳. تغییرات مرتبط را در commit منسجم ثبت کن.  
۴. رفتار تثبیت‌شده و ساختار فایل‌ها را حفظ کن.  
۵. فایل Userscript بدون اجازهٔ صریح تغییر نکند.  
۶. تغییر سورس اجرایی تحت AssetManager نیازمند افزایش نسخهٔ asset و Manifest است؛ ForceLoad بدون درخواست تغییر نکند.  
۷. مستندات و فایل‌های help جزو runtime asset نیستند.  
۸. بعد از نوشتن، فایل‌ها را دوباره از GitHub دریافت و بررسی کن.  
۹. تست مرورگر را فقط در صورت اجرای واقعی ادعا کن.  
۱۰. فارسی زبان پیش‌فرض گفتگو است؛ شناسه‌ها و متن UI انگلیسی بمانند.

## 4. Audited repository snapshot / وضعیت بررسی‌شده

Audited from `main` at commit `8cb7fa5b0fee1c2ed6b4d36bf4f6951ebeeaaad0`, before this documentation commit.

- 230 files were listed under `AnonymousInspectorHub/`.
- Manifest version `1.1.250`; global `ForceLoad=false`.
- Manifest groups: Bootstrap 2, Core 20, SiteIntelligence 2, Storage 5, Settings 10, Modules 163 (202 declared assets).
- 27 module entry descriptors.
- Settings manifest entries: GeneralUI, SitesUI, ModulesUI, DataManagerUI, StorageUI, WebAPIStorageUI, WebStructureInspectorUI, AssetVersionsUI, RequestLogsUI.
- Userscript metadata version 1.1.7; @require AssetManager.js?v=1.0.2 and main.js?v=1.5.2.
- Before this docs task, the project directory had no `index.html` and no `help/` directory. Root `Index.html` belongs to the repository landing page, not AIH.

These are a dated snapshot, not permanent constants. Re-read the live manifest/tree for future work.

## 5. Bootstrap and core architecture / معماری راه‌اندازی

### Bootstrap
- `AnonymousInspectorHub.user.js`: Tampermonkey metadata, grants, @require and configured module list.
- `main.js`: floating entry button, Tampermonkey GM API bridge and Kernel startup.
- `AssetManager.js`: downloads/reads AssetManifest, compares versions and caches asset text in GM.
- `AssetManifest.json`: grouped, versioned asset declarations.
- Listing an asset in the manifest does not automatically execute it. A descriptor/loader must request the component.
- `main.js` is the bootstrap exception outside AssetManager; it obtains Kernel source through AssetManager.

### Core
- `Kernel.js`: application lifecycle and references to core services.
- `Framework.js`: BaseModule, shared service facades, data collections, providers and diagnostics.
- `ModuleManager.js`: component source loading, registration and instance lifecycle.
- `ModuleRunner.js`: descriptor loading, startup initialization, scanner queue/cache and menu eligibility.
- `ServiceFactory.js` / `ServiceRegistrar.js`: construct and register shared services.
- `UIManager.js`, `ViewerHost.js`, `ViewerRegistry.js`: menu, settings and viewer presentation.
- `StorageManager.js`, adapters and `DataManager.js`: operational data access.

### Loading versus execution
- Loading/registering a class is not running its `scan()`.
- Scanner execution follows module policy and explicit Play/Refresh workflow, except designated passive/startup observers.
- Opening a Viewer should display data, not secretly trigger a scan.
- Internal providers/viewers can be loaded for dependencies without becoming top-level menu entries.
- Empty configured module list means no modules run; never interpret it as “run all”.

**Architecture simplicity rule:** splitting code into Scanner/Viewer/Business/Provider files is for readability. It must not create fragile runtime boundaries. Required components initialize in order and expose direct dependencies. If Viewer requires Business, Business is mandatory and Viewer calls its actual instance directly; avoid unnecessary global registries, event relays or optional fallback paths.

قاعدهٔ سادگی: تقسیم فایل‌ها برای خوانایی است، نه ایجاد مرز اجرایی شکننده. اجزای لازم باید به‌ترتیب آماده شوند و وابستگی مستقیم داشته باشند. اگر Viewer به Business نیاز دارد، Business اجباری است و Viewer باید مستقیماً نمونهٔ واقعی آن را صدا بزند.

## 6. SiteIntelligence and Framework.Data / هوشمندی سایت و داده

SiteIntelligence aggregates, normalizes, links and de-duplicates observed site/resource records and provides managed response-content delivery. It is not a generic crawler and does not replace module-specific detection.

SiteIntelligence داده‌های سایت و منابع را تجمیع، نرمال، مرتبط و تکراری‌زدایی می‌کند و محتوای پاسخ‌های مدیریت‌شده را تحویل می‌دهد. این لایه crawler عمومی نیست و جایگزین منطق تشخیص ماژول‌ها نمی‌شود.

Framework data namespaces:
- `Framework.Data.Sites`
- `Framework.Data.Resources`
- `Framework.Data.Scans`
- `Framework.Data.Findings`
- `Framework.Data.Modules`

Collection APIs generally include `get`, `save`, `upsert`, `delete`, `getAll`, `query`; confirm exact registered implementation before relying on optional methods.

## 7. Storage architecture / معماری ذخیره‌سازی

### Base state versus operational data
Base application settings, module enablement/config, adapter endpoint/token settings and AssetManager cache remain in GM regardless of selected operational adapter.

Operational records (sites, resources, scans, findings, module data/results) use the selected operational adapter. Do not move bootstrap/config/cache into that adapter. Do not keep large scan datasets or response bodies in GM.

وضعیت پایهٔ برنامه، تنظیمات، پیکربندی ماژول‌ها، اطلاعات اتصال Adapter و cache مربوط به AssetManager همیشه در GM باقی می‌مانند. داده‌های عملیاتی از Adapter انتخابی استفاده می‌کنند. دادهٔ حجیم اسکن و بدنهٔ پاسخ را در GM ذخیره نکن.

### Current selectable adapter direction
- **GM** — local Tampermonkey storage.
- **Web API** — HTTP API endpoint with Bearer token.
- **WebSocket** — persistent authenticated channel, supported by Local Agent.

No automatic data migration, sync or replication occurs when changing adapters.

### Other adapter files
The repo also contains `IndexedDBAdapter.js`, `VolatileStorageAdapter.js`, `RestSyncAdapter.js`, `SyncManager.js`. Their presence does not mean they are current selectable modes. Audit current settings/service wiring before describing or removing them.

### Stores and Sensitive Data schema
Stores include `websites`, `results`, `metadata`, `executions`, `sites`, `resources`, `scans`, `findings`, `moduleData`, `sensitiveData`, `sensitiveDataSources`.

Sensitive data:
- Main record: `Id`, `Key`, `Value`.
- Source record: `Id`, `SensitiveDataId`, `Site`, `Url`, `SourceType`, `DetectorId`, `FoundAt`.
- Main values are deduplicated by Key+Value; multiple source records may point to one value.
- Never store original page/response bodies or full excerpts in these tables.

### Memory and temporary cache
- User testing confirmed that the size of GM storage itself can create large browser memory overhead even without reading the data.
- Keep GM to small base state and AssetManager cache.
- Temporary resource cache uses `aih_temp_`, default TTL 15 minutes; cleanup is application-managed, not enforced by GM.
- Tree/resource records should use lightweight projections and must not retain whole response bodies or duplicate large maps.

## 8. Diagnostics and logs / Diagnostics و لاگ

- Normal diagnostics, developer Debug diagnostics and HTTP request logs are separate.
- Developer Debug entries use a separate bounded in-memory buffer (250 entries in the audited implementation); they are not persisted to GM.
- Normal diagnostics use their own bounded buffer (4000 in the audited implementation).
- HTTP request history has its own GM-backed bounded record key.
- DebugModeInspector must never change global AIH Diagnostics level or treat AIH developer logs as target-site findings.
- Logs are not the same as durable module findings.

## 9. Current module catalog / فهرست ماژول‌ها

27 entry descriptors were present in the audited manifest. These are concise role summaries inferred from current descriptors and file structure; exact detection logic and limitations remain in source.

| ID | Responsibility / وظیفه |
|---|---|
| AdminPanelModule | Exposed admin panel artifacts / نشانه‌ها و مسیرهای پنل مدیریت |
| ApachiServerStatusModule | Apache server-status / صفحهٔ وضعیت Apache |
| ApiAnalyzerModule | Same-site/subdomain API observation / مشاهدهٔ تبادل API در سایت و زیردامنه |
| ApiDocsModule | API documentation interfaces / رابط مستندات API |
| CommonTestFilesModule | Common test/sample files incl. Plesk workflow / فایل‌های تست متداول از جمله جریان Plesk |
| DS_StoreModule | macOS .DS_Store parser/viewer / تحلیل و نمایش DS_Store |
| DebugModeInspector | Passive evidence + controlled diagnostics / مشاهدهٔ passive و بررسی تشخیصی کنترل‌شده |
| DirectoryBrowsingModule | Directory listing / بررسی directory listing |
| EnvFileModule | Exposed env/config files / فایل‌های env و پیکربندی افشاشده |
| GitConfigModule | Exposed Git config/remotes / فایل تنظیمات Git و remoteها |
| GitRepositoryInspectorModule | Exposed Git metadata / فرادادهٔ مخزن Git افشاشده |
| GraphQLModule | GraphQL endpoint/schema evidence / شواهد endpoint و schema گراف‌کیوال |
| HealthCheckModule | Health-check endpoints / endpointهای سلامت |
| ImageFileViewerModule | Internal image preview/hash / نمایش داخلی تصویر و hash |
| JavaScriptViewerModule | JavaScript source viewer / نمایش سورس JavaScript |
| MetricsModule | Exposed metrics endpoints / endpointهای metrics افشاشده |
| OpenAPIModule | OpenAPI specs / مشخصات OpenAPI |
| PhpInfoModule | Exposed phpinfo pages / صفحات phpinfo افشاشده |
| PlainTextViewerModule | Internal text/source viewer / نمایشگر داخلی متن و سورس |
| RedocModule | ReDoc API docs / مستندات ReDoc |
| ScalarModule | Scalar API docs / مستندات Scalar |
| SensitiveDataInspectorModule | Current-page and managed-resource secret detection / شناسایی secret در صفحه و منابع مدیریت‌شده |
| ServerInfoModule | Server/platform identification / شناسایی سرور و پلتفرم |
| StatusModule | Status pages/endpoints / صفحات و endpointهای وضعیت |
| SwaggerUIModule | Swagger UI API docs / مستندات Swagger UI |
| VisualStudioInspectorModule | Exposed .vs workspace data / داده‌های workspace افشاشدهٔ Visual Studio |
| WebStructureInspectorModule | Persistent resource/route/file explorer / نمایشگر پایدار منابع، مسیرها و فایل‌ها |

Internal viewers/providers may be hidden from the main menu. Menu eligibility depends on descriptor metadata and ModuleRunner rules, not icon differences.

## 10. Critical module contracts / قرارداد ماژول‌های مهم

### WebStructureInspector
- Components include ResourceStore, ResourceAnalyzer, Collector, DirectoryScanner, SensitiveScanner, Grabber, TreeBuilder, UIManager, Provider and Scanner.
- Passive Collector observes DOM/Performance resources and persists observations; it must not validate/fetch merely because it sees a URL.
- Extensionless paths are endpoints unless evidence establishes file/directory. Known page extensions are pages; static-resource extensions are file-like.
- TreeBuilder infers directory parents only from file/directory evidence. API routes remain route/address nodes.
- DirectoryScanner and Grabber are explicit bounded operations under configured scope.
- Preserve tree/page scroll and search focus/caret on refresh.
- Grabber is a distinct workflow. Never change it as a side effect of unrelated tasks.
- SiteIntelligence aggregates/links data; it is not the module's replacement scanner.

### SensitiveDataInspector
- Passive current-page watcher plus separate subscription to ResourceScanner/SiteIntelligence managed `resource:content` events.
- Current page observation includes initial content, MutationObserver and form/input change events.
- Both sources feed the same detector engine.
- No independent duplicate GET requests.
- Preserve `CurrentPage` source tag.
- Persist Key+Value and minimal source metadata only; never full page/response bodies or excerpts.
- Values should be masked until explicitly revealed where supported.
- Email/phone detection was explicitly excluded unless user changes that requirement.

### DebugModeInspector
- Viewer and Business are one feature; Business is a mandatory dependency.
- Business initializes before Viewer, remains available as a passive service, and Viewer holds a direct Business reference.
- Watcher passively observes current page DOM and managed response content; no crawl or independent network request.
- Scanner/Analyzer consumes observation data and performs analysis; it is not an independent automatic scanner lifecycle.
- Viewer displays persisted findings and requests Deep Analyze/Clear Data through Business, then refreshes from Provider.
- Provider owns durable domain/hostname-scoped findings.
- Findings are security/diagnostic events, not HTTP traffic, raw response bodies, page content or resource inventory.
- Do not change ResourceScanner, Grabber or WebStructure as a side effect of DebugMode work.
- DebugMode must not change global AIH diagnostics level.
- Deep Analyze uses controlled diagnostic paths/routes. Never send destructive methods to real application routes. Re-check current Scanner source and limits before changing probes.
- Preserve report sections/order/categories unless explicitly asked.

### APIAnalyzer
- Passive network/API observation; scope includes same-site and related subdomains as implemented.
- Normalize endpoint identity by removing query strings where current source specifies.
- Do not add active endpoint probing without explicit request.

## 11. Local Agent / Agent محلی

`Agent/` is a Python/FastAPI service using SQLAlchemy. Current README documents:
- SQLite default; optional MySQL and Microsoft SQL Server.
- Default bind `127.0.0.1:8787`.
- Base API endpoint `http://127.0.0.1:8787/api/v1`.
- Bearer token generated on first run and saved in `.agent-token`, unless configured.
- HTTP API and persistent WebSocket support.
- Exact Origin allowlist when an Origin header is supplied.
- No automatic synchronization, replication or GM migration.

Use `Agent/README.md` as the operational source for exact Python commands, environment variables, DB URLs and endpoint contract. Keep .env, token files and DB credentials private. Do not expose the dev listener publicly without HTTPS, firewall/reverse proxy and deliberate auth/origin policy.

`CloudBackend/` contains earlier Cloudflare/D1, PHP and ASP.NET event-ingestion/sync examples. Its README describes a different contract from the current WebAPI/WebSocket adapter design. Treat it as historical sample material, not the current active adapter architecture.

## 12. Settings and UI / تنظیمات و رابط

Current Settings manifest entries:
- GeneralUI
- SitesUI
- ModulesUI
- DataManagerUI
- StorageUI
- WebAPIStorageUI
- WebStructureInspectorUI
- AssetVersionsUI
- RequestLogsUI

Rules:
- Settings is a permanent menu entry and its separator remains visible.
- Configured Sites are global/shared, not per-tab.
- Root domains and wildcard subdomains are supported by the site-rule design.
- Empty enabled-module list means no modules run.
- Module execution controls are separate from passive always-on observers.
- Internal viewers/providers should not appear as independent top-level modules unless explicitly intended.

## 13. Install and validation / نصب و بررسی

Install:
1. Install Tampermonkey.
2. Open the raw userscript: https://raw.githubusercontent.com/libertyir/TamperMonkeyAddOns/main/AnonymousInspectorHub/AnonymousInspectorHub.user.js
3. Review metadata/permissions and install.
4. Visit an HTTP/HTTPS page and open the floating AIH button or Tampermonkey menu command.
5. Configure site rules, modules and operational adapter.

Update:
- AssetManager compares the remote manifest and cached versions.
- Userscript metadata version, bootstrap @require versions and AssetManifest version are separate.
- Changed AssetManager-loaded source requires its own asset version bump and Manifest Version increment.
- ForceLoad remains unchanged unless requested.

Validation checklist:
- Parse changed JS and JSON.
- Verify every declared manifest path exists and required components are registered.
- Check descriptor component order and direct required dependencies.
- Re-fetch changed GitHub files after write.
- Test actual browser lifecycle before claiming runtime success.
- For network flows inspect requests/scope; for storage test connection/CRUD/reload persistence.
- For docs test links, JSON catalog, language switch, search and mobile layout.

## 14. Security boundaries / مرزهای امنیتی

- Use only on authorized sites.
- Passive observation must not silently become active crawling.
- Bound requests by scope, method, count, timeout and response size.
- Never send destructive HTTP methods to real application paths.
- Do not persist raw response bodies, page contents, credentials or sensitive values in logs.
- Treat 403/404 and conventional diagnostic routes as evidence signals, not automatic proof of vulnerability.
- Keep tokens, .env, local DBs and secrets out of Git.

## 15. Development history / تاریخچهٔ توسعه

This is a milestone history. It does not imply every intermediate design remains active; current source wins.

### Foundation — Modular hub
- Created the Tampermonkey hub, module registration, common UI, settings and domain rules.
- Expanded WebStructureInspector into a major resource discovery/tree feature.

پایه‌گذاری هاب Tampermonkey، ثبت ماژول‌ها، رابط مشترک، تنظیمات و قوانین دامنه انجام شد. WebStructureInspector به قابلیت اصلی جمع‌آوری و نمایش ساختار منابع تبدیل شد.

### 2026-11-07 — Storage and temporary resource cache
- Added Storage UI for application records/metadata.
- Added temporary text resource cache, expiry cleanup and lighter tree projections.
- Routed GM operations through Framework facade.

مدیریت Storage، cache موقت منابع متنی، پاک‌سازی زمان‌دار و projection سبک‌تر Tree اضافه شد. دسترسی GM از طریق Framework یکپارچه شد.

### 2026-11-08 — AssetManager and component lifecycle
- Introduced manifest-driven AssetManager version checks/cache.
- Clarified component loading versus scanner execution.
- Added internal Plain Text and Image viewers and refined scanner/cache/menu behavior.

AssetManager و cache مبتنی بر Manifest اضافه شدند. جدایی بارگذاری component از اجرای Scanner تثبیت و Viewerهای داخلی متن/تصویر ایجاد شدند.

### 2026-11-14 — Startup, Git, Sensitive Data and Grabber
- Investigated Kernel startup, sandbox/CSP and cross-realm ArrayBuffer issues.
- Added GitHub remote inspection to GitConfig Viewer.
- Started SensitiveDataInspector and refined Grabber scope, redirects and progress.
- Added Firefox Tampermonkey JavaScript sandbox metadata.

مشکلات Kernel، sandbox/CSP و ArrayBuffer بین realmها بررسی شد. قابلیت بررسی GitHub remote، SensitiveDataInspector و اصلاحات Grabber اضافه شدند.

### 2026-11-29 — Passive WebStructure and lifecycle
- Passive Collector stopped initiating validation requests merely from URL observation.
- Route/file/page classification and tree ordering were improved.
- UI refresh preserves scroll and search focus/caret.
- Refined persistent modules, lazy Viewer activation, cached-result eligibility and internal viewer visibility.

Collector passive دیگر فقط به‌دلیل مشاهدهٔ URL درخواست اعتبارسنجی نمی‌فرستد. تفکیک route/file/page، ترتیب Tree، حفظ وضعیت UI و چرخهٔ عمر ماژول‌ها/Viewer اصلاح شد.

### 2026-11-30 — Central response validation
- Added semantic classification for Soft 404/403, login pages and content similarity while retaining raw HTTP status.
- Added bounded validation content reads and module validator extension point.
- Some module-specific validators remain incremental placeholders.

طبقه‌بندی معنایی Soft 404/403، صفحات ورود و شباهت محتوا اضافه شد؛ Status خام HTTP حفظ شد. برخی Validatorهای اختصاصی هنوز مرحله‌ای/placeholder هستند.

### 2026-12-09 — GM memory investigation
- User tests confirmed very large GM storage can increase browser memory even without reading payloads.
- Reaffirmed GM for small base config and AssetManager cache; operational data uses selected adapter.

آزمایش کاربر نشان داد حجم زیاد GM حتی بدون خواندن payload می‌تواند مصرف حافظهٔ مرورگر را بالا ببرد. جدایی تنظیمات پایه از دادهٔ عملیاتی تثبیت شد.

### 2026-12-11 — Sensitive Data validation and persistence
- Tightened detector validation and reduced false positives; corrected cryptocurrency/address validation and removed the unrequested Ripple public-address detection path.
- Added key-value SensitiveData persistence with separate source metadata and current-site restore/clear behavior.
- Expanded passive managed-content delivery and independent CurrentPage monitoring; added Git remote URL detection and Plesk test-page signature detection.

در ۱۱ دسامبر اعتبارسنجی Detectorها دقیق‌تر شد و False Positive کاهش یافت؛ ساختار ذخیره‌سازی Key/Value با Source جدا شد؛ بازیابی و پاک‌سازی به سایت جاری محدود شد؛ پایش CurrentPage و محتوای مدیریت‌شده گسترش یافت و تشخیص Git remote و صفحهٔ تست Plesk اضافه شد.

### 2026-12-12/13 — Diagnostics and DebugMode
- Separated developer Debug logs into a short-lived bounded in-memory buffer; not persisted.
- Removed DebugMode's global Diagnostics level side effect and excluded internal AIH logs from target-site reports.
- Refined DebugMode into passive Watcher, Analyzer/Scanner, Provider, Business and Viewer components.
- Fixed passive-only scanner queue/cache lifecycle and passive observer ModuleManager result-cache behavior.
- Fixed Viewer menu eligibility for a passive analyzer.
- Made Business a required Viewer dependency, initialized before Viewer, kept alive, and called directly by Viewer.
- Latest audited manifest: 1.1.250, ForceLoad false. The bilingual documentation site, project landing page, searchable 27-module catalog and local SVG icon set were published on 2026-12-13. The full commit chronology is linked from `help/history.html`.

لاگ‌های Debug توسعه به بافر کوتاه‌عمر و غیرپایدار جدا منتقل شدند. اثر جانبی تغییر Diagnostics سراسری از DebugMode حذف شد. معماری passive و نقش Watcher/Analyzer/Provider/Business/Viewer اصلاح شد. مشکلات چرخهٔ عمر passive و وابستگی الزامی Viewer به Business رفع شد. راهنمای دوزبانه، صفحهٔ اصلی پروژه، فهرست جست‌وجوپذیر ۲۷ ماژول و آیکون‌های SVG محلی نیز در ۱۳ دسامبر منتشر شدند. تاریخچهٔ commitها در `help/history.html` آمده است. آخرین Manifest بررسی‌شده 1.1.250 و ForceLoad برابر false است.

## 16. Known caveats / موارد نیازمند توجه

- Actual Tampermonkey/browser integration must be tested in the browser; static checks are not runtime proof.
- Older CloudBackend examples use a different sync contract from current WebAPI/WebSocket.
- IndexedDB/Volatile/RestSync/SyncManager files exist; audit usage before removal or describing them as active.
- Some descriptors have sparse metadata; keep the bilingual module catalog synchronized with source.
- Early product motivation is not fully represented in the retrievable history; do not invent missing events.
- The documentation website is static and does not alter runtime behavior.

## 17. Resume procedure / روش ادامه در گفتگوی بعدی

1. Read this file.
2. Fetch latest main, manifest and exact target source.
3. Confirm scope; avoid unrelated changes.
4. Preserve passive/active separation and storage boundaries.
5. For module changes, inspect descriptor, component lifecycle, Provider and UI together.
6. For Viewer/Business features, keep required direct dependency and initialization order.
7. Update runtime asset versions only when runtime source changes.
8. Re-fetch and validate changes.
9. Report browser-test limitations honestly.
10. Update this memory only with verified decisions and changes.

---
End of canonical project memory.
