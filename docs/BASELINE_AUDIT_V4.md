# FarmerTrust ERP — Baseline Audit & Migration Plan (v4.0)

## 1. ملخص فحص خط الأساس (Baseline Inspection Report)

تم فحص جميع ملفات المشروع الفعلية قبل إجراء أي تعديل برمجي أو هيكلي، وفيما يلي التوصيف الدقيق للوضع الراهن:

### أ. الخريطة الفعلية للملفات والوحدات
- **نقطة دخول الخادم**: `server.ts` (Express + Vite middlewares، التحقق عبر JWT/HMAC، صلاحيات RBAC، التشفير AES-256-GCM للنسخ الاحتياطية، مسارات `/api/erp/:collection` و`/api/auth/*` و`/api/backups/*` و`/api/ai/assistant`).
- **الكيانات والأنواع المشتركة**: `src/types/accounting.ts` (وليس `src/shared/erpTypes.ts`).
- **محرك العمليات والحسابات**:
  - `src/utils/format.ts`: الدوال النقية لحساب الفواتير (`calculateInvoiceTotals`, `computeInvoiceExpensesBreakdown`)، القيود (`computeInvoicePostingEntry`, `computeLoanPostingEntry`, `computeSettlementPostingEntry`, `computeVoucherPostingEntry`)، والأرصدة والتقارير (`computeAccountBalances`, `computeTrialBalance`, `computeProfitAndLoss`, `computeBalanceSheet`, `computePartySummary`، وتقارير الوكالة).
  - `src/services/erpService.ts` + `src/services/erp/*.ts`: الخدمات العملية المعاملاتية (`tenant.ts`, `masterData.ts`, `companyService.ts`, `authAndUsers.ts`, `consignmentService.ts`, `invoiceService.ts`, `loanService.ts`, `settlementService.ts`, `voucherService.ts`, `journalService.ts`).
- **طبقة المستودعات والتخزين (Repository Parity Layer)**:
  - `src/repositories/types.ts`: 25 مجموعة قياسية في `CollectionName`.
  - `src/repositories/firestoreRepository.ts`: التنفيذ السحابي عبر Cloud Firestore (`FirestoreErpRepository`).
  - `src/repositories/prismaRepository.ts`: التنفيذ العلائقي عبر PostgreSQL + Prisma (`PrismaErpRepository`) مع دعم جداول التفاصيل (`invoice_cash_lines`, `invoice_credit_lines`, `journal_entry_lines`, `loan_installments`, `loan_repayments`).
  - `src/repositories/apiRepository.ts`: عميل واجهة REST على الخادم لجلسات PostgreSQL.
  - `src/repositories/memoryRepository.ts`: مستودع ذاكرة للاختبارات والتحقق.
  - `src/repositories/parity.ts`: أدوات التحقق من تطابق البيانات بين المحركات (`verifyTenantDataParity`).
- **إدارة الحالة والعمل دون اتصال**:
  - `src/context/ErpContext.tsx` + `src/services/offlineSync.ts`: الاشتراكات الحية على Firestore/API حسب `activeOrgId`، إخفاء المحذوفات منطقياً (`deletedAt`)، سلة المحذوفات، وقائمة انتظار المسودات المحلية واللقطات الاحتياطية في IndexedDB.
- **الصلاحيات والأمان**:
  - `src/utils/rbac.ts` (13 دوراً و14 عملية)، `src/security/serverSecurity.ts`، و`firestore.rules` (650 سطراً).

### ب. الكيانات والجداول الموجودة فعلياً (25 مجموعة / جدول أساسي + 5 جداول تفاصيل + النسخ المجدولة)
1. **الشركات والفروع والأمان**: `companies`, `branches`, `schema_migrations`, `users`, `user_private_info`, `audit_logs`, `scheduled_backups`.
2. **الأدلة الأساسية والأطراف**: `currencies`, `exchange_rate_logs`, `measure_units`, `produce_items`, `supplier_groups`, `customer_groups`, `account_groups`, `chart_accounts`, `cashboxes`, `farmers`, `customers`, `brokers`.
3. **عمليات الوكالة الزراعية**: `consignments` (استلام أمانات المزارعين)، `inventory_movements` (حركات مخزون أولية تدعم `consignment` و`agency_owned` بشكل مسطح)، `invoices` (+ `invoice_cash_lines`, `invoice_credit_lines`)، `loans` (+ `loan_installments`, `loan_repayments`)، `settlements`، `vouchers`، `cashbox_closures`، `journal_entries` (+ `journal_entry_lines`).

### ج. نتائج اختبارات خط الأساس
- تم تشغيل `npm test` (`tsx --test tests/*.test.ts`): **نجحت 51 من أصل 51 حالة اختبار (0 فشل)** عبر ملفات `accounting.test.ts`, `offlineSync.test.ts`, `prisma.test.ts`, `repository.test.ts`, `security.test.ts`.

