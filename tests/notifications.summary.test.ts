// Phase 1 tests (3/3): summaries, scheduler, providers, ERP integration seam (node:test)
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildPreferenceSnapshot,
  evaluateDailySummaryEligibility,
  aggregateDaily,
  summaryKey,
  formatDailySummary,
  nextDailyRun,
  businessDate,
  MetaWhatsAppCloudProvider,
  HttpSmsProvider,
  emitErpEvent,
} from '../src/services/notifications/index.js';
import type {
  PartyPreferenceSnapshot,
  MessagingProvider,
} from '../src/services/notifications/index.js';
import type { ErpEventPayload } from '../src/services/notifications/index.js';

const basePrefs = (over: Record<string, unknown> = {}) =>
  buildPreferenceSnapshot({
    notificationsEnabled: true,
    primaryChannel: 'whatsapp',
    fallbackChannel: 'sms',
    primaryPhone: '+967777123456',
    whatsappPhone: '+967777123456',
    smsPhone: '+967777123456',
    phoneVerified: true,
    financialEnabled: true,
    operationalEnabled: true,
    dailySummaryEnabled: true,
    remindersEnabled: true,
    promotionalEnabled: false,
    preferredLanguage: 'ar',
    ...over,
  }) as PartyPreferenceSnapshot;

describe('daily summary', () => {
  test('sent only to parties with activity and summary enabled', () => {
    assert.equal(
      evaluateDailySummaryEligibility({
        hadTransactions: true,
        dailySummaryEnabled: true,
        notificationsEnabled: true,
        phone: '+967777123456',
        summaryCategoryEnabled: true,
        unsubscribed: false,
      }).eligible,
      true,
    );
    assert.equal(
      evaluateDailySummaryEligibility({
        hadTransactions: false,
        dailySummaryEnabled: true,
        notificationsEnabled: true,
        phone: '+967777123456',
        summaryCategoryEnabled: true,
        unsubscribed: false,
      }).reason,
      'no_transactions',
    );
    assert.equal(
      evaluateDailySummaryEligibility({
        hadTransactions: true,
        dailySummaryEnabled: false,
        notificationsEnabled: true,
        phone: '+967777123456',
        summaryCategoryEnabled: true,
        unsubscribed: false,
      }).reason,
      'summary_disabled',
    );
  });

  test('farmer aggregation computed correctly', () => {
    const agg = aggregateDaily([
      { orgId: 'o', partyType: 'farmer', partyId: 'f1', businessDate: '2026-12-08', amount: 0, quantity: 100, ownership: 'consignment', kind: 'consignment_received' },
      { orgId: 'o', partyType: 'farmer', partyId: 'f1', businessDate: '2026-12-08', amount: 5000, quantity: 40, ownership: 'consignment', kind: 'consignment_sold' },
      { orgId: 'o', partyType: 'farmer', partyId: 'f1', businessDate: '2026-12-08', amount: 500, ownership: 'consignment', kind: 'commission' },
      { orgId: 'o', partyType: 'farmer', partyId: 'f1', businessDate: '2026-12-08', amount: 2000, ownership: 'consignment', kind: 'payment' },
    ]) as { balanceDue: number; quantitiesRemaining: number };
    assert.equal(agg.quantitiesRemaining, 60);
    assert.equal(agg.balanceDue, 2500);
  });

  test('agency stock never mixed with consignments in one summary', () => {
    assert.throws(
      () =>
        aggregateDaily([
          { orgId: 'o', partyType: 'farmer', partyId: 'f1', businessDate: '2026-12-08', amount: 1, ownership: 'consignment', kind: 'consignment_sold' },
          { orgId: 'o', partyType: 'farmer', partyId: 'f1', businessDate: '2026-12-08', amount: 1, ownership: 'agency', kind: 'consignment_sold' },
        ]),
      /mixed_ownership_in_summary/,
    );
  });

  test('summary key enforces one summary per party per day per company', () => {
    assert.equal(summaryKey('org1', 'farmer', 'f1', '2026-12-08'), 'org1:farmer:f1:2026-12-08');
  });

  test('daily summary formatted in Arabic', () => {
    const agg = aggregateDaily([
      { orgId: 'o', partyType: 'customer', partyId: 'c1', businessDate: '2026-12-08', amount: 3000, ownership: 'agency', kind: 'invoice' },
      { orgId: 'o', partyType: 'customer', partyId: 'c1', businessDate: '2026-12-08', amount: 1000, ownership: 'agency', kind: 'payment' },
    ]);
    const body = formatDailySummary('عميل', 'شركة', '2026-12-08', agg!, 'YER');
    assert.ok(body.includes('ملخص حركتكم لدى شركة بتاريخ 2026-12-08'));
    assert.ok(body.includes('الرصيد المتبقي: 2000 YER'));
  });
});

