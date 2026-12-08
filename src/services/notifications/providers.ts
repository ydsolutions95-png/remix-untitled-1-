// Provider adapters — unified MessagingProvider implementations.
// Secrets are read from server-side env only; never embedded in client code.
import type { MessagingProvider, ProviderSendRequest, ProviderSendResponse } from './dispatcher';

/**
 * WhatsApp Business Cloud API (Meta).
 * Real HTTP integration; endpoint per Meta Cloud API docs.
 */
export class MetaWhatsAppCloudProvider implements MessagingProvider {
  readonly channel = 'whatsapp' as const;
  readonly name = 'meta_cloud';

  constructor(
    private readonly accessToken: string,
    private readonly phoneNumberId: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly apiBase = 'https://graph.facebook.com/v21.0',
  ) {}

  async send(req: ProviderSendRequest): Promise<ProviderSendResponse> {
    if (!this.accessToken || !this.phoneNumberId) {
      return { accepted: false, definitiveFailure: true, errorText: 'provider_not_configured' };
    }
    try {
      const res = await this.fetchImpl(
        `${this.apiBase}/${this.phoneNumberId}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: req.to.replace(/^\+/, ''),
            type: 'text',
            text: { body: req.body },
          }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        messages?: { id: string }[];
        error?: { message?: string; code?: number };
      };
      if (res.ok && data.messages?.[0]?.id) {
        return { accepted: true, definitiveFailure: false, providerMessageId: data.messages[0].id };
      }
      // 4xx = definitive; 5xx = unknown (retry later, no fallback on unknown)
      const definitive = res.status >= 400 && res.status < 500;
      return {
        accepted: false,
        definitiveFailure: definitive,
        errorText: data.error?.message ?? `http_${res.status}`,
      };
    } catch (err) {
      // Network errors are unknown state — never definitive (prevents duplicate send).
      return {
        accepted: false,
        definitiveFailure: false,
        errorText: err instanceof Error ? err.message : 'network_error',
      };
    }
  }
}

/**
 * Generic HTTP SMS gateway (BudgetSMS-compatible simple GET/POST style adapter).
 * A concrete gateway class per provider can subclass/replace this without
 * touching business logic (unified provider interface).
 */
export class HttpSmsProvider implements MessagingProvider {
  readonly channel = 'sms' as const;
  readonly name: string;

  constructor(
    private readonly apiKey: string,
    private readonly senderId: string,
    private readonly endpoint: string,
    providerName = 'generic_http_sms',
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.name = providerName;
  }

  async send(req: ProviderSendRequest): Promise<ProviderSendResponse> {
    if (!this.apiKey) {
      return { accepted: false, definitiveFailure: true, errorText: 'provider_not_configured' };
    }
    try {
      const url = new URL(this.endpoint);
      url.searchParams.set('apikey', this.apiKey);
      url.searchParams.set('sender', this.senderId);
      url.searchParams.set('to', req.to.replace(/^\+/, ''));
      url.searchParams.set('message', req.body);
      const res = await this.fetchImpl(url.toString(), { method: 'POST' });
      const text = await res.text();
      if (res.ok) {
        return { accepted: true, definitiveFailure: false, providerMessageId: text.slice(0, 128) };
      }
      const definitive = res.status >= 400 && res.status < 500;
      return { accepted: false, definitiveFailure: definitive, errorText: `http_${res.status}` };
    } catch (err) {
      return {
        accepted: false,
        definitiveFailure: false,
        errorText: err instanceof Error ? err.message : 'network_error',
      };
    }
  }
}

/** No-op provider used when a channel is disabled (records skipped, never sends). */
export class DisabledProvider implements MessagingProvider {
  readonly channel: 'whatsapp' | 'sms';
  readonly name = 'disabled';
  constructor(channel: 'whatsapp' | 'sms') {
    this.channel = channel;
  }
  async send(_req: ProviderSendRequest): Promise<ProviderSendResponse> {
    return { accepted: false, definitiveFailure: true, errorText: 'provider_disabled' };
  }
}
