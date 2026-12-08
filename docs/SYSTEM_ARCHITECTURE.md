# البنية المعمارية للنظام — FARMER TRUST ERP

## 1. نظرة عامة
**FARMER TRUST ERP** هو نظام موارد مؤسسات ومحاسبة مزدوجة القيد لإدارة وكالات أمانات المزارعين، يدعم تعدد الشركات (`orgId`)، وتعدد الفروع (`branchId`)، وتعدد العملات، والعمل دون اتصال بالإنترنت (PWA + IndexedDB).

## 2. الطبقات الرئيسية
1. **طبقة العرض (React 19 + Tailwind CSS 4)** — `src/components/*`:
   - `AppShell.tsx`: الهيكل، القوائم، تبديل الشركة/الفرع، حالة الاتصال، اختصارات لوحة المفاتيح.
   - ورش العمل الوظيفية: الأمانات، المخزون، الفواتير، القروض، التسويات، السندات والصناديق، القيود اليومية، كشوف الحسابات، دليل الحسابات، التقارير، إدارة المزامنة، الصلاحيات، النسخ الاحتياطي، ومساعد الذكاء الاصطناعي.
2. **طبقة الحالة والمزامنة (`src/context/ErpContext.tsx` + `src/services/offlineSync.ts`)**:
   - إدارة المصادقة (Firebase Auth / Offline Session)، وتطبيق عزل الشركة والفرع، وحفظ اللقطة المحلية في IndexedDB، وإدارة طابور المسودات دون اتصال.
3. **طبقة الخدمات ومنطق الأعمال (`src/services/*`)**:
   - منطق الترحيل المحاسبي، توليد القيود المتوازنة، التحقق من المفاتيح الأجنبية، التسويات، مرتجعات المبيعات، التدقيق، والترحيل المنظم.
4. **طبقة المستودعات (`src/repositories/*`)**:
   - واجهة `ErpDataRepository` + `UnitOfWork`:
     - `FirestoreErpRepository`: المحرك السحابي النشط للعميل.
     - `PrismaErpRepository`: محرك PostgreSQL على الخادم (`server.ts`).
     - `InMemoryErpRepository`: للاختبارات والتحقق السريع.
5. **طبقة الخادم والذكاء الاصطناعي (`server.ts` + `src/security/serverSecurity.ts`)**:
   - بوابة Express لربط `/api/*` بـ PostgreSQL/Prisma عند تفعيلها، والتشفير المعتمد على `BACKUP_ENCRYPTION_KEY`، وبوابة `/api/ai/assistant` باستخدام `@google/genai` مع بقاء `GEMINI_API_KEY` على الخادم حصراً.

## 3. تدفق البيانات (Data Flow)
```
UI Components ─▶ ErpContext (useErp)
                   ├─▶ Online: Services ─▶ Firestore / API (/api/* ─▶ Prisma ─▶ PostgreSQL)
                   └─▶ Offline: IndexedDB (Snapshot + Draft Queue) ─▶ Sync Replay on Reconnect
```
