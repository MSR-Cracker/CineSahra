# CineSahra

منصة مشاهدة جماعية متزامنة مع ترجمة شات تلقائية لكل مشاهد بلغته.
Synchronized watch parties with automatic per viewer chat translation.

Live: https://cinesahra.pages.dev

## المميزات / Features

- غرف عامة وخاصة محمية برقم سري يتحقق منه السيرفر بقيمة مشفرة (bcrypt)، وتنتهي بعد 3 أيام.
- مزامنة دقيقة: معايرة فرق ساعة السيرفر عبر `server_now` RPC بعدة عينات ووسيط، وتصحيح انحراف تدريجي بتعديل السرعة مؤقتًا للفروق الصغيرة وseek للفروق الأكبر من 1.5 ثانية.
- ترجمة شات تلقائية: كل رسالة تُترجم للغة واجهة كل مشاهد (عربي/إنجليزي/إندونيسي في نفس الغرفة)، مع كاش مشترك في `message_translations` وإمكانية إظهار الأصل.
- واجهة بثماني لغات: ar, en, id, es, fr, de, pt, tr، الافتراضي من لغة الجهاز، واتجاه RTL/LTR تلقائي.
- مشغّل HLS/DASH/ملفات مباشرة مع بروكسي بث داخلي (`/api/stream`) محمي ضد SSRF للروابط المقيدة بـ CORS.
- هوية مجهولة عبر Supabase Anonymous Auth، من غير تسجيل تقليدي.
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
    supabase.ts         العميل والهوية المجهولة والبروفايل
    player/             محرك HLS/DASH وبروكسي البث وتصنيف الروابط
functions/api/
  stream.ts             بروكسي البث على Cloudflare Pages
  stream/p/[[path]].ts  وضع المسار لبث DASH
  translate.ts          ترجمة الشات على Cloudflare Pages
supabase/schema.sql     مخطط قاعدة البيانات كاملًا مع RLS وRPCs وRealtime
test/                   اختبارات Vitest للمزامنة والترجمة وi18n
```

قاعدة البيانات: `profiles`, `rooms`, `room_members`, `messages`, `message_translations`
مع Row Level Security على كل جدول، ودوال `join_room` (تحقق PIN على السيرفر)
و`server_now` (معايرة الساعة)، وRealtime على الغرف والأعضاء والرسائل والترجمات.
عمود `pin_hash` غير مكشوف للعميل أبدًا بصلاحيات أعمدة منفصلة.

## التشغيل محليًا / Local development

```bash
npm install
cp .env.example .env.local   # ثم املأ القيم
npm run dev                  # http://localhost:5000
```

متغيرات البيئة:

| المتغير | الوصف |
|---|---|
| `VITE_SUPABASE_URL` | رابط مشروع Supabase |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | المفتاح العام publishable، آمن للواجهة لأن RLS يحمي البيانات. لا تضع مفتاح secret أبدًا. |

في التطوير المحلي يعمل `/api/stream` و`/api/translate` من نفس كود الإنتاج عبر إضافة Vite.

## الفحص / Checks

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

## النشر / Deployment

Cloudflare Pages: أمر البناء `npm run build` ومجلد الإخراج `dist`،
مع ضبط متغيري البيئة أعلاه في إعدادات المشروع. مجلد `functions/` يُنشر تلقائيًا
كـ Pages Functions، و`public/_headers` و`public/_redirects` يضبطان الأمان والتوجيه.

## ملاحظات تصميم / Design notes

- نظام التصميم من ملف `landing-page-design`: خلفيات داكنة مسطحة، لون مميز واحد
  (عنبري دافئ `#F2A93B` على أسود)، مقياس خطوط Tailwind فقط، حركة
  `cubic-bezier(0.22, 1, 0.36, 1)`، وقسم tagline reveal إلزامي.
- الخط الأساسي Manrope. استثناء عملي موثّق: Cairo للعربية لأن Manrope لا يدعم
  الحروف العربية، فيُستخدم Cairo تلقائيًا عند تفعيل العربية.
- الأيقونات من Phosphor.
