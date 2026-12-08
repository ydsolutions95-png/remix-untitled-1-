# خطة الاختبار والتحقق — FARMER TRUST ERP

## 1. الاختبارات الثابتة والأمنية
- `npm run lint` (`tsc --noEmit`): صفر أخطاء أنواع عبر الواجهة والخادم والاختبارات.
- `npx eslint firestore.rules`: التحقق الآلي من قواعد أمان Firestore عبر `@firebase/eslint-plugin-security-rules`.

## 2. اختبارات الوحدة والتكامل (`npm test`)
- `tests/accounting.test.ts`:
  - حساب إجماليات الفواتير وتعدد العملات والرسوم والعمولات.
  - توازن القيود اليومية، حساب الرصيد الافتتاحي المدور للفترة، واستبعاد المسودات من الأرصدة الرسمية.
  - حوكمة عدم تكرار العكس، وتحديث الأقساط عند التسوية، ومرتجعات المبيعات.
- `tests/repository.test.ts` و`tests/prisma.test.ts`:
  - تطابق `InMemoryErpRepository` و`PrismaErpRepository` وتقارير `verifyTenantDataParity`.
- `tests/offlineSync.test.ts`:
  - تخزين اللقطات والعمل دون اتصال، الطابور المحلي، وسجل المزامنة.
- `tests/security.test.ts`:
  - التوقيع والتحقق لرموز المصادقة، التشفير `AES-256-GCM` للنسخ الاحتياطي، والتحقق من RBAC.

## 3. التحقق من البناء والتشغيل
- `npm run build`: التحقق من تقسيم الحزم وعدم وجود أخطاء Vite/PWA أو تسرب أسرار.
