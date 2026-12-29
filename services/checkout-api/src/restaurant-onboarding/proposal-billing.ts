import { randomUUID } from "node:crypto";
import {
  proposalCharge,
  type IndividualActor,
  type ProposalRecord,
  type ProposalSettings,
  type ProposalTerms
} from "@pizzaos/domain";
import type { PoolClient } from "pg";
import { proposalEdition } from "./agreements";
import { addMonths } from "./commercial";
import { registrationBy, type CommercialTerms } from "./repository";
import { changed } from "./proposal-input";
import { bankText, proposalMail } from "./proposal-mail";
import type { ProposalOptions } from "./proposal-options";

export function trialEnd(t: ProposalTerms, now: Date) {
  const start = t.start ? new Date(t.start + "T00:00:00Z") : now;
  return t.unit === "months" ? addMonths(start, t.free) : new Date(+start + t.free * 86400000);
}
export async function beginPrivateTrial(sql: PoolClient, storeId: string, now: Date) {
  const row = await registrationBy(sql, "store_id", storeId);
  const c = row?.commercial;
  if (!row || !c?.privateOffer) return;
  if (c.privateOffer.owner !== row.owner_id || c.privateOffer.registration !== row.id || Date.parse(c.startedAt) > +now)
    changed();
  if (!c.proposal?.pendingPublication) return;
  if (row.published_at || row.paid_initial || row.customer_id) changed();
  const end = trialEnd(c.privateOffer.terms, now);
  c.trialEndsAt = end.toISOString();
  c.startedAt = now.toISOString();
  c.proposal.pendingPublication = false;
  c.revision = randomUUID();
  await sql.query(
    `UPDATE pizzaos_restaurant_onboarding SET commercial=$2,period_ends_at=$3,
    billing_allowed_until=$3::timestamptz+interval '168 hours' WHERE id=$1`,
    [row.id, c, end]
  );
}
export async function verifyProposal(
  sql: PoolClient,
  p: ProposalRecord,
  storeId: string,
  actor: IndividualActor,
  now: Date,
  binding?: { registration: string; owner: string }
) {
  if (!p.proof || p.verified || !storeId || (p.storeId && p.storeId !== storeId)) changed();
  const r = await registrationBy(sql, "store_id", storeId);
  if (!binding) changed("Chiedi al destinatario di registrarsi dalla sua proposta prima di collegarla.");
  if (binding && (r?.id !== binding.registration || r.owner_id !== binding.owner))
    changed("La titolarità della sede è cambiata.");
  const a = p.profile;
  if (
    !r?.provisioned ||
    r.owner_email.toLowerCase() !== p.recipient.toLowerCase() ||
    r.details.restaurantName !== a.restaurantName ||
    r.details.firstName !== a.firstName ||
    r.details.lastName !== a.lastName ||
    r.details.address !== a.address
  )
    changed("Verifica titolare, email, nome e indirizzo della sede prima di collegarla.");
  const edition = await proposalEdition(sql);
  if (p.edition?.version !== edition.version) changed("È disponibile una nuova edizione. Prepara una nuova proposta.");
  const t = p.terms;
  if ((r.published_at || r.adopting_existing_store) && !t.start)
    changed("Per una sede già pubblicata occorre una decorrenza esplicita.");
  if (r.commercial?.proposal && !r.paid_initial)
    changed("La sede ha già una proposta verificata. Verifica le condizioni applicate.");
  if (
    !r.paid_initial &&
    !r.customer_id &&
    !r.subscription_id &&
    !r.checkout_id &&
    !r.adopting_existing_store &&
    !r.published_at &&
    r.commercial?.method === "trial" &&
    !r.commercial.proposal
  ) {
    const waiting = !t.start && t.free > 0;
    const end = waiting ? null : trialEnd(t, now);
    const c: CommercialTerms = {
      ...r.commercial,
      awaitingVerification: false,
      revision: randomUUID(),
      plan: t.plan,
      amountCents: t.monthly,
      names: { ...r.commercial.names, [t.plan]: p.planName },
      prices: { ...r.commercial.prices, [t.plan]: t.monthly },
      trialEndsAt: end?.toISOString() ?? "",
      startedAt: t.start ? new Date(t.start + "T00:00:00Z").toISOString() : now.toISOString(),
      privateOffer: { terms: t, paidMonths: 0, owner: r.owner_id, registration: r.id },
      proposal: { id: p.id, method: t.method, pendingPublication: waiting, dueCents: proposalCharge(t, 0) }
    };
    await sql.query(
      `UPDATE pizzaos_restaurant_onboarding SET commercial=$2,period_ends_at=$3,
      billing_allowed_until=$3::timestamptz+interval '168 hours' WHERE id=$1`,
      [r.id, c, end]
    );
  }
  await sql.query(
    `INSERT INTO pizzaos_agreement_receipts
    (id,registration_id,edition,actor_id,email,full_name,restaurant,capacity,conditions_accepted,processing_accepted,privacy_read,accepted_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,true,true,true,$9)
    ON CONFLICT(registration_id,edition,actor_id) DO NOTHING`,
    [
      p.id,
      r.id,
      Number(edition.version.split("-")[0]),
      r.owner_id,
      r.owner_email,
      (a.firstName + " " + a.lastName).trim(),
      a.restaurantName,
      p.proof.capacity,
      p.proof.acceptedAt
    ]
  );
  p.verified = { storeId, at: now.toISOString(), by: actor.id };
}
export async function paymentRequest(
  options: ProposalOptions,
  p: ProposalRecord & { reminder?: string },
  settings: ProposalSettings
) {
  const r = p.verified && (await registrationBy(options.pool, "store_id", p.verified.storeId));
  const c = r?.commercial;
  if (
    !r ||
    !c?.proposal ||
    c.privateOffer?.owner !== r.owner_id ||
    c.privateOffer.registration !== r.id ||
    c.proposal.id !== p.id ||
    r.renews === false ||
    !r.period_ends_at ||
    r.period_ends_at.toISOString() !== p.reminder ||
    r.period_ends_at > new Date() ||
    r.owner_email.toLowerCase() !== p.recipient.toLowerCase() ||
    r.subscription_id
  )
    changed("Nessuna rata da richiedere per questa proposta.");
  if (c.proposal.method === "wire" && (!settings.account || !settings.iban || r.customer_id))
    changed("Verifica le coordinate prima dell’invio.");
  const text =
    c.proposal.method === "stripe"
      ? "Completa il pagamento con Stripe\n" + (await options.checkout(r.owner_id, r.id, c.revision)).url
      : bankText(settings, p.id + "-" + (c.privateOffer?.paidMonths ?? 0), c.proposal.dueCents);
  return proposalMail(options.email, p.recipient, "Pagamento PizzaOS", text);
}
