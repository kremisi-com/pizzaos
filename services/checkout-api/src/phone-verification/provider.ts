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
  const channels = (env.TWILIO_VERIFY_CHANNELS ?? "sms,whatsapp").split(",").map(item => item.trim()).filter((item): item is PhoneVerificationChannel => item === "sms" || item === "whatsapp");
  const requirements = [!/^AC[\da-fA-F]{32}$/.test(accountSid) && "TWILIO_ACCOUNT_SID", !authToken && "TWILIO_AUTH_TOKEN", !/^VA[\da-fA-F]{32}$/.test(serviceSid) && "TWILIO_VERIFY_SERVICE_SID", !channels.length && "TWILIO_VERIFY_CHANNELS"].filter((item): item is string => Boolean(item));
  return { accountSid, authToken, serviceSid, channels, requirements };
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
      if (!configuration.channels.includes(channel)) throw new OrderingError("invalid_input", "Canale di verifica non disponibile.");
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