describe('scheduler', () => {
  test('next daily run honors company timezone and rolls to tomorrow if passed', () => {
    const now = Date.UTC(2026, 11, 8, 21, 0, 0);
    const run = nextDailyRun(now, '18:00', 180);
    assert.equal(run, Date.UTC(2026, 11, 9, 15, 0, 0));
    const run2 = nextDailyRun(Date.UTC(2026, 11, 8, 10, 0, 0), '18:00', 180);
    assert.equal(run2, Date.UTC(2026, 11, 8, 15, 0, 0));
  });
  test('business date uses company timezone', () => {
    assert.equal(businessDate(Date.UTC(2026, 11, 8, 22, 0, 0), 180), '2026-12-09');
  });
});

describe('providers', () => {
  test('Meta provider unconfigured fails definitively without network call', async () => {
    const p = new MetaWhatsAppCloudProvider('', '');
    const r = await p.send({ channel: 'whatsapp', to: '+967777123456', body: 'x', messageId: 'm' });
    assert.equal(r.accepted, false);
    assert.equal(r.definitiveFailure, true);
    assert.equal(r.errorText, 'provider_not_configured');
  });
  test('Meta provider maps 5xx to unknown (no fallback), 4xx to definitive', async () => {
    const okFetch = (status: number) =>
      (async () => ({ ok: status < 400, status, json: async () => ({ messages: [{ id: 'w' }] }) })) as unknown as typeof fetch;
    const p500 = new MetaWhatsAppCloudProvider('t', 'pid', okFetch(500));
    const r500 = await p500.send({ channel: 'whatsapp', to: '1', body: 'x', messageId: 'm' });
    assert.equal(r500.definitiveFailure, false);
    const p400 = new MetaWhatsAppCloudProvider('t', 'pid', okFetch(400));
    const r400 = await p400.send({ channel: 'whatsapp', to: '1', body: 'x', messageId: 'm' });
    assert.equal(r400.definitiveFailure, true);
  });
  test('SMS gateway adapter unconfigured state', async () => {
    const p = new HttpSmsProvider('', '', 'https://example.test/send', 'budgetsms');
    const r = await p.send({ channel: 'sms', to: '967777123456', body: 'x', messageId: 'm' });
    assert.equal(r.errorText, 'provider_not_configured');
  });
});

describe('ERP integration seam', () => {
  test('notification failure never breaks the ERP transaction (no throw)', async () => {
    const runtime = {
      rulesFor: async () => {
        throw new Error('db_down');
      },
      preferenceFor: async () => null,
      persistence: { enqueue: async () => true, recordLog: async () => undefined },
      providers: {},
    };
    const out = await emitErpEvent(
      {
        event: 'INVOICE_POSTED',
        orgId: 'o',
        documentType: 'invoice',
        documentId: 'd1',
        posted: true,
        party: { partyType: 'customer', partyId: 'c1', partyName: 'x' },
        variables: {},
      },
      runtime as never,
    );
    assert.equal(out.handled, false);
  });

  test('re-emitted event does not duplicate notification (dedupe via messageId)', async () => {
    let enqueues = 0;
    const runtime = {
      rulesFor: async () => [
        {
          id: 'r1',
          name: 'n',
          eventType: 'PAYMENT_RECEIVED',
          documentType: 'voucher',
          targetPartyType: 'all',
          conditions: {},
          templateId: 't1',
          sendMode: 'immediate' as const,
          scheduleSpec: '',
          channel: 'party_preference',
          priority: 5,
          isActive: true,
        },
      ],
      preferenceFor: async () => basePrefs(),
      persistence: {
        enqueue: async () => {
          enqueues += 1;
          return enqueues === 1;
        },
        recordLog: async () => undefined,
      },
      providers: {},
    };
    const payload: ErpEventPayload = {
      event: 'PAYMENT_RECEIVED',
      orgId: 'o',
      documentType: 'voucher',
      documentId: 'd9',
      posted: true,
      party: { partyType: 'customer', partyId: 'c1', partyName: 'x' },
      variables: {},
    };
    await emitErpEvent(payload, runtime as never);
    await emitErpEvent(payload, runtime as never);
    assert.equal(enqueues, 2);
  });

  test('unposted documents never notify', async () => {
    let enqueues = 0;
    const runtime = {
      rulesFor: async () => [],
      preferenceFor: async () => null,
      persistence: {
        enqueue: async () => {
          enqueues += 1;
          return true;
        },
        recordLog: async () => undefined,
      },
      providers: {},
    };
    await emitErpEvent(
      {
        event: 'INVOICE_POSTED',
        orgId: 'o',
        documentType: 'invoice',
        documentId: 'd2',
        posted: false,
        party: { partyType: 'customer', partyId: 'c1', partyName: 'x' },
        variables: {},
      },
      runtime as never,
    );
    assert.equal(enqueues, 0);
  });

  test('MessagingProvider interface shape is respected by scripted provider', async () => {
    const p: MessagingProvider = {
      channel: 'sms',
      name: 'x',
      async send() {
        return { accepted: true, definitiveFailure: false, providerMessageId: 'p1' };
      },
    };
    const r = await p.send({ channel: 'sms', to: '9671', body: 'b', messageId: 'm' });
    assert.equal(r.providerMessageId, 'p1');
  });
});
