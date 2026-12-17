import type { SiteLeadInput } from "@pizzaos/domain";

const kinds = {
  contact: "Contatti",
  demo: "Demo",
  chains: "Catene",
  waitlist: "Lista d’attesa Complete",
};

export async function notifyLead(
  lead: SiteLeadInput,
  endpoint: string,
): Promise<boolean> {
  const message = [
    kinds[lead.kind],
    lead.store,
    lead.phone,
    lead.stores && "Sedi " + lead.stores,
    lead.interests,
    lead.message,
  ]
    .filter(Boolean)
    .join("\n");
  const body = new URLSearchParams({
    requestType: "contact",
    name: lead.name,
    emailOrPhone: lead.contact,
    message,
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const result = await fetch(endpoint, {
        method: "POST",
        body,
        redirect: "error",
        signal: AbortSignal.timeout(2000),
      });
      if (result.ok && (await result.json()).success === true) return true;
    } catch {
      // The lead was committed before notification. Never roll it back or log form data.
    }
    if (!attempt) await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return false;
}
