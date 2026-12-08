# سجل الإصلاحات والمهام — FARMER TRUST ERP

| المعرف | الأولوية | الوصف | الحالة |
|---|---|---|---|
| FIX-01 | Critical | منع تكرار عكس/إلغاء ترحيل الفواتير ومنع تعديل أو عكس فاتورة مسوّاة (`erpService.ts`) | قيد التنفيذ (المرحلة C) |
| FIX-02 | Critical | إغلاق ثغرة تعديل المستندات `posted` في `firestore.rules` وتخصيص صلاحيات الكتابة حسب الدور | قيد التنفيذ (المرحلة D) |
| FIX-03 | High | استبعاد المسودات غير المرحلة من كشوف الحسابات ولوحة التحكم ودليل الأطراف وتقارير الوكالة | قيد التنفيذ (المرحلة C) |
| FIX-04 | High | احتساب الرصيد الافتتاحي المدور لما قبل `fromDate` في الأستاذ العام وميزان المراجعة (`AccountsLedger.tsx`) | قيد التنفيذ (المرحلة C) |
| FIX-05 | High | توحيد تحويل العملات (`exchangeRate`) وإصلاح `activeOrgId` بدلاً من `ORG_ID`/`YER` الثابتة في `SettlementsWorkspace` | قيد التنفيذ (المرحلة C) |
| FIX-06 | High | قصر `eligibleLoans` على المرحلة وتحديث `installments` و`repayments` عند التسوية وإضافة `reverseSettlement` | قيد التنفيذ (المرحلة C) |
| FIX-07 | Medium | تفصيل ذمم العملاء بـ `partyId` في قيد الفاتورة وضبط كمية المرتجع وتقليل تصادم الترقيم | قيد التنفيذ (المرحلة C) |
| FIX-08 | High | تخفيض صلاحية جلسة Offline غير المصادقة ومنع كشف البريد الإداري في الواجهة | قيد التنفيذ (المرحلة D) |
| FIX-09 | Medium | تفكيك `erpService.ts` وبناء `server.ts` لربط `/api/*` مع `PrismaErpRepository` وإصلاح `allowedOrgIds` | قيد التنفيذ (المرحلة E) |
| FIX-10 | Medium | تقسيم الحزم (`React.lazy`)، ترقيم الصفحات (Pagination)، وتخفيف ضغط التخزين المزدوج `localStorage` | قيد التنفيذ (المرحلة F) |
| FIX-11 | Medium | إضافة وحدة المساعد الذكي `FARMER TRUST AI ASSISTANT` عبر `/api/ai/assistant` باستخدام `@google/genai` | قيد التنفيذ (المرحلة G) |
