// NotificationDispatcher — channel selection, fallback, dedup & attempt recording (pure core)
import type {
  DispatchResult,
  NotificationChannel,
  PartyPreferenceSnapshot,
  SendOutcome,
} from './types';
import { evaluateConsent, selectChannels } from './consentService';
import type { NotificationCategory } from './types';

export interface ProviderSendRequest {
  channel: NotificationChannel;
  to: string;
  body: string;
  messageId: string;
}

export interface ProviderSendResponse {
  // accepted: provider accepted for delivery; status may still be pending
  accepted: boolean;
  // definitive failure reported by provider
  definitiveFailure: boolean;
  providerMessageId?: string;
  errorText?: string;
}

/** Unified provider interface — swap Meta/BudgetSMS/etc without touching business logic. */
export interface MessagingProvider {
  readonly channel: NotificationChannel;
  readonly name: string;
  send(req: ProviderSendRequest): Promise<ProviderSendResponse>;
}

export interface DispatchOptions {
  messageId: string;
  category: NotificationCategory;
  bodyByChannel: Record<NotificationChannel, string>;
  prefs: PartyPreferenceSnapshot;
  providers: Partial<Record<NotificationChannel, MessagingProvider>>;
  maxAttemptsPerChannel?: number;
  fallbackOnPending?: boolean;
}

const MAX_ATTEMPTS_DEFAULT = 1;

/**
 * Core dispatch algorithm:
 * 1. Consent gate.
 * 2. Send on primary channel; only treat *definitive* failures as failures.
 * 3. Unknown/pending responses never trigger fallback (prevents duplicate sends).
 * 4. On confirmed primary failure, try fallback channel once.
 */
export async function dispatchMessage(opts: DispatchOptions): Promise<DispatchResult> {
  const consent = evaluateConsent(opts.prefs, opts.category);
  if (!consent.allowed) {
    return {
      finalStatus: 'failed',
      usedChannel: 'none',
      attempts: [
        {
          channel: opts.prefs.primaryChannel,
          status: 'skipped',
          providerMessageId: '',
          errorText: consent.reason,
        },
      ],
      providerMessageId: '',
      fallbackReason: consent.reason,
    };
  }

  const order = selectChannels(opts.prefs);
  const attempts: SendOutcome[] = [];
  const fallbackReasons: string[] = [];

  for (const channel of order) {
    const provider = opts.providers[channel];
    const phone = opts.prefs.phoneByChannel[channel];
    const body = opts.bodyByChannel[channel];
    if (!provider) {
      attempts.push({
        channel,
        status: 'skipped',
        providerMessageId: '',
        errorText: 'no_provider_configured',
      });
      fallbackReasons.push(`${channel}:no_provider`);
      continue;
    }
    if (!phone) {
      attempts.push({
        channel,
        status: 'skipped',
        providerMessageId: '',
        errorText: 'no_phone_for_channel',
      });
      fallbackReasons.push(`${channel}:no_phone`);
      continue;
    }

    const maxAttempts = opts.maxAttemptsPerChannel ?? MAX_ATTEMPTS_DEFAULT;
    for (let i = 0; i < maxAttempts; i++) {
      let res: ProviderSendResponse;
      try {
        res = await provider.send({ channel, to: phone, body, messageId: opts.messageId });
      } catch (err) {
        res = {
          accepted: false,
          definitiveFailure: true,
          errorText: err instanceof Error ? err.message : 'provider_error',
        };
      }
      const outcome: SendOutcome = {
        channel,
        status: res.accepted
          ? 'success'
          : res.definitiveFailure
            ? 'failed'
            : 'unknown',
        providerMessageId: res.providerMessageId ?? '',
        errorText: res.errorText ?? '',
      };
      attempts.push(outcome);

      if (res.accepted) {
        return {
          finalStatus: 'sent',
          usedChannel: channel,
          attempts,
          providerMessageId: res.providerMessageId ?? '',
          fallbackReason: fallbackReasons.join(';'),
        };
      }
      if (!res.definitiveFailure) {
        // Unknown/pending: do NOT fallback, do NOT duplicate — leave pending.
        return {
          finalStatus: 'pending',
          usedChannel: channel,
          attempts,
          providerMessageId: res.providerMessageId ?? '',
          fallbackReason: 'unknown_provider_state_no_fallback',
        };
      }
      // definitive failure → next retry (same channel) or fallback
      fallbackReasons.push(`${channel}:definitive_failure${i > 0 ? `:attempt_${i + 1}` : ''}`);
      if (i + 1 < maxAttempts) continue;
    }
  }

  return {
    finalStatus: 'failed',
    usedChannel: 'none',
    attempts,
    providerMessageId: '',
    fallbackReason: fallbackReasons.join(';'),
  };
}
