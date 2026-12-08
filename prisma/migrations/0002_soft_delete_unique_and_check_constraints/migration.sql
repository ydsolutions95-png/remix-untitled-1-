-- Additive non-destructive migration:
-- 1) Partial unique indexes scoped per tenant (orgId) ignoring soft-deleted rows ("deletedAt" IS NULL)
-- 2) Financial & quantity CHECK constraints enforcing DECIMAL positivity/non-negativity at the DB layer

CREATE UNIQUE INDEX IF NOT EXISTS "uq_companies_code_active"
  ON "companies"("code") WHERE "deletedAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_branches_org_code_active"
  ON "branches"("orgId", "code") WHERE "deletedAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_currencies_org_code_active"
  ON "currencies"("orgId", "code") WHERE "deletedAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_measure_units_org_code_active"
  ON "measure_units"("orgId", "code") WHERE "deletedAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_produce_items_org_code_active"
  ON "produce_items"("orgId", "code") WHERE "deletedAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_supplier_groups_org_code_active"
  ON "supplier_groups"("orgId", "code") WHERE "deletedAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_customer_groups_org_code_active"
  ON "customer_groups"("orgId", "code") WHERE "deletedAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_account_groups_org_code_active"
  ON "account_groups"("orgId", "code") WHERE "deletedAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_chart_accounts_org_code_active"
  ON "chart_accounts"("orgId", "code") WHERE "deletedAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_farmers_org_code_active"
  ON "farmers"("orgId", "code") WHERE "deletedAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_customers_org_code_active"
  ON "customers"("orgId", "code") WHERE "deletedAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_brokers_org_code_active"
  ON "brokers"("orgId", "code") WHERE "deletedAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_consignments_org_receipt_no_active"
  ON "consignments"("orgId", "receiptNo") WHERE "deletedAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_inventory_movements_org_no_active"
  ON "inventory_movements"("orgId", "movementNo") WHERE "deletedAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_invoices_org_ref_no_active"
  ON "invoices"("orgId", "refNo") WHERE "deletedAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_loans_org_loan_no_active"
  ON "loans"("orgId", "loanNo") WHERE "deletedAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_settlements_org_no_active"
  ON "settlements"("orgId", "settlementNo") WHERE "deletedAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_cashbox_closures_org_no_active"
  ON "cashbox_closures"("orgId", "closureNo") WHERE "deletedAt" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_journal_entries_org_entry_no_active"
  ON "journal_entries"("orgId", "entryNo") WHERE "deletedAt" IS NULL;

-- Financial & Quantity CHECK constraints (idempotent)
DO $$ BEGIN
  ALTER TABLE "currencies" ADD CONSTRAINT "chk_currencies_exchange_rate_pos" CHECK ("exchangeRate" > 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "exchange_rate_logs" ADD CONSTRAINT "chk_exchange_rate_logs_rates_pos" CHECK ("previousRate" > 0 AND "newRate" > 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "invoices" ADD CONSTRAINT "chk_invoices_non_neg_amounts"
    CHECK ("exchangeRate" > 0 AND "discounts" >= 0 AND "paidAmount" >= 0 AND "commissionRate" >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "invoice_cash_lines" ADD CONSTRAINT "chk_invoice_cash_lines_non_neg"
    CHECK ("qty" > 0 AND "price" >= 0 AND "exchangeRate" > 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "invoice_credit_lines" ADD CONSTRAINT "chk_invoice_credit_lines_non_neg"
    CHECK ("qty" > 0 AND "price" >= 0 AND "fees" >= 0 AND "exchangeRate" > 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "vouchers" ADD CONSTRAINT "chk_vouchers_amount_pos"
    CHECK ("amount" > 0 AND "exchangeRate" > 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "loans" ADD CONSTRAINT "chk_loans_amounts_valid"
    CHECK ("amount" > 0 AND "paidAmount" >= 0 AND "remainingAmount" >= 0 AND "exchangeRate" > 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "journal_entry_lines" ADD CONSTRAINT "chk_journal_lines_non_neg"
    CHECK ("debit" >= 0 AND "credit" >= 0 AND "exchangeRate" > 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "inventory_movements" ADD CONSTRAINT "chk_inventory_qty_non_neg"
    CHECK ("qtyIn" >= 0 AND "qtyOut" >= 0 AND "unitCost" >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
