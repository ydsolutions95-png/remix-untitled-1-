-- Migration 0006: Settings enhancements, per-user shortcuts, and scheduled backups
ALTER TABLE "companies"
  ADD COLUMN IF NOT EXISTS "allowEditInvoiceFees" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "enterKeyNavigation" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "autoPostEntries" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "backupSchedule" JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "customShortcuts" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE TABLE IF NOT EXISTS "scheduled_backups" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "createdBy" TEXT NOT NULL,
  "triggerType" TEXT NOT NULL DEFAULT 'scheduled',
  "encrypted" BOOLEAN NOT NULL DEFAULT false,
  "recordCount" INTEGER NOT NULL DEFAULT 0,
  "sizeBytes" INTEGER NOT NULL DEFAULT 0,
  "payloadText" TEXT NOT NULL,
  "notes" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "scheduled_backups_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "scheduled_backups_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "scheduled_backups_orgId_createdAt_idx" ON "scheduled_backups" ("orgId", "createdAt");
