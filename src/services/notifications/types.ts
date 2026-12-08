// Notification module shared types (Phase 1)
export type NotificationChannel = 'whatsapp' | 'sms';
export type NotificationCategory =
  | 'financial'
  | 'operational'
  | 'summary'
  | 'promotional'
  | 'custom';
export type PartyType = 'farmer' | 'customer' | 'supplier' | 'broker' | 'employee';

export interface NotificationParty {
  partyType: PartyType;
  partyId: string;
  partyName: string;
}

export interface PartyPreferenceSnapshot {
  primaryChannel: NotificationChannel;
  fallbackChannel: NotificationChannel | 'none';
  phoneByChannel: Record<NotificationChannel, string>;
  notificationsEnabled: boolean;
  categoryEnabled: Record<NotificationCategory, boolean>;
  phoneVerified: boolean;
  preferredLanguage: string;
  unsubscribeDate?: string | null;
}

export interface SendOutcome {
  channel: NotificationChannel;
  status: 'success' | 'failed' | 'unknown' | 'skipped';
  providerMessageId: string;
  errorText: string;
}

export interface DispatchResult {
  finalStatus: 'sent' | 'failed' | 'pending';
  usedChannel: NotificationChannel | 'none';
  attempts: SendOutcome[];
  providerMessageId: string;
  fallbackReason: string;
}

export type ErpNotificationEvent =
  | 'INVOICE_POSTED'
  | 'PAYMENT_RECEIVED'
  | 'PAYMENT_MADE'
  | 'RECEIPT_CONFIRMED'
  | 'CONSIGNMENT_RECEIVED'
  | 'CONSIGNMENT_SOLD'
  | 'CONSIGNMENT_SETTLED'
  | 'PURCHASE_POSTED'
  | 'SALES_POSTED'
  | 'SALES_RETURN_POSTED'
  | 'PURCHASE_RETURN_POSTED'
  | 'STOCK_RECEIPT_POSTED'
  | 'STOCK_ISSUE_POSTED'
  | 'ACCOUNT_BALANCE_DUE';

export interface ErpEventPayload {
  event: ErpNotificationEvent;
  orgId: string;
  documentType: string;
  documentId: string;
  posted: boolean;
  party?: NotificationParty;
  variables: Record<string, string>;
}
