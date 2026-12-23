# Teeth Lab / تيث لاب

منصة طلب ومتابعة التعويضات السنية: طبيب الأسنان، مدير المخبر، الفني، ومدير المنصة.
العقد المرجعي للـ API هو [docs/dental-platform-swagger.yaml](docs/dental-platform-swagger.yaml).

## التشغيل

المتطلبات: Node.js 20 أو أحدث. لا يلزم تثبيت قاعدة بيانات (تُستخدم PostgreSQL مضمّنة PGlite).

```bash
npm run setup   # تثبيت الحزم
npm run demo    # بيانات تجريبية بمراحل مختلفة (اختياري، لقاعدة فارغة، والخادم متوقف)
npm run dev     # الخادم والواجهة معاً
```

| العنوان | المحتوى |
| --- | --- |
| http://localhost:5173 | الواجهة |
| http://localhost:4000/api/docs | Swagger UI |
| http://localhost:4000/api/v1 | الـ API |

### الحسابات التجريبية

كلمة المرور لجميعها هي قيمة `SEED_PASSWORD` (القيمة المحلية الافتراضية مكتوبة في [backend/.env.example](backend/.env.example)).

| الدور | البريد |
| --- | --- |
| مدير المنصة | admin@teethlab.test |
| طبيب أسنان | dentist@teethlab.test |
| مدير مخبر | lab@teethlab.test ، lab2@teethlab.test |
| فني | technician@teethlab.test ، technician2@teethlab.test |
| طبيب بانتظار الاعتماد | pending@teethlab.test |

هذه الحسابات للتطوير المحلي فقط.

## الأوامر

| الأمر | الوظيفة |
| --- | --- |
| `npm test` | اختبارات الدورة الكاملة مع مطابقة كل الردود لعقد Swagger |
| `npm run typecheck` | فحص الأنواع للطرفين |
| `npm run build` | بناء الطرفين |
| `npm start` | تشغيل النسخة المبنية (الخادم يقدّم الواجهة أيضاً على المنفذ 4000) |

`npm start` يعمل دون `NODE_ENV=production` بوضع تطوير. في هذه الحالة اضبط `FRONTEND_URL=http://localhost:4000` حتى يعود الدفع التجريبي إلى العنوان الصحيح.

## الإعدادات

انسخ `backend/.env.example` إلى `backend/.env`.

- **PostgreSQL حقيقي:** `docker compose up -d` ثم `DATABASE_URL=postgres://teethlab:teethlab@localhost:5433/teethlab`. تُطبَّق الترحيلات عند تشغيل الخادم في وضع التطوير، وفي الإنتاج: `npm run db:migrate --prefix backend`.
- **التخزين على S3:** `npm i @aws-sdk/client-s3 --prefix backend` ثم `STORAGE_DRIVER=s3` ومتغيرات `S3_*`.
- **Stripe:** دون `STRIPE_SECRET_KEY` تظهر صفحة دفع تجريبية محلية لا تحصّل أي مبلغ. للربط الفعلي اضبط `STRIPE_SECRET_KEY` و`STRIPE_WEBHOOK_SECRET`، ووجّه الـ webhook إلى `/api/v1/payments/stripe/webhook`. لا تُعتمد حالة الدفع إلا من الـ webhook.
- **الإنتاج (`NODE_ENV=production`):** يلزم `JWT_ACCESS_SECRET` و`JWT_REFRESH_SECRET` ومفاتيح Stripe وكلمة `SEED_PASSWORD` خاصة قبل تنفيذ البذر.

## البنية

```
backend/
  src/modules/       المسارات حسب المجال (auth, orders, marketplace, production, fulfillment, ...)
  src/serializers/   تشكيل الردود وفق العقد
  src/db/            المخطط (Drizzle) والترحيلات والبذر
  tests/             اختبار الدورة الكاملة + مدقق العقد
frontend/
  src/pages/         public, admin, dentist, lab, technician
  src/components/    ui, layout, domain, charts, brand
  src/api/           العميل والأنواع المولَّدة من Swagger (npm run api:types)
```
