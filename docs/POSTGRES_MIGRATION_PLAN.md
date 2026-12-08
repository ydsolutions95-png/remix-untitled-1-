# خطة الانتقال المنظم إلى PostgreSQL (المرحلة الثالثة)

## 1. المبادئ الأساسية للانتقال
- **الاحتفاظ بـ Firestore أثناء الانتقال**: يبقى Firestore نشطاً ويعمل دون أي تعطيل للواجهة الأمامية أو الحفظ دون اتصال طوال فترة الترحيل والتحقق.
- **عدم تغيير أسماء الجداول أو الحقول**: تم الحفاظ على أسماء المجموعات (25 جدولاً) وأسماء الحقول (`orgId`, `branchId`, `refNo`, `entryNo`, `deletedAt`, إلخ) مطابقة 1:1 لما هو في Firestore و TypeScript.
- **طبقة Repository مستقلة**: واجهة `ErpDataRepository` في `src/repositories/types.ts` تفصل منطق الأعمال عن قاعدة البيانات، مع تنفيذين:
  - `FirestoreErpRepository` (النشط حالياً في المتصفح والبيئة السحابية).
  - `PrismaErpRepository` (الخادم / Node.js المتصل بـ PostgreSQL عبر Prisma).

## 2. توثيق الجداول الفرعية والتعديلات البنيوية المبررة
لم يتم تغيير أسماء الجداول الأساسية أو حقولها. التوسعات الوحيدة المضافة في PostgreSQL لتطبيق العلاقات والمفاتيح الأجنبية:
1. **`invoice_cash_lines` و `invoice_credit_lines`**:
   - **السبب**: تفكيك مصفوفات `cashLines` و `creditLines` داخل `invoices` إلى جداول علائقية بمفتاح أجنبي `invoiceId` (`ON DELETE CASCADE`) وقيم `DECIMAL(18, 4)` و `DECIMAL(18, 6)` لأسعار الصرف والكميات.
   - **الأثر**: `PrismaErpRepository` يعيد تجميعها تلقائياً عند القراءة كـ `cashLines` و `creditLines`، مما يحافظ على تطابق 100% مع كود التطبيق وفحص التطابق (`verifyTenantDataParity`).
2. **`journal_entry_lines`**:
   - **السبب**: تفكيك سطور القيود `lines` مع ربط كل سطر بجدول `chart_accounts` (`accountId`) والاحتفاظ بعملة وسعر صرف على مستوى السطر (`currencyCode`, `exchangeRate`).
   - **الأثر**: منع إدراج قيد يشير إلى حساب غير موجود مع الحفاظ على بنية `JournalEntry` المتوقعة.
3. **`loan_installments` و `loan_repayments`**:
   - **السبب**: تمثيل أقساط وسدادات القروض علائقياً بمفتاح أجنبي `loanId`.
   - **الأثر**: شفاف تماماً لطبقة المستودع (`PrismaErpRepository`).
4. **`user_private_info`**:
   - **السبب**: مطابقة المسار الفرعي `/users/{uid}/private/info` في Firestore لعزل البيانات الشخصية للمستخدم.
5. **توافق المعرّفات (`String @id @default(uuid())`)**:
   - **السبب**: السجلات الجديدة تولّد UUID v4 تلقائياً، بينما تسمح نوعية النص بترحيل السجلات المرجعية القديمة من Firestore (مثل `cur_yer`, `acc_1101`, `farmer_trust_main`, ومعرّفات Firebase Auth) دون فقدان أو كسر المفاتيح الأجنبية.

## 3. خطوات التشغيل المحلي مع PostgreSQL و Prisma
1. نسخ `.env.example` إلى `.env` وضبط `DATABASE_URL` لخادم PostgreSQL المحلي.
2. توليد العميل وتطبيق الترحيلات غير التدميرية (لا تحذف البيانات):
   - `npm run db:generate`
   - `npm run db:migrate:deploy`
3. تعبئة بيانات التطوير (لبيئات التطوير فقط — محمي ضد التشغيل في `production`):
   - `npm run db:seed`
4. مزامنة شركة محددة والتحقق من تطابق البيانات بين Firestore و PostgreSQL:
   - استدعاء `syncTenantToRepository(firestoreErpRepository, prismaErpRepository, orgId)` ثم التحقق من أن `parity.isFullyMatched === true`.

## 4. خطة إيقاف Firestore (مستقلة — لا تُنفذ إلا بعد موافقة صريحة)
لن يتم حذف أو تعطيل Firestore الآن. خطة الإيقاف المستقبلية بعد اكتمال الانتقال:
1. **شرط التحقق المسبق**: تشغيل `verifyTenantDataParity` لكل شركة (`orgId`) والتأكد من `isFullyMatched === true` لمدة لا تقل عن 7 أيام من التشغيل المزدوج.
2. **تجميد الكتابة على Firestore**: تحويل Firestore Rules إلى وضع القراءة فقط (`allow write: if false;`) كفترة مراقبة انتقالية، مع تحويل القراءة والكتابة بالكامل إلى واجهة API تستخدم `PrismaErpRepository`.
3. **النسخ الاحتياطي الأرشيفي**: أخذ نسخة JSON كاملة (`exportFullBackupJson`) ولقطة تصدير من Firestore قبل أي إزالة.
4. **موافقة صريحة وإيقاف**: بعد موافقة مالك النظام الصريحة كتابياً، يتم إزالة مستمعي `onSnapshot` وتبعيات Firestore من التطبيق مع الإبقاء على Firebase Auth فقط أو استبداله حسب الحاجة.
