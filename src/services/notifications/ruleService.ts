// NotificationRuleService — event → recipients resolution (pure core, testable)
import type { ErpEventPayload, NotificationCategory, PartyType } from './types';

export interface RuleDefinition {
  id: string;
  name: string;
  eventType: string;
  documentType: string;
  targetPartyType: string; // 'all' | party type
  conditions: Record<string, unknown>;
  templateId: string;
  sendMode: 'immediate' | 'daily_summary' | 'scheduled' | 'manual';
  scheduleSpec: string;
  channel: string; // 'party_preference' | 'whatsapp' | 'sms'
  priority: number;
  isActive: boolean;
}

/** Document must be posted for event-driven rules to fire. */
export function ruleMatchesEvent(rule: RuleDefinition, payload: ErpEventPayload): boolean {
  if (!rule.isActive) return false;
  if (rule.eventType !== payload.event) return false;
  if (rule.documentType && rule.documentType !== payload.documentType) return false;
  if (rule.sendMode === 'manual') return false;
  // Only posted documents notify when the rule requires posting (default conditions)
  if (rule.conditions?.requirePosted !== false && !payload.posted) return false;
  const target = rule.targetPartyType;
  if (target && target !== 'all' && payload.party && payload.party.partyType !== target) {
    return false;
  }
  return true;
}

export interface ResolvedRecipient {
  partyType: PartyType;
  partyId: string;
  partyName: string;
  ruleId: string;
  templateId: string;
  category: NotificationCategory;
  channel: string;
  sendMode: string;
}

/** Map an ERP event to a notification category (default mapping, overridable by rule). */
export function categoryForEvent(event: string): NotificationCategory {
  if (event.startsWith('PAYMENT') || event === 'ACCOUNT_BALANCE_DUE' || event === 'INVOICE_POSTED') {
    return 'financial';
  }
  if (event.startsWith('CONSIGNMENT') || event.startsWith('STOCK')) return 'operational';
  if (event.startsWith('SALES') || event.startsWith('PURCHASE')) return 'operational';
  return 'custom';
}

/** Deduplicate recipients by party (prevents double notify when multiple rules fire). */
export function resolveRecipients(
  rules: RuleDefinition[],
  payload: ErpEventPayload,
): ResolvedRecipient[] {
  if (!payload.party) return [];
  const seen = new Set<string>();
  const out: ResolvedRecipient[] = [];
  const sorted = [...rules].sort((a, b) => a.priority - b.priority);
  for (const rule of sorted) {
    if (!ruleMatchesEvent(rule, payload)) continue;
    const key = `${payload.party.partyType}:${payload.party.partyId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      partyType: payload.party.partyType,
      partyId: payload.party.partyId,
      partyName: payload.party.partyName,
      ruleId: rule.id,
      templateId: rule.templateId,
      category: categoryForEvent(payload.event),
      channel: rule.channel,
      sendMode: rule.sendMode,
    });
  }
  return out;
}

/**
 * Idempotency key generator: same event + document + party always maps to one
 * messageId, so re-emitted events / retries never create duplicate messages.
 */
export function buildMessageId(payload: ErpEventPayload, partyId?: string): string {
  const p = partyId ?? payload.party?.partyId ?? 'none';
  return `evt:${payload.event}:${payload.orgId}:${payload.documentType}:${payload.documentId}:${p}`;
}
