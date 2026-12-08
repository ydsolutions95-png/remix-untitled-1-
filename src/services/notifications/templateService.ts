// NotificationTemplateService — template validation + variable rendering (pure, testable)
import type { NotificationCategory } from './types';

export const KNOWN_VARIABLES = [
  'party_name',
  'company_name',
  'invoice_number',
  'invoice_date',
  'transaction_date',
  'item_name',
  'quantity',
  'unit',
  'unit_price',
  'total_amount',
  'paid_amount',
  'remaining_amount',
  'balance',
  'currency',
  'exchange_rate',
  'payment_method',
  'farmer_name',
  'warehouse_name',
  'voucher_number',
  'document_number',
  'report_date',
  'daily_transactions',
  'notes',
] as const;

const VAR_RE = /\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g;

export interface TemplateValidationResult {
  valid: boolean;
  errors: string[];
  variablesUsed: string[];
}

/** Validate a template body: only known variables, balanced braces. */
export function validateTemplate(content: string): TemplateValidationResult {
  const errors: string[] = [];
  const variablesUsed: string[] = [];

  // Detect unbalanced braces
  const opens = (content.match(/\{\{/g) || []).length;
  const closes = (content.match(/\}\}/g) || []).length;
  if (opens !== closes) {
    errors.push('unbalanced_template_variables');
  }

  let m: RegExpExecArray | null;
  VAR_RE.lastIndex = 0;
  while ((m = VAR_RE.exec(content)) !== null) {
    const name = m[1];
    if (!variablesUsed.includes(name)) variablesUsed.push(name);
    if (!(KNOWN_VARIABLES as readonly string[]).includes(name)) {
      errors.push(`unknown_variable:${name}`);
    }
  }
  return { valid: errors.length === 0, errors, variablesUsed };
}

/** Which required variables of a template are missing from a given context. */
export function missingVariables(content: string, context: Record<string, string>): string[] {
  const { variablesUsed } = validateTemplate(content);
  return variablesUsed.filter((v) => !(v in context));
}

/** Render a template. Throws if a used variable is missing from context. */
export function renderTemplate(content: string, context: Record<string, string>): string {
  const missing = missingVariables(content, context);
  if (missing.length > 0) {
    throw new Error(`missing_variables:${missing.join(',')}`);
  }
  return content.replace(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g, (_all, name) => context[name] ?? '');
}

/** SMS bodies must fit a conservative single-segment budget for Arabic content. */
export function truncateForSms(content: string, maxChars = 480): string {
  if (content.length <= maxChars) return content;
  return `${content.slice(0, maxChars - 1)}…`;
}

export interface ChannelAdaptation {
  whatsapp: string;
  sms: string;
}

/** Produce per-channel bodies from one template (WhatsApp keeps full text; SMS compact). */
export function adaptToChannels(content: string, context: Record<string, string>): ChannelAdaptation {
  const rendered = renderTemplate(content, context);
  return { whatsapp: rendered, sms: truncateForSms(rendered) };
}

export type TemplateStatus = 'draft' | 'active' | 'disabled';
export type TemplateCategory = NotificationCategory;
