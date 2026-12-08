-- ============================================================================
-- Migration 0004: ERP Enhancements (#8 through #23)
-- 1. Company settings (#8 lump-sum withdrawals, #10 expense rules, #11 collectors, #15 accounts)
-- 2. Cashbox chartAccountId (#16)
-- 3. Parties commissionRate (#18) & SMS/WhatsApp flags (#19, #20)
-- 4. Drop org-wide unique invoice refNo index (#12 duplicate refNo for same supplier)
-- 5. Drop strict cashbox FK on invoices/vouchers so collectors ('collector_<id>') can be referenced (#11)
-- ============================================================================

ALTER TABLE "companies"
  ADD COLUMN IF NOT EXISTS "postWithdrawalsAsLumpSum" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "showCollectorsInCashboxes" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "mainCashboxAccountId" TEXT NOT NULL DEFAULT 'acc_1101',
  ADD COLUMN IF NOT EXISTS "cashShortageAccountId" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "cashSurplusAccountId" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "invoiceExpenseRules" JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE "cashboxes"
  ADD COLUMN IF NOT EXISTS "chartAccountId" TEXT;

ALTER TABLE "farmers"
  ADD COLUMN IF NOT EXISTS "commissionRate" DECIMAL(10, 4),
  ADD COLUMN IF NOT EXISTS "enableSms" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "enableWhatsapp" BOOLEAN NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_farmers_commission_rate_range'
  ) THEN
    ALTER TABLE "farmers"
      ADD CONSTRAINT "chk_farmers_commission_rate_range"
      CHECK ("commissionRate" IS NULL OR ("commissionRate" >= 0 AND "commissionRate" <= 100));
  END IF;
END $$;

ALTER TABLE "customers"
  ADD COLUMN IF NOT EXISTS "enableSms" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "enableWhatsapp" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "brokers"
  ADD COLUMN IF NOT EXISTS "enableSms" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "enableWhatsapp" BOOLEAN NOT NULL DEFAULT false;

DROP INDEX IF EXISTS "uq_invoices_org_ref_no_active";

ALTER TABLE "invoices" DROP CONSTRAINT IF EXISTS "invoices_cashboxId_fkey";
ALTER TABLE "vouchers" DROP CONSTRAINT IF EXISTS "vouchers_cashboxId_fkey";

CREATE INDEX IF NOT EXISTS "invoices_orgId_cashboxId_idx" ON "invoices"("orgId", "cashboxId");
