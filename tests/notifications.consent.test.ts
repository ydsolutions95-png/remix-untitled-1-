// Phase 1 tests (1/3): consent & templates (node:test)
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  validateTemplate,
  renderTemplate,
  adaptToChannels,
  buildPreferenceSnapshot,
  evaluateConsent,
  selectChannels,
  maskPhone,
} from '../src/services/notifications/index.js';
import type { PartyPreferenceSnapshot } from '../src/services/notifications/index.js';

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

describe('party preferences & consent', () => {
  test('maps party to primary WhatsApp with SMS fallback', () => {
    const p = basePrefs();
    assert.equal(p.primaryChannel, 'whatsapp');
    assert.equal(p.fallbackChannel, 'sms');
  });
  test('party mapped to SMS channel', () => {
    const p = basePrefs({ primaryChannel: 'sms', fallbackChannel: 'none' });
    assert.equal(p.primaryChannel, 'sms');
    assert.equal(p.fallbackChannel, 'none');
  });
  test('disabling one category keeps others enabled', () => {
    const p = basePrefs({ financialEnabled: false });
    assert.equal(evaluateConsent(p, 'financial').allowed, false);
    assert.equal(evaluateConsent(p, 'operational').allowed, true);
  });
  test('phone verification required for financial messages', () => {
    const p = basePrefs({ phoneVerified: false });
    const d = evaluateConsent(p, 'financial', { requireVerifiedPhoneForFinancial: true });
    assert.equal(d.allowed, false);
    assert.equal(d.reason, 'phone_not_verified_financial');
  });
  test('unsubscribe respected globally', () => {
    const p = basePrefs({ unsubscribeDate: '2026-01-01' });
    assert.equal(evaluateConsent(p, 'operational').allowed, false);
    assert.equal(selectChannels(p).length, 0);
  });
  test('promotional requires independent explicit consent', () => {
    const p = basePrefs();
    assert.equal(evaluateConsent(p, 'promotional').allowed, false);
    const p2 = basePrefs({ promotionalEnabled: true });
    assert.equal(evaluateConsent(p2, 'promotional').allowed, true);
  });
  test('phone masking hides all but last 3 digits', () => {
    assert.equal(maskPhone('+967777123456'), '•••••••456');
  });
});

describe('templates', () => {
  test('renders all variables', () => {
    const out = renderTemplate('مرحباً {{party_name}} رصيدك {{balance}} {{currency}}', {
      party_name: 'أحمد',
      balance: '1500',
      currency: 'YER',
    });
    assert.equal(out, 'مرحباً أحمد رصيدك 1500 YER');
  });
  test('missing variable is rejected, not silently blanked', () => {
    assert.throws(() => renderTemplate('رصيدك {{balance}}', {}), /missing_variables:balance/);
  });
  test('unknown variable prevents template activation', () => {
    const v = validateTemplate('مرحباً {{party_name}} فاتورة {{invoice_num}}');
    assert.equal(v.valid, false);
    assert.ok(v.errors.some((e) => e.startsWith('unknown_variable:invoice_num')));
  });
  test('valid template with known variables passes', () => {
    const v = validateTemplate('سند {{voucher_number}} بمبلغ {{paid_amount}} {{currency}}');
    assert.equal(v.valid, true);
  });
  test('unbalanced braces rejected', () => {
    const v = validateTemplate('رصيد {{balance ناقص');
    assert.equal(v.valid, false);
  });
  test('channel adaptation truncates SMS, keeps WhatsApp full', () => {
    const long = 'نص طويل '.repeat(80) + ' {{party_name}}';
    const adapted = adaptToChannels(long, { party_name: 'أحمد' });
    assert.ok(adapted.sms.length <= 480);
    assert.ok(adapted.whatsapp.length > adapted.sms.length);
  });
});
