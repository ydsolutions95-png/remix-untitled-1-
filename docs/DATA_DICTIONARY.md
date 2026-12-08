# قاموس البيانات — FARMER TRUST ERP

جميع الجداول والمجموعات تحافظ على نفس الأسماء والمعرّفات عبر TypeScript وFirestore وPostgreSQL/Prisma، مع اشتراكها في حقول العزل والتدقيق: `orgId`, `branchId`, `schemaVersion`, `createdBy`, `createdAt`, `updatedAt`, وحقول الحذف المنطقي `deletedAt`, `deletedBy`, `deletionReason`.

| الكيان / المجموعة | الوصف | المفاتيح والعلاقات الرئيسية |
|---|---|---|
| `companies` | بيانات الشركات / الوكالات وإعدادات الفواتير (`enableInvoiceFees`, `defaultInvoiceFee`, `showInvoiceLineDate`) | `id == orgId`, `code` فريد |
| `branches` | الفروع والمخازن التابعة لكل شركة | `orgId`, `code` فريد لكل شركة |
| `users` / `user_private_info` | ملفات المستخدمين والأدوار (`UserRole`) وعزل البيانات الشخصية | `uid`, `orgId`, `allowedOrgIds` |
| `currencies` / `exchange_rate_logs` | العملات وأسعار الصرف وسجل التغييرات التاريخية | `orgId`, `code` |
| `measure_units` | وحدات القياس (سلة، كرتون، كيلو، شوال) | `orgId`, `name` |
| `produce_items` | الأصناف الزراعية (`subjectToFees`, `defaultPrice`, `defaultUnit`) | `orgId`, `code` |
| `supplier_groups` / `customer_groups` / `account_groups` | تصنيفات الموردين والعملاء والحسابات | `orgId`, `code` |
| `chart_accounts` | دليل الحسابات الشجري (`code`, `nature`, `category`, `openingBalance`) | `orgId`, `parentAccountId`, `groupId` |
| `cashboxes` / `cashbox_closures` | الصناديق والبنوك وإقفالات اليومية | `orgId`, `accountId`, `cashboxId` |
| `farmers` | الموردون / المزارعون (`isCustomer` لإدراج المورد كعميل، `commissionRate`) | `orgId`, `code`, `groupId` |
| `customers` | عملاء الآجل (`subjectToFees`, `feeAmount`, `creditLimit`) | `orgId`, `code`, `groupId` |
| `brokers` | الدلالون / الوسطاء (`commissionShare`) | `orgId`, `code` |
| `consignments` | سندات استلام الأمانات (`packageCount`, `soldCount`, `remainingCount`) | `orgId`, `farmerId` |
| `inventory_movements` | حركات المخزون (`receive`, `issue`, `return`, `transfer`, `damage`, `stocktake`, `adjustment`) | `orgId`, `farmerId`, `sourceType`, `sourceId` |
| `invoices` (+ `invoice_cash_lines`, `invoice_credit_lines`) | فواتير مبيعات الموردين (نقد + آجل + عمولة + مصاريف + خصميات + مدفوع) | `orgId`, `farmerId`, `cashboxId`, `consignmentId`, `settlementId`, `journalEntryId` |
| `loans` (+ `loan_installments`, `loan_repayments`) | القروض والسلف النقدية والعينية وجدولة الأقساط والسداد | `orgId`, `farmerId`, `cashboxId`, `settlementId`, `journalEntryId` |
| `settlements` | تسويات المزارعين الفورية والدورية (`invoiceIds`, `loanIds`, `paidNow`) | `orgId`, `farmerId`, `cashboxId`, `journalEntryId` |
| `vouchers` | سندات القبض والصرف والتحويل (`receipt`, `payment`, `transfer`) | `orgId`, `cashboxId`, `partyType`, `partyId`, `journalEntryId` |
| `journal_entries` (+ `journal_entry_lines`) | القيود اليومية المتوازنة مزدوجة القيد | `orgId`, `sourceType`, `sourceId`, `lines[].accountId` |
| `schema_migrations` / `audit_logs` | سجل الهجرات الهيكلية وسجل المراجعة والتدقيق | `orgId`, `actorUid`, `entityType`, `entityId` |
