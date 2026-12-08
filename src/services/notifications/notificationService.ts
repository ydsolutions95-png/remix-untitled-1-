/**
 * NotificationService — the integration seam for the existing ERP engine.
 *
 * ERP services call `emitErpEvent` AFTER the core transaction commits.
 * Contract guarantees:
 *  - Never throws: a notification failure must never roll back / cancel
 *    invoices, vouchers, stock movements or journal entries.
 *  - Idempotent per (event, document, party) via messageId.
 */
import type { ErpEventPayload, DispatchResult, NotificationCategory, PartyType } from './types';
import { buildMessageId, resolveRecipients, type RuleDefinition } from './ruleService';
import { dispatchMessage, type MessagingProvider } from './dispatcher';
import type { PartyPreferenceSnapshot } from './types';

export interface NotificationPersistence {
  /** Insert-only queue write. Return false if messageId already exists (dedupe). */
  enqueue(input: {
    orgId: string;
    messageId: string;
    partyType: string;
    partyId: string;
    templateId: string;
    category: NotificationCategory;
    channel: string;
    payload: Record<string, unknown>;
    scheduledFor?: Date | null;
  }): Promise<boolean>;
  /** Record final result for the message log. */
  recordLog(input: {
    orgId: string;
    messageId: string;
    result: DispatchResult;
    party: { partyType: string; partyId: string; partyName: string };
    templateId: string;
    category: NotificationCategory;
    triggeredBy: string;
  }): Promise<void>;
}

export interface NotificationRuntime {
  rulesFor(orgId: string, event: string): Promise<RuleDefinition[]>;
  preferenceFor(orgId: string, partyType: string, partyId: string): Promise<PartyPreferenceSnapshot | null>;
  persistence: NotificationPersistence;
  providers: Partial<Record<'whatsapp' | 'sms', MessagingProvider>>;
}

/**
 * Fire-and-forget integration hook. Call after successful posting.
 * This function NEVER throws.
 */
export async function emitErpEvent(
  payload: ErpEventPayload,
  runtime: NotificationRuntime,
): Promise<{ handled: boolean; messageIds: string[]; results: DispatchResult[] }> {
  const messageIds: string[] = [];
  const results: DispatchResult[] = [];
  try {
    if (!payload.posted || !payload.party) return { handled: false, messageIds, results };

    const rules = await runtime.rulesFor(payload.orgId, payload.event);
    const recipients = resolveRecipients(rules, payload);
    if (recipients.length === 0) return { handled: false, messageIds, results };

    for (const rcpt of recipients) {
      const messageId = buildMessageId(payload, rcpt.partyId);
      const prefs = await runtime.preferenceFor(payload.orgId, rcpt.partyType, rcpt.partyId);
      if (!prefs) {
        results.push({
          finalStatus: 'failed',
          usedChannel: 'none',
          attempts: [],
          providerMessageId: '',
          fallbackReason: 'no_preferences',
        });
        continue;
      }

      const enqueued = await runtime.persistence.enqueue({
        orgId: payload.orgId,
        messageId,
        partyType: rcpt.partyType,
        partyId: rcpt.partyId,
        templateId: rcpt.templateId,
        category: rcpt.category,
        channel: rcpt.channel,
        payload: { variables: payload.variables, documentId: payload.documentId },
        scheduledFor: null,
      });
      // Idempotency: same messageId already queued/sent → skip silently.
      if (!enqueued) {
        messageIds.push(messageId);
        continue;
      }
      messageIds.push(messageId);

      const body = payload.variables['rendered_body'] ?? '';
      const result = await dispatchMessage({
        messageId,
        category: rcpt.category,
        bodyByChannel: { whatsapp: body, sms: body },
        prefs,
        providers: runtime.providers,
      });
      await runtime.persistence.recordLog({
        orgId: payload.orgId,
        messageId,
        result,
        party: {
          partyType: rcpt.partyType,
          partyId: rcpt.partyId,
          partyName: rcpt.partyName,
        },
        templateId: rcpt.templateId,
        category: rcpt.category,
        triggeredBy: rcpt.ruleId,
      });
      results.push(result);
    }
    return { handled: true, messageIds, results };
  } catch {
    // Swallow: notifications must never break ERP transactions.
    return { handled: false, messageIds, results };
  }
}

export type { PartyType };
