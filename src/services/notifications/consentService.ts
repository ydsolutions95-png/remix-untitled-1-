// NotificationConsentService — preference resolution + consent gating (pure, testable)
import type {
  NotificationCategory,
  NotificationChannel,
  PartyPreferenceSnapshot,
} from './types';

export interface RawPreferenceInput {
  notificationsEnabled: boolean;
  primaryChannel: string;
  fallbackChannel: string;
  primaryPhone: string;
  whatsappPhone: string;
  smsPhone: string;
  phoneVerified: boolean;
  financialEnabled: boolean;
  operationalEnabled: boolean;
  dailySummaryEnabled: boolean;
  remindersEnabled: boolean;
  promotionalEnabled: boolean;
  customEnabled?: boolean;
  preferredLanguage: string;
  unsubscribeDate?: string | null;
}

const asChannel = (v: string): NotificationChannel | 'none' =>
  v === 'whatsapp' || v === 'sms' ? v : 'none';

/** Build a normalized preference snapshot from stored raw fields. */
export function buildPreferenceSnapshot(raw: RawPreferenceInput): PartyPreferenceSnapshot {
  const primary = asChannel(raw.primaryChannel);
  const fallback = asChannel(raw.fallbackChannel);
  const phoneByChannel: Record<NotificationChannel, string> = {
    whatsapp: raw.whatsappPhone || raw.primaryPhone,
    sms: raw.smsPhone || raw.primaryPhone,
  };
  return {
    primaryChannel: primary === 'none' ? 'sms' : primary,
    fallbackChannel: fallback,
    phoneByChannel,
    notificationsEnabled: raw.notificationsEnabled && !raw.unsubscribeDate,
    categoryEnabled: {
      financial: raw.financialEnabled,
      operational: raw.operationalEnabled,
      summary: raw.dailySummaryEnabled,
      promotional: raw.promotionalEnabled,
      reminders: raw.remindersEnabled,
      custom: raw.customEnabled ?? true,
    } as Record<NotificationCategory, boolean>,
    phoneVerified: raw.phoneVerified,
    preferredLanguage: raw.preferredLanguage || 'ar',
    unsubscribeDate: raw.unsubscribeDate ?? null,
  };
}

export interface ConsentDecision {
  allowed: boolean;
  reason: string;
}

/** Central consent gate: global switch, category switch, unsubscribe, phone validity. */
export function evaluateConsent(
  prefs: PartyPreferenceSnapshot,
  category: NotificationCategory,
  opts?: { requireVerifiedPhoneForFinancial?: boolean },
): ConsentDecision {
  if (!prefs.notificationsEnabled) {
    return { allowed: false, reason: 'notifications_disabled' };
  }
  if (prefs.unsubscribeDate) {
    return { allowed: false, reason: 'unsubscribed' };
  }

  if (!prefs.categoryEnabled[category]) {
    return { allowed: false, reason: `category_disabled:${category}` };
  }
  if (
    opts?.requireVerifiedPhoneForFinancial &&
    category === 'financial' &&
    !prefs.phoneVerified
  ) {
    return { allowed: false, reason: 'phone_not_verified_financial' };
  }
  const phone = prefs.phoneByChannel[prefs.primaryChannel];
  if (!phone || phone.replace(/\D/g, '').length < 7) {
    return { allowed: false, reason: 'invalid_phone' };
  }
  return { allowed: true, reason: 'ok' };
}

/** Channel selection honoring primary/fallback with no dual-send. */
export function selectChannels(prefs: PartyPreferenceSnapshot): NotificationChannel[] {
  if (!prefs.notificationsEnabled) return [];
  const channels: NotificationChannel[] = [prefs.primaryChannel];
  if (prefs.fallbackChannel !== 'none' && prefs.fallbackChannel !== prefs.primaryChannel) {
    channels.push(prefs.fallbackChannel);
  }
  return channels;
}

/** Mask a phone number for UI display: keep last 3 digits. */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length <= 3) return '***';
  return `•••••••${digits.slice(-3)}`;
}