### د. الفجوات التي يتطلب تطويرها للإصدار 4.0 (Dual-Activity Unified ERP)
1. **الفصل الهيكلي الصارم للمخزون والمستودعات**: لا توجد كيانات مستقلة لـ `warehouses` و`warehouse_locations` و`product_unit_conversions` و`inventory_cost_layers` و`stock_reservations` و`stock_transfers` و`stock_counts` و`inventory_adjustments` و`ownership_conversions`.
2. **تقييم المخزون وحساب التكلفة**: `ProduceItem` يفتقر لإعدادات التقييم (`moving_avg` / `fifo`)، الباركود/SKU، الحدود الدنيا/العليا وإعادة الطلب، والوحدات المتعددة بمعاملات تحويل محفوظة تاريخياً. كما يفتقر المخزون لمنع السالب وحجز الكميات والفصل المحاسبي الدقيق بين بضاعة الأمانة (`consignment`) وبضاعة الوكالة المملوكة (`agency_owned`).
3. **دورة المشتريات التجارية**: غياب طلبات الشراء (`purchase_requests`)، أوامر الشراء (`purchase_orders`)، سندات الاستلام المخزني (`goods_receipts`) مع الفحص وحساب وسيط GRNI، فواتير المشتريات (`purchase_invoices`) مع توزيع المصاريف الإضافية على التكلفة ومنع تكرار رقم فاتورة المورد، ومرتجعات المشتريات (`purchase_returns`) وإشعارات الموردين (`supplier_notes`).
4. **دورة المبيعات التجارية**: غياب عروض الأسعار (`sales_quotations`)، أوامر البيع (`sales_orders`) مع الحجز التلقائي، سندات التسليم (`sales_deliveries`)، فواتير المبيعات التجارية (`commercial_sales_invoices`) مع احتساب COGS والربحية الفورية، ومرتجعات المبيعات التجارية (`sales_returns`).
5. **الدليل المحاسبي والتوجيه التلقائي**: إضافة حسابات النشاط التجاري الافتراضية (`1106` مخزون البضاعة التجارية، `2103` ذمم الموردين التجاريين، `2104` وسيط استلام البضائع GRNI، `4103` مبيعات تجارية، `4104` مردودات مبيعات، `5103` تكلفة البضاعة المباعة COGS، `5104` فروقات الجرد والتلف) مع الحفاظ التام على حسابات الوكالة القائمة (`1101`–`5102`).
6. **الصلاحيات والأدوار**: إضافة أدوار المشتريات والمبيعات التجارية وأمناء المخازن ومراقبي الجرد والمراجعة، مع مصفوفة صلاحيات دقيقة، وعزل عرض التكاليف والأرباح ونطاقات الفروع والمستودعات وحدود الخصم والاعتماد.
7. **الواجهات والتقارير**: إضافة شاشات المستودعات والمواقع، العمليات المخزنية، المشتريات التجارية، المبيعات التجارية، تقارير المشتريات والمبيعات والربحية والتقييم المخزني ومطابقة المخزون مع دفتر الأستاذ العام.

---

## 2. خطة الترحيل الإضافي والتراجع (Additive Migration & Rollback Plan)

- **طبيعة التعديلات**: إضافية 100% (`ADD COLUMN` بقيم افتراضية و`CREATE TABLE` للجداول الجديدة دون تعديل أو حذف أو إعادة تسمية أي جدول أو عمود قائم).
- **الملفات المتأثرة**:
  - `src/types/accounting.ts`, `src/utils/rbac.ts`, `src/utils/commercialInventory.ts`
  - `prisma/schema.prisma`, `prisma/migrations/0007_commercial_sales_purchases_warehouses/migration.sql`
  - `firebase-blueprint.json`, `firestore.rules`
  - `src/repositories/{types,parity,prismaRepository}.ts`
  - `src/services/erp/{masterData,companyService,warehouseService,purchaseService,commercialSalesService}.ts`
  - `server.ts`, `src/context/ErpContext.tsx`, `src/services/offlineSync.ts`
  - مكونات الواجهة والتقارير ومجموعة الاختبارات تحت `tests/`
- **أثر التغيير على البيانات القائمة**:
  - تبقى جميع الأمانات وفواتير المزارعين والقروض والتسويات والسندات والقيود الحالية سليمة دون أي تعديل على أرصدتها أو حالاتها.
  - يتم تهيئة الحسابات التجارية الافتراضية والمخازن الأساسية تلقائياً وبشكل غير متكرر (`idempotent`) للشركات القائمة دون المساس بالسجلات الموجودة.
- **خطة التراجع (Rollback)**:
  - في PostgreSQL: الاحتفاظ بنسخة احتياطية قبل الترحيل، ويمكن إيقاف استخدام الجداول الجديدة أو التراجع عنها بأمان دون أي أثر على الجداول الأساسية السابقة.
  - في الواجهة والخدمات: بقاء جميع وحدات الوكالة الأصلية معزولة وظيفياً ومحمية بالاختبارات الـ 51 الأصلية.
