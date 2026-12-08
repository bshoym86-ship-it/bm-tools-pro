# BM Tools Pro

أداة إدارة حسابات Meta Business Manager مع نظام مستخدمين واشتراكات وبروكسي وبصمات (Fingerprints) متعددة الأجهزة.

## الهيكل (Project Structure)

```
bm-tools-pro/
├── server.js                ← الخادم الرئيسي (Express API)
├── package.json
├── lib/
│   ├── meta.js              ← واجهة Graph API الخاصة بـ Meta
│   ├── db.js                ← قاعدة البيانات (Supabase) + Fingerprints
│   ├── proxy.js             ← إدارة البروكسي
│   └── devices.js           ← فهرس البصمات +engine deterministic
│   └── ads.js               ← إنشاء الإعلانات (Campaign → AdSet → Creative → Ad)
├── public/
│   ├── index.html           ← واجهة المستخدم (تسجيل دخول + الأداة)
│   └── admin.html           ← لوحة الإدارة
├── supabase/
│   ├── config.jsonc
│   └── migrations/
│       ├── 20261207000000_init.sql  ← السكيما الأساسية
│       └── 20261207000100_account_devices.sql ← حسابات الأجهزة
└── supabase-schema.sql      ← نفس السكيما (تشغيل يدوي من SQL Editor)
```

## المتطلبات

- Node.js >= 22
- مشروع Supabase (已完成 إنشاؤه وربطه)
- Admin password (`ADMIN_PASSWORD` بيئة، الافتراضي `admin123`)

## متغيرات البيئة

| المتغير | الوصف |
|---|---|
| `SUPABASE_URL` | رابط مشروع Supabase |
| `SUPABASE_SERVICE_KEY` | مفتاح `service_role` (سري — لا يُرفع على GitHub) |
| `ADMIN_PASSWORD` | كلمة مرور لوحة الإدارة (الافتراضي `admin123` لو غير مضبوط) |
| `TEMP_LOGIN_EMAIL` | بريد دخول مؤقت للتجربة (اختياري — سيبه فاضي في الإنتاج) |
| `TEMP_LOGIN_PASSWORD` | كلمة مرور الدخول المؤقت |
| `TEMP_LOGIN_NAME` | الاسم الظاهر لحساب التجربة (اختياري) |
| `PORT` | بورت التشغيل (Railway يضبطه تلقائياً) |

> **دخول تجريبي مؤقت:** لو ضبطت `TEMP_LOGIN_EMAIL` و`TEMP_LOGIN_PASSWORD` تقدر تدخل الأداة بالبيانات دي فوراً.
> لو Supabase مربوط، الحساب بيتعمل/بيتظبط تلقائياً فيه؛ ولو مش مربوط، الأداة بتشتغل في وضع تجربة بالذاكرة (البيانات بتضيع بعد إعادة التشغيل).
> **امسح المتغيرين دول قبل النشر النهائي.**

## Fingerprint / Device System (نظام البصمات)

الجهاز/البصمة دي اللي بيفرها السيرفر مشクラブور اللي في بيانات الحساب. كل حساب يحصل على هوية ثابتة (Seed) لكنه بيخلي البصمة متماثلة coherently.

- **محركات البصمات:** `lib/devices.js` — deterministic engine seeded بـ `model|seed|locale|account`
- **العدادات المتاحة:** 13 نموذج (iOS: iPhone 15 Pro Max/15 Pro/15/14/13/SE 3، Android: S24 Ultra/S23 Ultra/S23/A54/A34, Pixel 8 Pro/8/7, Xiaomi 13, Redmi Note 12, OnePlus 11)
- **iOS/Safari:** UA + Accept-Language + Sec-Fetch-* — من غير Client Hints
- **Android/Chrome:** UA + `sec-ch-ua` coherent + platform + DPR + screen + WebGL + locale + timezone + hardware seeds
- **تعيين الحساب:** في كل صفحة Connection اختار "نوع الجهاز" → الأداة تبني UA + Client Hints + شاشة + لغة + توقيت + عتاد server-side
- **localStorage:** البصمة ديبت حفظت في `localStorage` و/server-side Supabase table `bm_account_devices`
- **Per-account override:** كل حساب ممكن له بصمة خاصة، وممكن يدورها على البصمة المشتركة أو مستقلة

### نقاط النهاية الخاصة بالأجهزة

| endpoint | الوصف |
|---|---|
| `GET /api/devices` | القائمة الكاملة للأجهزة المتاحة |
| `POST /api/device/preview` | عرض البصمة Derive من user-chosen values |
| `POST /api/devices/saved` | جلب البصمات المحفوظة في Supabase (يتحمل جدول غير migrated) |
| `POST /api/devices/save` | حفظ البصمة لحساب محدد |
| `POST /api/devices/delete` | حذف البصمة عن حساب |

## API Endpoints (نهائيات API)

### Auth

- `GET /api/meta` — Workout currencies + timezone names
- `POST /api/auth/login` — Login with email/password (admin creates users)
- `POST /api/auth/logout` — Logout
- `POST /api/auth/verify` — Verify session

### Businesses & Accounts

