-- Non-destructive migration for invoice fee system settings, item/customer fee eligibility, and supplier-as-customer support

ALTER TABLE "companies"
  ADD COLUMN IF NOT EXISTS "enableInvoiceFees" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "defaultInvoiceFee" DECIMAL(18, 2) NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS "showInvoiceLineDate" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "produce_items"
  ADD COLUMN IF NOT EXISTS "isSubjectToFees" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "farmers"
  ADD COLUMN IF NOT EXISTS "isAlsoCustomer" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "isSubjectToFees" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "feeAmount" DECIMAL(18, 2);

ALTER TABLE "customers"
  ADD COLUMN IF NOT EXISTS "isSubjectToFees" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "feeAmount" DECIMAL(18, 2);

-- Allow invoice_credit_lines.customerId to reference either customers or farmers (where isAlsoCustomer = true)
ALTER TABLE "invoice_credit_lines"
  DROP CONSTRAINT IF EXISTS "invoice_credit_lines_customerId_fkey";

ALTER TABLE "companies"
  DROP CONSTRAINT IF EXISTS "chk_companies_default_fee_non_negative";
ALTER TABLE "companies"
  ADD CONSTRAINT "chk_companies_default_fee_non_negative" CHECK ("defaultInvoiceFee" >= 0);

ALTER TABLE "farmers"
  DROP CONSTRAINT IF EXISTS "chk_farmers_fee_amount_non_negative";
ALTER TABLE "farmers"
  ADD CONSTRAINT "chk_farmers_fee_amount_non_negative" CHECK ("feeAmount" IS NULL OR "feeAmount" >= 0);

ALTER TABLE "customers"
  DROP CONSTRAINT IF EXISTS "chk_customers_fee_amount_non_negative";
ALTER TABLE "customers"
  ADD CONSTRAINT "chk_customers_fee_amount_non_negative" CHECK ("feeAmount" IS NULL OR "feeAmount" >= 0);
