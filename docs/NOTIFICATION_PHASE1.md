# Notification Module — Phase 1 Integration Guide

This branch contains Phase 1 of the Communication & Notification Center (المرحلة الأولى: الأساس التقني).

## What's on this branch

### 1. Prisma data models — `prisma/notification-models.phase1.prisma`
12 new models, all with `orgId` company isolation + soft-delete pattern matching the existing project:
NotificationProvider, NotificationTemplate, NotificationTemplateVersion,
PartyNotificationPreference, NotificationConsent, NotificationRule,
NotificationQueue, NotificationAttempt, NotificationLog,
NotificationCampaign, NotificationCampaignRecipient, NotificationDailySummary.

**Merge into `prisma/schema.prisma`** (2 steps):
1. Append the full contents of `notification-models.phase1.prisma` just **before** `model DocumentSequence {`.
2. Add to `model Company` (after `documentSequences DocumentSequence[]`):
```prisma
  notificationProviders             NotificationProvider[]
  notificationTemplates             NotificationTemplate[]
  notificationTemplateVersions      NotificationTemplateVersion[]
  partyNotificationPreferences      PartyNotificationPreference[]
  notificationConsents              NotificationConsent[]
  notificationRules                 NotificationRule[]
  notificationQueues                NotificationQueue[]
  notificationAttempts              NotificationAttempt[]
  notificationLogs                  NotificationLog[]
  notificationCampaigns             NotificationCampaign[]
  notificationCampaignRecipients    NotificationCampaignRecipient[]
  notificationDailySummaries        NotificationDailySummary[]
```
(Both edits are already applied in the local verified copy of this branch; see PR body. `npx prisma validate` passes with them.)

### 2. Services — `src/services/notifications/`
- `types.ts` — channels, categories, ERP event payloads (14 events).
- `templateService.ts` — variable validation/rendering, SMS truncation.
- `consentService.ts` — preference snapshot + consent gate + phone masking.
- `dispatcher.ts` — primary→fallback dispatch, no dual-send, unknown≠failure dedup, unified `MessagingProvider` interface.
- `ruleService.ts` — event→recipient resolution, idempotency `messageId`.
- `dailySummaryService.ts` — eligibility, per-party-type aggregation, agency/consignment ownership isolation.
- `scheduler.ts` — company-timezone scheduling math.
- `providers.ts` — Meta WhatsApp Cloud API + HTTP SMS gateway adapters (server-side secrets only).
- `notificationService.ts` — `emitErpEvent()` integration seam: never throws, idempotent per (event, document, party).

### 3. Tests — `tests/notifications.{consent,dispatch,summary}.test.ts`
46 checks across 8 suites. Local run on this branch: **105/105 pass** (91 existing project tests + these), `tsc --noEmit` clean, `prisma validate` valid.

## Environment variables (add to server .env, never VITE_-prefixed)
See `.env.example` changes: `WHATSAPP_PROVIDER/ACCESS_TOKEN/PHONE_NUMBER_ID`, `SMS_PROVIDER/API_KEY/SENDER_ID`, `NOTIFICATION_MAX_ATTEMPTS`, `NOTIFICATION_FALLBACK_ENABLED`.

## Providers verified for Yemen (+967)
- WhatsApp: Meta Cloud API (direct) — templates need Meta approval.
- SMS: BudgetSMS (covers Sabafon/You/Yemen Mobile/Y), sms.to as alternate.

## Not in Phase 1 (per approved plan)
REST endpoints wiring in server.ts, provider DB seeding, `prisma migrate` execution (needs live PostgreSQL), UI screens (Phases 2–5).
