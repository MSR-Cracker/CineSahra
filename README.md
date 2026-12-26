# CineSahra

منصة مشاهدة جماعية متزامنة مع ترجمة شات تلقائية لكل مشاهد بلغته.
Synchronized watch parties with automatic per viewer chat translation.

Live: https://cinesahra.pages.dev

## المميزات / Features

- غرف عامة وخاصة محمية برقم سري يتحقق منه السيرفر (PBKDF2) عبر Cloudflare Pages Function، وتنتهي بعد 3 أيام.
- مزامنة دقيقة: معايرة فرق ساعة السيرفر عبر `.info/serverTimeOffset` في Firebase، وتصحيح انحراف تدريجي بتعديل السرعة مؤقتًا للفروق الصغيرة وseek للفروق الأكبر من 1.5 ثانية.
- ترجمة شات تلقائية: كل رسالة تُترجم للغة واجهة كل مشاهد (عربي/إنجليزي/إندونيسي في نفس الغرفة)، مع كاش مشترك في قاعدة البيانات وإمكانية إظهار الأصل.
- واجهة بثماني لغات: ar, en, id, es, fr, de, pt, tr، الافتراضي من لغة الجهاز، واتجاه RTL/LTR تلقائي.
- مشغّل HLS/DASH/ملفات مباشرة مع بروكسي بث داخلي (`/api/stream`) محمي ضد SSRF للروابط المقيدة بـ CORS.
- هوية مجهولة عبر Firebase Anonymous Auth، من غير تسجيل تقليدي.
- PWA قابل للتثبيت، وصفحة هبوط بـ Canvas ثلاثي الأبعاد يحترم `prefers-reduced-motion`.

## البنية / Architecture

```
src/
  App.tsx               توجيه بسيط: / هبوط، /app لوبي، /room/:code غرفة
  components/
    Landing.tsx         صفحة الهبوط حسب نظام التصميم
    Lobby.tsx           الغرف العامة وغرفي والإنشاء والانضمام بكود
    Room.tsx            المشغّل والمزامنة والأعضاء والشات المترجم
    Canvas3D.tsx        نجوم ثلاثية الأبعاد مع parallax
    ui.tsx              Reveal وTaglineReveal ومبدّل اللغة
  lib/
    i18n.ts             القواميس الثمانية وكشف اللغة والاتجاه
    sync.ts             منطق مزامنة نقي قابل للاختبار
    translateCore.ts    منطق الترجمة (MyMemory) مشترك بين Functions والتطوير
    backend.ts         طبقة بيانات Firebase والهوية المجهولة والبروفايل
    joinCore.ts        التحقق من الرقم السري على السيرفر
    player/             محرك HLS/DASH وبروكسي البث وتصنيف الروابط
functions/api/
  stream.ts             بروكسي البث على Cloudflare Pages
  stream/p/[[path]].ts  وضع المسار لبث DASH
  translate.ts          ترجمة الشات على Cloudflare Pages
  join-room.ts          الانضمام لغرف الرقم السري على Cloudflare Pages
database.rules.json     قواعد أمان Firebase Realtime Database
MIGRATION.md            نموذج البيانات وقرارات الأمان
test/                   اختبارات Vitest للمزامنة والترجمة وi18n والانضمام
```

قاعدة البيانات: Firebase Realtime Database (مشروع `cinesahra-app`) بعقد
`profiles`, `roomIndex`, `rooms`, `roomSecrets` وقواعد أمان في
`database.rules.json`. هاش الرقم السري في `roomSecrets` غير قابل للقراءة
من أي عميل، والانضمام لغرف الرقم السري يمر فقط عبر `/api/join-room`.
التفاصيل في `MIGRATION.md`.

## التشغيل محليًا / Local development

```bash
npm install
cp .env.example .env.local   # ثم املأ القيم
npm run dev                  # http://localhost:5000
```

متغيرات البيئة:

| المتغير | الوصف |
|---|---|
| `VITE_FIREBASE_API_KEY` | مفتاح Firebase العام للويب (معرّف عام، قواعد الأمان تحمي البيانات) |
| `VITE_FIREBASE_AUTH_DOMAIN` | نطاق Firebase Auth |
| `VITE_FIREBASE_DATABASE_URL` | رابط Realtime Database |
| `VITE_FIREBASE_PROJECT_ID` | معرّف مشروع Firebase |
| `VITE_FIREBASE_APP_ID` | معرّف تطبيق الويب |
| `FIREBASE_SERVICE_ACCOUNT` | سر Cloudflare Pages فقط (JSON حساب خدمة) لانضمام غرف الرقم السري. لا يوضع في الكود أو Git أبدًا. |

في التطوير المحلي يعمل `/api/stream` و`/api/translate` و`/api/join-room` من نفس كود الإنتاج عبر إضافة Vite.

## الفحص / Checks

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

## النشر / Deployment

Cloudflare Pages: أمر البناء `npm run build` ومجلد الإخراج `dist`،
مع ضبط متغيرات `VITE_FIREBASE_*` وسر `FIREBASE_SERVICE_ACCOUNT` في إعدادات المشروع. مجلد `functions/` يُنشر تلقائيًا
كـ Pages Functions، و`public/_headers` و`public/_redirects` يضبطان الأمان والتوجيه.

## ملاحظات تصميم / Design notes

- نظام التصميم من ملف `landing-page-design`: خلفيات داكنة مسطحة، لون مميز واحد
  (عنبري دافئ `#F2A93B` على أسود)، مقياس خطوط Tailwind فقط، حركة
  `cubic-bezier(0.22, 1, 0.36, 1)`، وقسم tagline reveal إلزامي.
- الخط الأساسي Manrope. استثناء عملي موثّق: Cairo للعربية لأن Manrope لا يدعم
  الحروف العربية، فيُستخدم Cairo تلقائيًا عند تفعيل العربية.
- الأيقونات من Phosphor.
