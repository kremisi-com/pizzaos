import type { PhoneVerification, PhoneVerificationApi } from "@pizzaos/domain";

export class PhoneVerificationError extends Error {
  constructor(readonly code: string, message: string, readonly uncertain: boolean) { super(message); }
}

/** Same-origin adapter: credentials and provider selection remain in checkout-api. */
export function createPhoneVerificationApi(storeId?: string): PhoneVerificationApi {
  async function request(path: string, body?: unknown): Promise<PhoneVerification> {
    let response: Response;
    try {
      response = await fetch(`/api/pilot/v1/pilot/phone-verifications${path}`, {
        method: body === undefined ? "GET" : "POST", cache: "no-store", credentials: "same-origin",
        ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      });
    } catch { throw new PhoneVerificationError("network", "Risposta non confermata. Verifica l’esito prima di riprovare.", true); }
    if (!response.ok) {
      const error: unknown = await response.json().catch(() => null);
      const payload = error && typeof error === "object" ? error : {};
      throw new PhoneVerificationError("code" in payload && typeof payload.code === "string" ? payload.code : "unavailable",
        "message" in payload && typeof payload.message === "string" ? payload.message : "Non è stato possibile verificare il telefono.", response.status >= 500);
    }
    try { return await response.json() as PhoneVerification; }
    catch { throw new PhoneVerificationError("invalid_response", "Risposta non disponibile. Verifica l’esito prima di riprovare.", body !== undefined); }
  }
  return {
    start: async input => {
      if (storeId !== undefined && input.storeId !== undefined && input.storeId !== storeId) {
        throw new PhoneVerificationError("invalid_input", "Sede di verifica non valida.", false);
      }
      return request("", storeId === undefined ? input : { ...input, storeId });
    },
    get: id => request(`/${encodeURIComponent(id)}`),
    check: (id, code) => request(`/${encodeURIComponent(id)}/check`, { code })
  };
}
