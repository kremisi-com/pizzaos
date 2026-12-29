import type { DeliveryResult, ProposalRecord, ProposalSettings } from "@pizzaos/domain";
import {
  EmailNotSubmittedError,
  type OperationalEmailMessage,
  type OperationalEmailOptions
} from "../operational-emails";
import { randomUUID } from "node:crypto";

export async function proposalMail(
  options: OperationalEmailOptions | undefined,
  to: string,
  subject: string,
  text: string,
  attachments?: OperationalEmailMessage["attachments"]
): Promise<DeliveryResult> {
  try {
    if (!options?.sender || !options.from || !(await options.allowRecipient?.(to))) return "failed";
    await options.sender.send({
      to,
      subject,
      text,
      ...(attachments ? { attachments } : {}),
      from: options.from,
      messageId: "<proposal-" + randomUUID() + "@pizzaos.app>"
    });
    return "sent";
  } catch (error) {
    return error instanceof EmailNotSubmittedError ? "failed" : "uncertain";
  }
}
export function receiptCopies(p: ProposalRecord) {
  if (!p.edition || !p.proof) throw new Error("Conferma mancante.");
  return [
    ...Object.entries(p.edition.documents).map(([name, doc]) => ({
      filename: name + ".html",
      content: doc.html,
      contentType: "text/html; charset=utf-8"
    })),
    {
      filename: "ricevuta.json",
      contentType: "application/json",
      content: JSON.stringify(
        {
          id: p.id,
          destinatario: p.recipient,
          profilo: p.profile,
          offerta: p.terms,
          importi: "centesimi EUR",
          piano: p.planName,
          incluse: p.benefits,
          scadenza: p.expiry,
          conferma: p.proof,
          edizione: p.edition.version
        },
        null,
        2
      )
    }
  ];
}
export const money = (cents: number) =>
  new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(cents / 100);
export function receiptText(p: ProposalRecord, url: string) {
  const t = p.terms;
  return [
    "Abbiamo ricevuto la conferma di " +
      p.profile.firstName +
      " " +
      p.profile.lastName +
      " per " +
      p.profile.company +
      ".",
    "Riferimento " + p.id + " · " + p.proof?.acceptedAt,
    "Piano " + p.planName + " · " + money(t.monthly) + " al mese · " + t.tax,
    "Attivazione " + money(t.activation) + " · decorrenza " + (t.start || "dalla pubblicazione"),
    t.free ? "Periodo gratuito di " + t.free + (t.unit === "days" ? " giorni" : " mesi") : "",
    t.discountMonths ? money(t.discounted) + " al mese per i primi " + t.discountMonths + " mesi a pagamento" : "",
    t.notes,
    "Offerta, condizioni e accordo sul trattamento accettati. Presa visione dell’informativa privacy.",
    "Edizione " + p.edition?.version,
    "Ricevuta e documenti in allegato. Link personale disponibile fino al " + p.expiry,
    url
  ]
    .filter(Boolean)
    .join("\n");
}
export function bankText(settings: ProposalSettings, reference: string, cents: number) {
  return [
    "Canone PizzaOS · " + money(cents),
    "Beneficiario " + settings.account,
    "IBAN " + settings.iban,
    settings.bic && "BIC " + settings.bic,
    "Causale " + reference,
    settings.instructions
  ]
    .filter(Boolean)
    .join("\n");
}