- `POST /api/businesses` — Fetch businesses (requires Meta auth)
- `POST /api/business/:id/data` — Fetch business data including ad accounts, billing, pages
- `POST /api/business/:id/accounts-list` — List owned + client ad accounts
- `POST /api/business/:id/create-account` — Create new ad account under business
- `POST /api/account/:id/update` — Advanced updater: permissions, spend cap, funding, business_info, extra JSON
- `POST /api/account/:id/details` — Read account details
- `POST /api/account/:id/execute` — Run: permissions → update → share with portfolio; before/after comparison
- `POST /api/account/:id/probe` — Test Meta response to param combinations (missing/wrong spend_cap)

### Devices (Fingerprints)

- `GET /api/devices` — List catalog devices
- `POST /api/device/preview` — Derive profile from UI choices
- `POST /api/devices/saved` — Saved per-account devices from Supabase
- `POST /api/devices/save` — Save device for account
- `POST /api/devices/delete` — Delete device override for account

### Auto-fill (Auto-fill)

- `POST /api/autofill` — USA pool (rotating) or randomuser.me fallback for non-US countries

### Ads Creation (إنشاء إعلانات)

- `POST /api/ads/accounts` — List ad accounts for authenticated user
- `POST /api/ads/pages` — List pages with access tokens (server-side)
- `POST /api/ads/posts` — List posts from a page
- `POST /api/ads/create` — Create campaign → adset → creative → ad with objectives, page/post, countries, gender, budget, age, active/paused mode; verification; per-device fingerprint

### Device & Account Fingerprint Persistence

- `POST /api/devices/saved` — List saved devices per user (falls back to localStorage if Supabase not migrated)
- `POST /api/devices/save` — Save account device: model + seed + country
- `POST /api/devices/delete` — Delete account device override

## قاعدة البيانات (Database)

The project uses Supabase. The base schema is in `supabase-schema.sql` and the new migration for account devices is `supabase/migrations/20261207000100_account_devices.sql`.

### Table: `bm_account_devices`

```sql
CREATE TABLE IF NOT EXISTS bm_account_devices (
  user_id        UUID NOT NULL REFERENCES bm_users(id) ON DELETE CASCADE,
  account_id     TEXT NOT NULL,
  device_model   TEXT NOT NULL,
  device_seed    TEXT NOT NULL,
  device_country TEXT,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, account_id)
);
ALTER TABLE bm_account_devices DISABLE ROW LEVEL SECURITY;
```

## التشغيل محلياً

```bash
npm install
# اضبط المتغيرات في البيئة ثم:
npm start
```

الخادم يعمل على `http://localhost:3000`

## النشر على Railway

```bash
railway link            # اختيار المشروع
railway service incredible-magic
railway up
```

## البروكسي

كل الطلبات بتاعة Meta بتخرج من خلال البروكسي المختار فعلياً (مش اتصال مباشر):

- `مباشر` → بدون بروكسي.
- `بروكسي خاص` → أي صيغة من الصيغ دي:
  - `http://user:pass@host:port`
  - `https://user:pass@host:port`
  - `socks5://user:pass@host:port` / `socks5h://...` / `socks4://...`
  - `host:port:user:pass`
  - `user:pass@host:port`
  - `host:port`
- `بروكسي الأداة` → لو الدولة ليها بروكسي مخصص في الإدارة، بيستخدمه هو الأول؛ غير كده بيستخدم relay الأساسي بصيغة `customer-{user}-cc-{country}`.

لو البروكسي مطلوب لكن الإعدادات ناقصة/غلط، الطلب بيفشل برسالة واضحة — مفيش fallback لاتصال مباشر.

من لوحة الإدارة → إعدادات الاتصال → **اختبار البروكسي** تقدر تتأكد من IP الخروج لأي دولة أو رابط مخصص.

## الاستخدام

- الأداة: `/` — تسجيل الدخول ببريد وكلمة مرور (ينشئها الأدمن).
- لوحة الإدارة: `/admin.html` — إدارة المستخدمين، البروكسي، الدول، وكلمة مرور الأدمن.
- تبويب "تحديث حساب إعلاني": يتضمن صلاحيات، حد صرف، وسيلة دفع، business_info fields + autofill, extra JSON, probe, verification logs
- تبويب "تشغيل الإعلان": Campaign → AdSet → Creative → Ad flow مع selection of page/post, countries, gender, budget, age, active/paused mode, verification
- كل steps الـ Meta calls بتوصل server-side device fingerprint (مبني من قبل الأداة مش forwarded من بيانات الحساب)
-=device selector/preview in connection card + per-account device overrides persisted in localStorage
- New ad creation tab with objectives, page/post selection, countries, gender, budget, age, active/paused mode, verification, per attached code
- Strong multi-device mobile fingerprint system where each account connection chooses a phone type and the tool builds coherent UA/fingerprints server-side
- Device headers applied inside `lib/meta.js` for graphGet, graphPost, graphGetAll, and gql
- Server orchestration endpoint `/api/account/:id/execute` for permissions → update → share with before/after comparison
- Server-side ad creation module `lib/ads.js` with page-token handling kept server-side
- Server-side autofill endpoint with USA pool + randomuser.me fallback for non-US