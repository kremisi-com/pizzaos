import type { CustomerContact, CustomerContactApi } from "@pizzaos/domain";

export function createCustomerContactApi(storeId?: string): CustomerContactApi {
  async function request(contact?: CustomerContact, expectedPhone?: string, verificationId?: string): Promise<CustomerContact> {
    const response = await fetch("/api/pilot/v1/pilot/customer-contact" + (!contact && storeId ? "?storeId=" + encodeURIComponent(storeId) : ""), {
      method: contact ? "PUT" : "GET", cache: "no-store", credentials: "same-origin",
      headers: contact ? { "Content-Type": "application/json" } : undefined,
      body: contact ? JSON.stringify({ phone: contact.phone, ...(expectedPhone === undefined ? {} : { expectedPhone }), ...(verificationId ? { verificationId } : {}) }) : undefined
    });
    if (!response.ok) throw new Error("Non è stato possibile aggiornare il telefono. Riprova.");
    return response.json() as Promise<CustomerContact>;
  }
  return { get: () => request(), save: request };
}
