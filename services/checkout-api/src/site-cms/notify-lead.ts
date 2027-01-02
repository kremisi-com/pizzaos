import { randomUUID } from "node:crypto";
import type { ReleaseTarget, SiteLeadInput } from "@pizzaos/domain";
import { createSmtpOperationalEmailSender, EmailNotSubmittedError } from "../operational-emails";

type LeadSmtp = { smtpUrl: string; emailFrom: string };
export function leadDelivery(config: LeadSmtp & { releaseTarget?: ReleaseTarget }, env: NodeJS.ProcessEnv) {
  if (config.releaseTarget === "sandbox") return undefined;
  if (config.releaseTarget === "production") {
    return env.VERCEL_ENV === "production"
      ? { smtpUrl: config.smtpUrl, emailFrom: config.emailFrom }
      : undefined;
  }
  return env.KREMISI_MAIL_ENDPOINT ?? (env.VERCEL_ENV === "production" ? "https://api.kremisi.com/pizzaos-mail.php" : undefined);
}

const kinds = {
  contact: "Contatti",
  demo: "Demo",
  chains: "Catene",
  waitlist: "Lista d’attesa Complete",
};

const origins = new Map([
  ["nav-demo", "Pulsante demo del menu di navigazione"],
  ["nav", "Menu di navigazione"],
  ["hero", "Sezione iniziale"],
  ["hero-demo", "Pulsante demo della sezione iniziale"],
  ["ai", "Sezione intelligenza artificiale"],
  ["before", "Sezione prima e dopo PizzaOS"],
  ["capacity", "Sezione capacità produttiva"],
  ["operations", "Sezione visualizzazione operativa"],
  ["builder", "Sezione Pizza Builder"],
  ["group", "Sezione ordini di gruppo"],
  ["inventory", "Sezione magazzino"],
  ["delivery", "Sezione consegne"],
  ["marketing", "Sezione marketing"],
  ["analytics", "Sezione statistiche"],
  ["photos", "Sezione importazione menu e fotografie"],
  ["fiscal", "Sezione gestione fiscale"],
  ["savings", "Sezione risparmio"],
  ["catalog", "Catalogo funzionalità"],
  ["faq", "Domande frequenti"],
  ["final", "Sezione finale"],
  ["footer", "Pulsante demo a fondo pagina"],
  ["contact", "Modulo contatti"],
  ["personalized", "Dimostrazione personalizzata"],
  ["pricing", "Sezione prezzi"],
  ["chains", "Sezione catene"],
  ["topic-asporto", "Pagina asporto"],
  ["topic-ordini", "Pagina ordini"],
  ["topic-forno", "Pagina forno"],
  ["topic-online", "Pagina ordini online"],
  ["topic-consegne", "Pagina consegne"],
  ["topic-delivery", "Pagina delivery"],
  ["topic-ai", "Pagina intelligenza artificiale"],
  ["topic-marketing", "Pagina marketing"],
]);

function field(label: string, value?: string) {
  const line = value?.trim().replace(/\s+/gu, " ");
  return line && `${label} — ${line}`;
}

export async function notifyLead(
  lead: SiteLeadInput,
  endpoint: string | LeadSmtp,
): Promise<boolean> {
  const { cta, source, medium, campaign } = lead.attribution ?? {};
  const message = [
    field("Tipo di richiesta", kinds[lead.kind]),
    field("Nome pizzeria", lead.store),
    field("Provenienza", cta && origins.get(cta)),
    field("Sorgente", source),
    field("Mezzo", medium),
    field("Campagna", campaign),
    lead.phone,
    lead.stores && "Sedi " + lead.stores,
    lead.interests,
    lead.message,
  ]
    .filter(Boolean)
    .join("\n");
  if (typeof endpoint !== "string") {
    const from = endpoint.emailFrom;
    const subject = "Nuovo messaggio contatti PizzaOS";
    const text = [
      subject + ":\n",
      lead.name && "Nome completo: " + lead.name,
      "Email o telefono: " + lead.contact,
      "Messaggio:\n" + message,
      "Timestamp: " + new Date().toISOString(),
      "Sorgente: PizzaOS landing contatti",
    ].filter(Boolean).join("\n");
    try {
      const sender = createSmtpOperationalEmailSender({ smtpUrl: endpoint.smtpUrl, from, sendTimeoutMs: 2000 });
      const mail = { to: "info@pizzaos.app", from, messageId: "<" + randomUUID() + "@pizzaos.app>", subject, text };
      try {
        await sender.send(mail);
      } catch (error) {
        if (!(error instanceof EmailNotSubmittedError)) return false;
        await sender.send(mail);
      }
      return true;
    } catch {
      return false;
    }
  }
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
