-- Migration 0005: PostgreSQL Local Authentication Credentials
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "passwordHash" TEXT;

CREATE INDEX IF NOT EXISTS "users_email_idx" ON "users" ("email");
