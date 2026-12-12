# راهنمای پروژه‌های TamperMonkeyAddOns

این راهنما بر اساس ساختار و فایل‌های موجود در شاخه `main` مخزن تهیه شده است.

- صفحه راهنما: https://libertyir.github.io/TamperMonkeyAddOns/index.html
- مخزن: https://github.com/libertyir/TamperMonkeyAddOns

## فهرست پروژه‌ها

| پروژه | کاربرد | نصب |
|---|---|---|
| Anonymous Inspector Hub | هاب ماژولار مشاهده منابع، تحلیل API، بررسی افشاها و یافته‌های امنیتی | [Install](https://raw.githubusercontent.com/libertyir/TamperMonkeyAddOns/main/AnonymousInspectorHub/AnonymousInspectorHub.user.js) |
| ChatGPT Manager | مدیریت گفتگوها و Projects حساب ChatGPT | [Install](https://raw.githubusercontent.com/libertyir/TamperMonkeyAddOns/main/ChatGPTManager/ChatGPTManager.user.js) |
| DS_Store Finder & Viewer | خواندن و نمایش ورودی‌های فایل .DS_Store | [Install](https://raw.githubusercontent.com/libertyir/TamperMonkeyAddOns/main/Simples/DS_Store-Viewer.js) |
| Git Config Inspector | بررسی فایل .git/config در مسیر جاری | [Install](https://raw.githubusercontent.com/libertyir/TamperMonkeyAddOns/main/Simples/GitConfigInspector.js) |
| TradingView GoPro Dialog Remover | بستن پنجره ارتقا به GoPro در صفحات Chart | [Install](https://raw.githubusercontent.com/libertyir/TamperMonkeyAddOns/main/Tradingview/TradingviewGoproRemove.js) |

## نصب عمومی

1. افزونه [Tampermonkey](https://www.tampermonkey.net/) را نصب و فعال کنید.
2. لینک Install پروژه موردنظر را باز کنید.
3. در صفحه Tampermonkey گزینه Install را انتخاب کنید.
4. در Dashboard بررسی کنید اسکریپت Enabled باشد.
5. صفحه هدف را Refresh کنید.

اسکریپت‌ها را فقط از مخزن قابل اعتماد نصب کنید و پیش از تأیید مجوزها، metadata و کد را بررسی کنید.

## Anonymous Inspector Hub

### شروع سریع

1. [Userscript AIH](https://raw.githubusercontent.com/libertyir/TamperMonkeyAddOns/main/AnonymousInspectorHub/AnonymousInspectorHub.user.js) را نصب کنید.
2. در یک صفحه HTTP/HTTPS دکمه شناور AIH یا فرمان آن در منوی Tampermonkey را باز کنید.
3. در Settings قوانین سایت، ماژول‌ها و Data Provider را تنظیم کنید.
4. Viewer متناسب با منبع را برای نمایش جزئیات انتخاب کنید.
5. عملیات فعال را فقط با مجوز و در محدوده تعریف‌شده اجرا کنید.

### ذخیره‌سازی و اتصال

- **GM:** ذخیره‌سازی عملیاتی روی Tampermonkey.
- **Web API:** اتصال HTTP به Agent محلی یا API راه دور.
- **WebSocket:** اتصال پایدار به Agent سازگار.

تنظیمات پایه، تنظیمات ماژول‌ها، اطلاعات اتصال و cache مربوط به AssetManager در GM باقی می‌مانند. انتخاب Adapter جدید به معنی انتقال یا همگام‌سازی خودکار داده‌های قبلی نیست.

### Agent محلی

راهنمای دقیق: [Agent README](https://github.com/libertyir/TamperMonkeyAddOns/blob/main/AnonymousInspectorHub/Agent/README.md)

خلاصه نصب روی Windows PowerShell از پوشه `AnonymousInspectorHub/Agent`:

```powershell
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
python run.py
```

Agent به‌صورت پیش‌فرض روی `127.0.0.1:8787` اجرا می‌شود. در اولین اجرا Bearer token تولید و در فایل خصوصی `.agent-token` ذخیره می‌شود. در AIH آدرس `http://127.0.0.1:8787/api/v1` و token را تنظیم کنید. SQLite پیش‌فرض است؛ MySQL و SQL Server گزینه‌های اختیاری‌اند.

AIH را فقط روی سایت‌های متعلق به خود یا دارای مجوز بررسی اجرا کنید. Agent محلی را بدون HTTPS و سیاست امنیتی مشخص روی شبکه عمومی قرار ندهید.

## ChatGPT Manager

ChatGPT Manager یک برنامه سمت مرورگر برای مدیریت گفتگوها و Projects حساب ChatGPT است. دو شیوه اجرا دارد:

- **Tampermonkey dialog:** فرمان ChatGPT Manager از منوی Tampermonkey پنجره برنامه را روی صفحه فعلی باز می‌کند.
- **Standalone:** [صفحه مستقل](https://libertyir.github.io/TamperMonkeyAddOns/ChatGPTManager/Index.html) رابط برنامه را اجرا می‌کند.

### اتصال سریع

1. [Userscript](https://raw.githubusercontent.com/libertyir/TamperMonkeyAddOns/main/ChatGPTManager/ChatGPTManager.user.js) را نصب و فعال کنید.
2. یک تب [ChatGPT](https://chatgpt.com/) باز کنید و وارد حساب شوید.
3. تب ChatGPT را باز نگه دارید تا Broker احراز هویت‌شده در دسترس باشد.
4. از منوی Tampermonkey گزینه **ChatGPT Manager** را انتخاب کنید یا صفحه مستقل را باز کنید.
5. برای عملیات حساب، اتصال Broker باید برقرار باشد.

### قابلیت‌ها

- مشاهده، جست‌وجو و فیلتر گفتگوهای فعال و آرشیوشده.
- بایگانی، بازیابی، تغییر نام، حذف و انتقال گفتگوها؛ عملیات گروهی.
- مشاهده، ساخت، تغییر نام و حذف Projects.
- انتخاب پروژه مقصد برای انتقال گفتگو.
- نمایش پیشرفت عملیات و خطاها.
- رابط فارسی/انگلیسی و تنظیمات ظاهر.

### معماری و امنیت

تب واردشده ChatGPT نقش Broker را دارد و درخواست‌های مجاز را با نشست همان تب به endpointهای داخلی وب ChatGPT می‌فرستد. این ابزار از OpenAI Public API استفاده نمی‌کند. endpointهای داخلی رسمی یا پایدار نیستند و ممکن است تغییر کنند.

توکن نشست نباید در GM Storage، localStorage، DOM، لاگ یا پیام‌های Bridge ذخیره یا افشا شود. در خطاهای احراز هویت 401/403 عملیات حساب باید متوقف شود و نیاز به اتصال مجدد اعلام شود. عملیات حذف گفتگو یا پروژه را با دقت انجام دهید.

## ابزارهای مستقل Simples

### DS_Store Finder & Viewer
فایل `.DS_Store` مسیر جاری را دریافت و ساختار آن را parse می‌کند؛ اگر ورودی معتبری پیدا کند، آیکون 📂 نمایش می‌دهد و فهرست نام‌ها را در پنجره باز می‌کند. این اسکریپت از کتابخانه Kaitai از jsDelivr استفاده می‌کند و مستقل از AIH است.

### Git Config Inspector
مسیر نسبی `.git/config` را با درخواست same-origin بررسی می‌کند. اندازه فایل را محدود می‌کند، ساختار section و key/value را اعتبارسنجی می‌کند و در صورت تطبیق، پنجره‌ای برای مشاهده و کپی محتوا نمایش می‌دهد.

## TradingView GoPro Dialog Remover

این اسکریپت فقط روی مسیرهای `https://www.tradingview.com/chart/*` فعال است. هر پنج ثانیه وجود پنجره‌ای با شناسه dialog مرتبط با GoPro را بررسی و در صورت یافتن، آن را حذف می‌کند.

## عیب‌یابی

- منوی Tampermonkey وجود ندارد: فعال بودن افزونه و Enabled بودن اسکریپت را بررسی و صفحه را Refresh کنید.
- AIH راه‌اندازی نمی‌شود: Console را بررسی و در صورت نیاز Asset Cache را از Settings تازه‌سازی کنید.
- ChatGPT Manager متصل نیست: تب ChatGPT را باز، وارد حساب شوید و تب را باز نگه دارید تا Broker heartbeat فعال باشد.
- فهرست گفتگوها یا Projects ناقص است: endpointهای داخلی ChatGPT ممکن است تغییر کرده باشند؛ پاسخ واقعی و redacted لازم است و نباید قرارداد صفحه‌بندی حدس زده شود.
- اسکریپت مستقل اجرا نمی‌شود: مقدار `@match` و مسیر صفحه را با دامنه فعلی مقایسه کنید.

## English summary

Install Tampermonkey, open the relevant raw `.user.js` link above, approve installation, enable the script and reload the target page. AIH is a modular website inspection hub; ChatGPT Manager manages account conversations and Projects through a broker running in a signed-in ChatGPT tab; the Simples scripts inspect exposed `.DS_Store` and Git config artifacts; the TradingView script removes GoPro upgrade dialogs on chart pages. Read each project's security notes before use.
