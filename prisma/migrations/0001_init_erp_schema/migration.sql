-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "companies" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "taxNo" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "defaultCurrencyCode" TEXT NOT NULL DEFAULT 'YER',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "schemaVersion" INTEGER NOT NULL DEFAULT 2,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "branches" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT NOT NULL DEFAULT '',
    "warehouseName" TEXT NOT NULL DEFAULT '',
    "isMain" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "schemaVersion" INTEGER NOT NULL DEFAULT 2,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schema_migrations" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "appliedAt" TEXT NOT NULL,
    "appliedBy" TEXT NOT NULL,
    "affectedCount" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'applied',
    "createdBy" TEXT NOT NULL DEFAULT 'system',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "schema_migrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "uid" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'READ_ONLY',
    "status" TEXT NOT NULL DEFAULT 'active',
    "branch" TEXT,
    "branchId" TEXT,
    "orgId" TEXT NOT NULL,
    "allowedOrgIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "email" TEXT,
    "phone" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "users_pkey" PRIMARY KEY ("uid")
);

-- CreateTable
CREATE TABLE "user_private_info" (
    "id" TEXT NOT NULL,
    "uid" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_private_info_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "currencies" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT,
    "schemaVersion" INTEGER NOT NULL DEFAULT 2,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "fractionName" TEXT NOT NULL DEFAULT '',
    "exchangeRate" DECIMAL(18,6) NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "currencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exchange_rate_logs" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT,
    "schemaVersion" INTEGER NOT NULL DEFAULT 2,
    "name" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "previousRate" DECIMAL(18,6) NOT NULL,
    "newRate" DECIMAL(18,6) NOT NULL,
    "effectiveDate" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "exchange_rate_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "measure_units" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT,
    "schemaVersion" INTEGER NOT NULL DEFAULT 2,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "approxKg" DECIMAL(18,4) NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "measure_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "produce_items" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT,
    "schemaVersion" INTEGER NOT NULL DEFAULT 2,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "defaultUnit" TEXT NOT NULL,
    "defaultPrice" DECIMAL(18,2) NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "produce_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_groups" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT,
    "schemaVersion" INTEGER NOT NULL DEFAULT 2,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "defaultCommissionRate" DECIMAL(10,4) NOT NULL,
    "region" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "supplier_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_groups" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT,
    "schemaVersion" INTEGER NOT NULL DEFAULT 2,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "defaultCreditLimit" DECIMAL(18,2) NOT NULL,
    "defaultDiscountRate" DECIMAL(10,4) NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "customer_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "account_groups" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT,
    "schemaVersion" INTEGER NOT NULL DEFAULT 2,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "nature" TEXT NOT NULL,
    "parentAccountId" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "account_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chart_accounts" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT,
    "schemaVersion" INTEGER NOT NULL DEFAULT 2,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parentId" TEXT,
    "groupId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "nature" TEXT NOT NULL,
    "isGroup" BOOLEAN NOT NULL DEFAULT false,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "openingBalance" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "linkedEntity" TEXT NOT NULL DEFAULT 'none',
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "chart_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cashboxes" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT,
    "schemaVersion" INTEGER NOT NULL DEFAULT 2,
    "name" TEXT NOT NULL,
    "kind" TEXT DEFAULT 'cashbox',
    "accountNumber" TEXT,
    "bankName" TEXT,
    "currencyCode" TEXT NOT NULL DEFAULT 'YER',
    "openingBalance" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "cashboxes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "farmers" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT,
    "schemaVersion" INTEGER NOT NULL DEFAULT 2,
    "code" TEXT NOT NULL,
    "externalRef" TEXT NOT NULL DEFAULT '',
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "region" TEXT NOT NULL DEFAULT '',
    "groupId" TEXT NOT NULL,
    "openingBalance" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "farmers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customers" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT,
    "schemaVersion" INTEGER NOT NULL DEFAULT 2,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "groupId" TEXT NOT NULL,
    "creditLimit" DECIMAL(18,2),
    "openingBalance" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brokers" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT,
    "schemaVersion" INTEGER NOT NULL DEFAULT 2,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "commissionShare" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "openingBalance" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "brokers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consignments" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT,
    "schemaVersion" INTEGER NOT NULL DEFAULT 2,
    "receiptNo" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "time" TEXT NOT NULL DEFAULT '',
    "farmerId" TEXT NOT NULL,
    "farmerName" TEXT NOT NULL,
    "brokerName" TEXT NOT NULL DEFAULT '',
    "branch" TEXT NOT NULL DEFAULT '',
    "center" TEXT NOT NULL DEFAULT '',
    "warehouse" TEXT NOT NULL DEFAULT '',
    "item" TEXT NOT NULL,
    "grade" TEXT NOT NULL DEFAULT '',
    "packageType" TEXT NOT NULL DEFAULT '',
    "packageCount" DECIMAL(18,4) NOT NULL,
    "soldCount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "remainingCount" DECIMAL(18,4) NOT NULL,
    "grossWeight" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "netWeight" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "unit" TEXT NOT NULL,
    "batchNo" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "attachmentNote" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "isPosted" BOOLEAN NOT NULL DEFAULT false,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "consignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_movements" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT,
    "schemaVersion" INTEGER NOT NULL DEFAULT 2,
    "movementNo" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "ownership" TEXT NOT NULL,
    "warehouse" TEXT NOT NULL,
    "targetWarehouse" TEXT,
    "batchNo" TEXT NOT NULL DEFAULT '',
    "item" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "qtyIn" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "qtyOut" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "unitCost" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "farmerId" TEXT,
    "farmerName" TEXT,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT,
    "sourceRef" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "inventory_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT,
    "schemaVersion" INTEGER NOT NULL DEFAULT 2,
    "refNo" TEXT NOT NULL,
    "entryNo" TEXT NOT NULL DEFAULT '',
    "date" TEXT NOT NULL,
    "center" TEXT NOT NULL DEFAULT '',
    "saleType" TEXT NOT NULL,
    "accountNo" TEXT NOT NULL DEFAULT '',
    "extraNo" TEXT NOT NULL DEFAULT '',
    "farmerId" TEXT NOT NULL,
    "farmerName" TEXT NOT NULL,
    "brokerName" TEXT NOT NULL DEFAULT '',
    "driverName" TEXT NOT NULL DEFAULT '',
    "defaultItem" TEXT NOT NULL DEFAULT '',
    "unit" TEXT NOT NULL DEFAULT '',
    "cashboxId" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL DEFAULT 'YER',
    "exchangeRate" DECIMAL(18,6) NOT NULL DEFAULT 1,
    "commissionRate" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "commissionEnabled" BOOLEAN NOT NULL DEFAULT true,
    "manualCommission" DECIMAL(18,2),
    "isSuspended" BOOLEAN NOT NULL DEFAULT false,
    "isPosted" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "pinItem" BOOLEAN NOT NULL DEFAULT true,
    "expenses" JSONB NOT NULL DEFAULT '{}',
    "discounts" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "paidAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "notes" TEXT NOT NULL DEFAULT '',
    "consignmentId" TEXT,
    "settlementId" TEXT,
    "journalEntryId" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_cash_lines" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "item" TEXT NOT NULL,
    "brokerName" TEXT NOT NULL DEFAULT '',
    "qty" DECIMAL(18,4) NOT NULL,
    "price" DECIMAL(18,2) NOT NULL,
    "currencyCode" TEXT NOT NULL DEFAULT 'YER',
    "exchangeRate" DECIMAL(18,6) NOT NULL DEFAULT 1,
    "date" TEXT NOT NULL DEFAULT '',
    "sortOrder" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "invoice_cash_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_credit_lines" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "item" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,
    "price" DECIMAL(18,2) NOT NULL,
    "fees" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "currencyCode" TEXT NOT NULL DEFAULT 'YER',
    "exchangeRate" DECIMAL(18,6) NOT NULL DEFAULT 1,
    "date" TEXT NOT NULL DEFAULT '',
    "sortOrder" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "invoice_credit_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loans" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT,
    "schemaVersion" INTEGER NOT NULL DEFAULT 2,
    "loanNo" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "farmerId" TEXT NOT NULL,
    "farmerName" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL DEFAULT 'YER',
    "exchangeRate" DECIMAL(18,6) NOT NULL DEFAULT 1,
    "amount" DECIMAL(18,2) NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "cashboxId" TEXT,
    "item" TEXT,
    "qty" DECIMAL(18,4),
    "unit" TEXT,
    "unitCost" DECIMAL(18,2),
    "warehouse" TEXT,
    "paidAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remainingAmount" DECIMAL(18,2) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "isPosted" BOOLEAN NOT NULL DEFAULT false,
    "settlementId" TEXT,
    "journalEntryId" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "loans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan_installments" (
    "id" TEXT NOT NULL,
    "loanId" TEXT NOT NULL,
    "dueDate" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "paidAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'pending',

    CONSTRAINT "loan_installments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan_repayments" (
    "id" TEXT NOT NULL,
    "loanId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "method" TEXT NOT NULL,
    "refNo" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "loan_repayments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settlements" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT,
    "schemaVersion" INTEGER NOT NULL DEFAULT 2,
    "settlementNo" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "periodFrom" TEXT NOT NULL DEFAULT '',
    "periodTo" TEXT NOT NULL DEFAULT '',
    "farmerId" TEXT NOT NULL,
    "farmerName" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL DEFAULT 'YER',
    "exchangeRate" DECIMAL(18,6) NOT NULL DEFAULT 1,
    "invoiceIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "loanIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "grossSales" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "discounts" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "agencyCommission" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "brokerCommission" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "expenses" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "advances" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "loansDeducted" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "previousPayments" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "creditAdjustments" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "netPayable" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "paidNow" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remainingBalance" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "cashboxId" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "isPosted" BOOLEAN NOT NULL DEFAULT false,
    "journalEntryId" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vouchers" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT,
    "schemaVersion" INTEGER NOT NULL DEFAULT 2,
    "voucherNo" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "partyType" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "partyId" TEXT NOT NULL,
    "partyName" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "currencyCode" TEXT NOT NULL DEFAULT 'YER',
    "exchangeRate" DECIMAL(18,6) NOT NULL DEFAULT 1,
    "cashboxId" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "invoiceRef" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "isPosted" BOOLEAN NOT NULL DEFAULT false,
    "journalEntryId" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "vouchers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cashbox_closures" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT,
    "schemaVersion" INTEGER NOT NULL DEFAULT 2,
    "closureNo" TEXT NOT NULL,
    "cashboxId" TEXT NOT NULL,
    "cashboxName" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL DEFAULT 'YER',
    "openingBalance" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "totalReceipts" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "totalPayments" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "expectedClosing" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "actualCounted" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "variance" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "bankStatementRef" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "cashbox_closures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_entries" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT,
    "schemaVersion" INTEGER NOT NULL DEFAULT 2,
    "entryNo" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL DEFAULT 'YER',
    "exchangeRate" DECIMAL(18,6) NOT NULL DEFAULT 1,
    "reference" TEXT NOT NULL DEFAULT '',
    "sourceType" TEXT DEFAULT 'manual',
    "sourceId" TEXT,
    "description" TEXT NOT NULL DEFAULT '',
    "isPosted" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "journal_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_entry_lines" (
    "id" TEXT NOT NULL,
    "journalEntryId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "accountCode" TEXT NOT NULL,
    "accountName" TEXT NOT NULL,
    "partyType" TEXT DEFAULT 'none',
    "partyId" TEXT,
    "partyName" TEXT,
    "currencyCode" TEXT NOT NULL DEFAULT 'YER',
    "exchangeRate" DECIMAL(18,6) NOT NULL DEFAULT 1,
    "debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "description" TEXT NOT NULL DEFAULT '',
    "sortOrder" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "journal_entry_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "branchId" TEXT,
    "actorUid" TEXT NOT NULL,
    "actorName" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "reason" TEXT,
    "beforeSnapshot" TEXT,
    "afterSnapshot" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TEXT,
    "deletedBy" TEXT,
    "deletionReason" TEXT,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "companies_orgId_key" ON "companies"("orgId");

-- CreateIndex
CREATE INDEX "companies_orgId_deletedAt_idx" ON "companies"("orgId", "deletedAt");

-- CreateIndex
CREATE INDEX "branches_orgId_deletedAt_idx" ON "branches"("orgId", "deletedAt");

-- CreateIndex
CREATE INDEX "branches_orgId_code_idx" ON "branches"("orgId", "code");

-- CreateIndex
CREATE INDEX "schema_migrations_orgId_deletedAt_idx" ON "schema_migrations"("orgId", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "schema_migrations_orgId_version_key" ON "schema_migrations"("orgId", "version");

-- CreateIndex
CREATE INDEX "users_orgId_status_idx" ON "users"("orgId", "status");

-- CreateIndex
CREATE INDEX "users_orgId_deletedAt_idx" ON "users"("orgId", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "user_private_info_uid_key" ON "user_private_info"("uid");

-- CreateIndex
CREATE INDEX "currencies_orgId_deletedAt_idx" ON "currencies"("orgId", "deletedAt");

-- CreateIndex
CREATE INDEX "currencies_orgId_code_idx" ON "currencies"("orgId", "code");

-- CreateIndex
CREATE INDEX "exchange_rate_logs_orgId_currencyCode_effectiveDate_idx" ON "exchange_rate_logs"("orgId", "currencyCode", "effectiveDate");

-- CreateIndex
CREATE INDEX "exchange_rate_logs_orgId_deletedAt_idx" ON "exchange_rate_logs"("orgId", "deletedAt");

-- CreateIndex
CREATE INDEX "measure_units_orgId_deletedAt_idx" ON "measure_units"("orgId", "deletedAt");

-- CreateIndex
CREATE INDEX "measure_units_orgId_code_idx" ON "measure_units"("orgId", "code");

-- CreateIndex
CREATE INDEX "produce_items_orgId_deletedAt_idx" ON "produce_items"("orgId", "deletedAt");

-- CreateIndex
CREATE INDEX "produce_items_orgId_code_idx" ON "produce_items"("orgId", "code");

-- CreateIndex
CREATE INDEX "supplier_groups_orgId_deletedAt_idx" ON "supplier_groups"("orgId", "deletedAt");

-- CreateIndex
CREATE INDEX "supplier_groups_orgId_code_idx" ON "supplier_groups"("orgId", "code");

-- CreateIndex
CREATE INDEX "customer_groups_orgId_deletedAt_idx" ON "customer_groups"("orgId", "deletedAt");

-- CreateIndex
CREATE INDEX "customer_groups_orgId_code_idx" ON "customer_groups"("orgId", "code");

-- CreateIndex
CREATE INDEX "account_groups_orgId_deletedAt_idx" ON "account_groups"("orgId", "deletedAt");

-- CreateIndex
CREATE INDEX "account_groups_orgId_code_idx" ON "account_groups"("orgId", "code");

-- CreateIndex
CREATE INDEX "chart_accounts_orgId_deletedAt_idx" ON "chart_accounts"("orgId", "deletedAt");

-- CreateIndex
CREATE INDEX "chart_accounts_orgId_code_idx" ON "chart_accounts"("orgId", "code");

-- CreateIndex
CREATE INDEX "chart_accounts_orgId_parentId_idx" ON "chart_accounts"("orgId", "parentId");

-- CreateIndex
CREATE INDEX "cashboxes_orgId_deletedAt_idx" ON "cashboxes"("orgId", "deletedAt");

-- CreateIndex
CREATE INDEX "farmers_orgId_deletedAt_idx" ON "farmers"("orgId", "deletedAt");

-- CreateIndex
CREATE INDEX "farmers_orgId_code_idx" ON "farmers"("orgId", "code");

-- CreateIndex
CREATE INDEX "farmers_orgId_groupId_idx" ON "farmers"("orgId", "groupId");

-- CreateIndex
CREATE INDEX "customers_orgId_deletedAt_idx" ON "customers"("orgId", "deletedAt");

-- CreateIndex
CREATE INDEX "customers_orgId_code_idx" ON "customers"("orgId", "code");

-- CreateIndex
CREATE INDEX "customers_orgId_groupId_idx" ON "customers"("orgId", "groupId");

-- CreateIndex
CREATE INDEX "brokers_orgId_deletedAt_idx" ON "brokers"("orgId", "deletedAt");

-- CreateIndex
CREATE INDEX "brokers_orgId_code_idx" ON "brokers"("orgId", "code");

-- CreateIndex
CREATE INDEX "consignments_orgId_deletedAt_idx" ON "consignments"("orgId", "deletedAt");

-- CreateIndex
CREATE INDEX "consignments_orgId_date_idx" ON "consignments"("orgId", "date");

-- CreateIndex
CREATE INDEX "consignments_orgId_farmerId_idx" ON "consignments"("orgId", "farmerId");

-- CreateIndex
CREATE INDEX "consignments_orgId_receiptNo_idx" ON "consignments"("orgId", "receiptNo");

-- CreateIndex
CREATE INDEX "inventory_movements_orgId_deletedAt_idx" ON "inventory_movements"("orgId", "deletedAt");

-- CreateIndex
CREATE INDEX "inventory_movements_orgId_date_idx" ON "inventory_movements"("orgId", "date");

-- CreateIndex
CREATE INDEX "inventory_movements_orgId_warehouse_item_idx" ON "inventory_movements"("orgId", "warehouse", "item");

-- CreateIndex
CREATE INDEX "inventory_movements_orgId_sourceType_sourceId_idx" ON "inventory_movements"("orgId", "sourceType", "sourceId");

-- CreateIndex
CREATE INDEX "invoices_orgId_deletedAt_idx" ON "invoices"("orgId", "deletedAt");

-- CreateIndex
CREATE INDEX "invoices_orgId_branchId_idx" ON "invoices"("orgId", "branchId");

-- CreateIndex
CREATE INDEX "invoices_orgId_date_status_idx" ON "invoices"("orgId", "date", "status");

-- CreateIndex
CREATE INDEX "invoices_orgId_farmerId_idx" ON "invoices"("orgId", "farmerId");

-- CreateIndex
CREATE INDEX "invoices_orgId_refNo_idx" ON "invoices"("orgId", "refNo");

-- CreateIndex
CREATE INDEX "invoice_cash_lines_invoiceId_sortOrder_idx" ON "invoice_cash_lines"("invoiceId", "sortOrder");

-- CreateIndex
CREATE INDEX "invoice_credit_lines_invoiceId_sortOrder_idx" ON "invoice_credit_lines"("invoiceId", "sortOrder");

-- CreateIndex
CREATE INDEX "invoice_credit_lines_customerId_idx" ON "invoice_credit_lines"("customerId");

-- CreateIndex
CREATE INDEX "loans_orgId_deletedAt_idx" ON "loans"("orgId", "deletedAt");

-- CreateIndex
CREATE INDEX "loans_orgId_farmerId_status_idx" ON "loans"("orgId", "farmerId", "status");

-- CreateIndex
CREATE INDEX "loans_orgId_loanNo_idx" ON "loans"("orgId", "loanNo");

-- CreateIndex
CREATE INDEX "loan_installments_loanId_dueDate_idx" ON "loan_installments"("loanId", "dueDate");

-- CreateIndex
CREATE INDEX "loan_repayments_loanId_date_idx" ON "loan_repayments"("loanId", "date");

-- CreateIndex
CREATE INDEX "settlements_orgId_deletedAt_idx" ON "settlements"("orgId", "deletedAt");

-- CreateIndex
CREATE INDEX "settlements_orgId_farmerId_date_idx" ON "settlements"("orgId", "farmerId", "date");

-- CreateIndex
CREATE INDEX "settlements_orgId_settlementNo_idx" ON "settlements"("orgId", "settlementNo");

-- CreateIndex
CREATE INDEX "vouchers_orgId_deletedAt_idx" ON "vouchers"("orgId", "deletedAt");

-- CreateIndex
CREATE INDEX "vouchers_orgId_batchId_idx" ON "vouchers"("orgId", "batchId");

-- CreateIndex
CREATE INDEX "vouchers_orgId_date_status_idx" ON "vouchers"("orgId", "date", "status");

-- CreateIndex
CREATE INDEX "vouchers_orgId_cashboxId_idx" ON "vouchers"("orgId", "cashboxId");

-- CreateIndex
CREATE INDEX "cashbox_closures_orgId_deletedAt_idx" ON "cashbox_closures"("orgId", "deletedAt");

-- CreateIndex
CREATE INDEX "cashbox_closures_orgId_cashboxId_date_idx" ON "cashbox_closures"("orgId", "cashboxId", "date");

-- CreateIndex
CREATE INDEX "journal_entries_orgId_deletedAt_idx" ON "journal_entries"("orgId", "deletedAt");

-- CreateIndex
CREATE INDEX "journal_entries_orgId_date_status_idx" ON "journal_entries"("orgId", "date", "status");

-- CreateIndex
CREATE INDEX "journal_entries_orgId_entryNo_idx" ON "journal_entries"("orgId", "entryNo");

-- CreateIndex
CREATE INDEX "journal_entry_lines_journalEntryId_sortOrder_idx" ON "journal_entry_lines"("journalEntryId", "sortOrder");

-- CreateIndex
CREATE INDEX "journal_entry_lines_accountId_idx" ON "journal_entry_lines"("accountId");

-- CreateIndex
CREATE INDEX "audit_logs_orgId_createdAt_idx" ON "audit_logs"("orgId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_orgId_entityType_entityId_idx" ON "audit_logs"("orgId", "entityType", "entityId");

-- AddForeignKey
ALTER TABLE "branches" ADD CONSTRAINT "branches_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schema_migrations" ADD CONSTRAINT "schema_migrations_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_private_info" ADD CONSTRAINT "user_private_info_uid_fkey" FOREIGN KEY ("uid") REFERENCES "users"("uid") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "currencies" ADD CONSTRAINT "currencies_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exchange_rate_logs" ADD CONSTRAINT "exchange_rate_logs_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "measure_units" ADD CONSTRAINT "measure_units_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "produce_items" ADD CONSTRAINT "produce_items_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_groups" ADD CONSTRAINT "supplier_groups_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_groups" ADD CONSTRAINT "customer_groups_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account_groups" ADD CONSTRAINT "account_groups_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chart_accounts" ADD CONSTRAINT "chart_accounts_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chart_accounts" ADD CONSTRAINT "chart_accounts_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "account_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chart_accounts" ADD CONSTRAINT "chart_accounts_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cashboxes" ADD CONSTRAINT "cashboxes_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmers" ADD CONSTRAINT "farmers_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmers" ADD CONSTRAINT "farmers_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "supplier_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "customer_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brokers" ADD CONSTRAINT "brokers_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consignments" ADD CONSTRAINT "consignments_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consignments" ADD CONSTRAINT "consignments_farmerId_fkey" FOREIGN KEY ("farmerId") REFERENCES "farmers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_farmerId_fkey" FOREIGN KEY ("farmerId") REFERENCES "farmers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_farmerId_fkey" FOREIGN KEY ("farmerId") REFERENCES "farmers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_cashboxId_fkey" FOREIGN KEY ("cashboxId") REFERENCES "cashboxes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_consignmentId_fkey" FOREIGN KEY ("consignmentId") REFERENCES "consignments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "settlements"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_cash_lines" ADD CONSTRAINT "invoice_cash_lines_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_credit_lines" ADD CONSTRAINT "invoice_credit_lines_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_credit_lines" ADD CONSTRAINT "invoice_credit_lines_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_farmerId_fkey" FOREIGN KEY ("farmerId") REFERENCES "farmers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_cashboxId_fkey" FOREIGN KEY ("cashboxId") REFERENCES "cashboxes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_installments" ADD CONSTRAINT "loan_installments_loanId_fkey" FOREIGN KEY ("loanId") REFERENCES "loans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_repayments" ADD CONSTRAINT "loan_repayments_loanId_fkey" FOREIGN KEY ("loanId") REFERENCES "loans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_farmerId_fkey" FOREIGN KEY ("farmerId") REFERENCES "farmers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_cashboxId_fkey" FOREIGN KEY ("cashboxId") REFERENCES "cashboxes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_cashboxId_fkey" FOREIGN KEY ("cashboxId") REFERENCES "cashboxes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cashbox_closures" ADD CONSTRAINT "cashbox_closures_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cashbox_closures" ADD CONSTRAINT "cashbox_closures_cashboxId_fkey" FOREIGN KEY ("cashboxId") REFERENCES "cashboxes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entry_lines" ADD CONSTRAINT "journal_entry_lines_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "journal_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entry_lines" ADD CONSTRAINT "journal_entry_lines_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE;

