// Phase 1 tests (2/3): dispatch, fallback & rules (node:test)
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildPreferenceSnapshot,
  dispatchMessage,
  ruleMatchesEvent,
  resolveRecipients,
  buildMessageId,
  categoryForEvent,
} from '../src/services/notifications/index.js';
import type {
  PartyPreferenceSnapshot,
  RuleDefinition,
  MessagingProvider,
  ProviderSendResponse,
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

function providerScripted(script: ProviderSendResponse[], calls: string[] = []): MessagingProvider {
  let i = 0;
  return {
    channel: 'whatsapp',
    name: 'scripted',
    async send(req: { channel: string; to: string; body: string }) {
      calls.push(`${req.channel}:${req.to}:${req.body}`);
      return script[Math.min(i++, script.length - 1)];
    },
  } as unknown as MessagingProvider;
}

describe('dispatch & fallback', () => {
  test('WhatsApp success sends via primary only (no dual send)', async () => {
    const calls: string[] = [];
    const whatsapp = providerScripted(
      [{ accepted: true, definitiveFailure: false, providerMessageId: 'wam1' }],
      calls,
    );
    const result = await dispatchMessage({
      messageId: 'm1',
      category: 'financial',
      bodyByChannel: { whatsapp: 'hi', sms: 'hi' },
      prefs: basePrefs(),
      providers: { whatsapp, sms: undefined },
    });
    assert.equal(result.finalStatus, 'sent');
    assert.equal(result.usedChannel, 'whatsapp');
    assert.equal(result.providerMessageId, 'wam1');
    assert.equal(calls.length, 1);
  });

  test('WhatsApp definitive failure falls back to SMS', async () => {
    const calls: string[] = [];
    const whatsapp = providerScripted(
      [{ accepted: false, definitiveFailure: true, errorText: 'invalid_wa_id' }],
      calls,
    );
    const sms = providerScripted(
      [{ accepted: true, definitiveFailure: false, providerMessageId: 'sm1' }],
      calls,
    );
    (sms as { channel: string }).channel = 'sms';
    const result = await dispatchMessage({
      messageId: 'm2',
      category: 'operational',
      bodyByChannel: { whatsapp: 'hi', sms: 'hi' },
      prefs: basePrefs(),
      providers: { whatsapp, sms },
    });
    assert.equal(result.finalStatus, 'sent');
    assert.equal(result.usedChannel, 'sms');
    assert.ok(result.fallbackReason.includes('whatsapp:definitive_failure'));
    assert.equal(calls.length, 2);
  });

  test('SMS-only success path', async () => {
    const result = await dispatchMessage({
      messageId: 'm3',
      category: 'operational',
      bodyByChannel: { whatsapp: 'hi', sms: 'hi' },
      prefs: basePrefs({ primaryChannel: 'sms', fallbackChannel: 'none' }),
      providers: {
        sms: {
          channel: 'sms',
          name: 'sms',
          async send() {
            return { accepted: true, definitiveFailure: false, providerMessageId: 'sm2' };
          },
        } as MessagingProvider,
      },
    });
    assert.equal(result.finalStatus, 'sent');
    assert.equal(result.usedChannel, 'sms');
  });

  test('both channels failing ends failed with reasons', async () => {
    const fail = (ch: string): MessagingProvider =>
      ({
        channel: ch,
        name: 'fail',
        async send() {
          return { accepted: false, definitiveFailure: true, errorText: 'down' };
        },
      }) as unknown as MessagingProvider;
    const result = await dispatchMessage({
      messageId: 'm4',
      category: 'operational',
      bodyByChannel: { whatsapp: 'hi', sms: 'hi' },
      prefs: basePrefs(),
      providers: { whatsapp: fail('whatsapp'), sms: fail('sms') },
    });
    assert.equal(result.finalStatus, 'failed');
    assert.equal(result.usedChannel, 'none');
    assert.ok(result.fallbackReason.includes('sms:definitive_failure'));
  });

  test('no duplicate send: unknown provider state never triggers fallback', async () => {
    const calls: string[] = [];
    const whatsapp = providerScripted(
      [{ accepted: false, definitiveFailure: false, errorText: 'timeout' }],
      calls,
    );
    const result = await dispatchMessage({
      messageId: 'm5',
      category: 'operational',
      bodyByChannel: { whatsapp: 'hi', sms: 'hi' },
      prefs: basePrefs(),
      providers: { whatsapp, sms: undefined },
    });
    assert.equal(result.finalStatus, 'pending');
    assert.equal(result.usedChannel, 'whatsapp');
    assert.equal(calls.length, 1);
  });

  test('consent-blocked message is skipped with reason, no provider call', async () => {
    const calls: string[] = [];
    const whatsapp = providerScripted([{ accepted: true, definitiveFailure: false }], calls);
    const result = await dispatchMessage({
      messageId: 'm6',
      category: 'promotional',
      bodyByChannel: { whatsapp: 'hi', sms: 'hi' },
      prefs: basePrefs(),
      providers: { whatsapp },
    });
    assert.equal(result.finalStatus, 'failed');
    assert.equal(result.fallbackReason, 'category_disabled:promotional');
    assert.equal(calls.length, 0);
  });

  test('provider message id recorded on success', async () => {
    const result = await dispatchMessage({
      messageId: 'm7',
      category: 'operational',
      bodyByChannel: { whatsapp: 'hi', sms: 'hi' },
      prefs: basePrefs(),
      providers: { whatsapp: providerScripted([{ accepted: true, definitiveFailure: false, providerMessageId: 'wam-77' }]) },
    });
    assert.equal(result.providerMessageId, 'wam-77');
  });
});

describe('rules engine', () => {
  const rule: RuleDefinition = {
    id: 'r1',
    name: 'voucher posted → notify party',
    eventType: 'PAYMENT_RECEIVED',
    documentType: 'voucher',
    targetPartyType: 'customer',
    conditions: {},
    templateId: 't1',
    sendMode: 'immediate',
    scheduleSpec: '',
    channel: 'party_preference',
    priority: 5,
    isActive: true,
  };

  const payload: ErpEventPayload = {
    event: 'PAYMENT_RECEIVED',
    orgId: 'org1',
    documentType: 'voucher',
    documentId: 'doc1',
    posted: true,
    party: { partyType: 'customer', partyId: 'c1', partyName: 'عميل' },
    variables: { balance: '100' },
  };

  test('immediate rule fires for matching posted event', () => {
    assert.equal(ruleMatchesEvent(rule, payload), true);
  });
  test('unposted document does not notify when posting required', () => {
    assert.equal(ruleMatchesEvent(rule, { ...payload, posted: false }), false);
  });
  test('re-emitted event maps to identical messageId (idempotency)', () => {
    assert.equal(buildMessageId(payload), buildMessageId(payload));
  });
  test('recipients deduplicated across overlapping rules', () => {
    const r2: RuleDefinition = { ...rule, id: 'r2', priority: 1 };
    const rcpts = resolveRecipients([rule, r2], payload);
    assert.equal(rcpts.length, 1);
    assert.equal(rcpts[0].ruleId, 'r2');
  });
  test('event category mapping', () => {
    assert.equal(categoryForEvent('PAYMENT_RECEIVED'), 'financial');
    assert.equal(categoryForEvent('CONSIGNMENT_RECEIVED'), 'operational');
  });
  test('inactive rule never fires', () => {
    assert.equal(ruleMatchesEvent({ ...rule, isActive: false }, payload), false);
  });
});
