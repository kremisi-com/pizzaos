import type { PhoneVerificationChannel } from "@pizzaos/domain";
import { OrderingError } from "../ordering-error";

export interface PhoneVerificationProvider {
  start(phone: string, channel: PhoneVerificationChannel): Promise<{ id: string }>;
  check(providerId: string, code: string): Promise<boolean>;
  /** Reconcile an uncertain check without sending another message or reusing its code. */
  status?(providerId: string): Promise<"pending" | "approved" | "failed" | "expired">;
}

export function readPhoneVerificationConfiguration(env: Record<string, string | undefined>) {
  const accountSid = env.TWILIO_ACCOUNT_SID?.trim() ?? "";
  const authToken = env.TWILIO_AUTH_TOKEN?.trim() ?? "";
  const serviceSid = env.TWILIO_VERIFY_SERVICE_SID?.trim() ?? "";
  const channels: PhoneVerificationChannel[] = ["sms"];
  const requirements = [!/^AC[\da-fA-F]{32}$/.test(accountSid) && "TWILIO_ACCOUNT_SID", !authToken && "TWILIO_AUTH_TOKEN", !/^VA[\da-fA-F]{32}$/.test(serviceSid) && "TWILIO_VERIFY_SERVICE_SID"].filter((item): item is string => Boolean(item));
  return { accountSid, authToken, serviceSid, channels, requirements };
}

export function readMetaVerificationConfiguration(env: Record<string, string | undefined>) {
  const accessToken = env.META_WHATSAPP_ACCESS_TOKEN?.trim() ?? "";
  const phoneNumberId = env.META_WHATSAPP_PHONE_NUMBER_ID?.trim() ?? "";
  const template = env.META_WHATSAPP_AUTH_TEMPLATE?.trim() ?? "";
  const apiVersion = env.META_WHATSAPP_API_VERSION?.trim() ?? "";
  const otpSecret = env.PHONE_VERIFICATION_OTP_SECRET?.trim() ?? "";
  const requirements = [!accessToken && "META_WHATSAPP_ACCESS_TOKEN", !/^\d+$/.test(phoneNumberId) && "META_WHATSAPP_PHONE_NUMBER_ID",
    !/^[a-z0-9_]+$/.test(template) && "META_WHATSAPP_AUTH_TEMPLATE", !/^v\d+\.\d+$/.test(apiVersion) && "META_WHATSAPP_API_VERSION",
    Buffer.byteLength(otpSecret) < 32 && "PHONE_VERIFICATION_OTP_SECRET"].filter((item): item is string => Boolean(item));
  return { accessToken, phoneNumberId, template, apiVersion, otpSecret, requirements };
}

export interface WhatsAppVerificationSender {
  send(phone: string, code: string): Promise<{ id: string }>;
}

/** Sends an approved Italian authentication template; it never validates customer codes. */
export function createMetaVerificationSender(configuration: ReturnType<typeof readMetaVerificationConfiguration>, request: typeof fetch = fetch): WhatsAppVerificationSender {
  return {
    async send(phone, code) {
      if (configuration.requirements.length) throw new OrderingError("service_unavailable", "Verifica WhatsApp non configurata.");
      const response = await request(`https://graph.facebook.com/${configuration.apiVersion}/${configuration.phoneNumberId}/messages`, {
        method: "POST", signal: AbortSignal.timeout(8_000),
        headers: { Authorization: `Bearer ${configuration.accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ messaging_product: "whatsapp", to: phone.replace(/^\+/, ""), type: "template",
          template: { name: configuration.template, language: { code: "it" }, components: [
            { type: "body", parameters: [{ type: "text", text: code }] },
            { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] }
          ] } })
      });
      // Do not retain or expose Meta response payloads, including configuration errors.
      if (!response.ok) throw new OrderingError("service_unavailable", "Invio WhatsApp non confermato. Controlla l’esito prima di riprovare.");
      const value: unknown = await response.json();
      const messages = value && typeof value === "object" && "messages" in value ? value.messages : null;
      const first: unknown = Array.isArray(messages) ? messages[0] : null;
      if (!first || typeof first !== "object" || !("id" in first) || typeof first.id !== "string" || !first.id) {
        throw new OrderingError("service_unavailable", "Invio WhatsApp non confermato.");
      }
      return { id: first.id };
    }
  };
}

export function createTwilioVerificationProvider(configuration: ReturnType<typeof readPhoneVerificationConfiguration>, request: typeof fetch = fetch): PhoneVerificationProvider {
  const base = `https://verify.twilio.com/v2/Services/${configuration.serviceSid}`;
  async function call(path: string, data?: URLSearchParams): Promise<Record<string, unknown>> {
    if (configuration.requirements.length) throw new OrderingError("service_unavailable", "Verifica telefono non configurata.");
    const response = await request(`${base}/${path}`, {
      method: data ? "POST" : "GET", signal: AbortSignal.timeout(8_000),
      headers: { Authorization: `Basic ${Buffer.from(`${configuration.accountSid}:${configuration.authToken}`).toString("base64")}`, ...(data ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
      ...(data ? { body: data.toString() } : {})
    });
    if (!response.ok) {
      // Never retain provider payloads: they may contain telephone numbers or authentication details.
      // Verify deletes resources after approval too: absence cannot prove failure or expiry.
      if (response.status === 404) throw new OrderingError("service_unavailable", "Esito del provider non riconciliabile: la verifica non è più consultabile.");
      if (response.status >= 400 && response.status < 500 && response.status !== 429) throw new OrderingError("invalid_input", "Verifica non disponibile: controlla il numero o il codice.");
      throw new OrderingError("service_unavailable", "Esito del provider da verificare. Riprova la lettura.");
    }
    const value: unknown = await response.json();
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new OrderingError("service_unavailable", "Risposta del provider non disponibile.");
    return value as Record<string, unknown>;
  }
  return {
    async start(phone, channel) {
      if (channel !== "sms" || !configuration.channels.includes(channel)) throw new OrderingError("invalid_input", "Canale di verifica non disponibile.");
      const result = await call("Verifications", new URLSearchParams({ To: phone, Channel: channel, Locale: "it" }));
      if (typeof result.sid !== "string" || !/^VE[\da-fA-F]{32}$/.test(result.sid)) throw new OrderingError("service_unavailable", "Esito dell’invio da verificare.");
      return { id: result.sid };
    },
    async check(providerId, code) {
      const result = await call("VerificationCheck", new URLSearchParams({ VerificationSid: providerId, Code: code }));
      return result.status === "approved";
    },
    async status(providerId) {
      const result = await call(`Verifications/${encodeURIComponent(providerId)}`);
      return result.status === "approved" ? "approved" : result.status === "pending" ? "pending" : result.status === "expired" ? "expired" : "failed";
    }
  };
}
