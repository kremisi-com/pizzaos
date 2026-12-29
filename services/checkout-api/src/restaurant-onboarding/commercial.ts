import { proposalCharge } from "@pizzaos/domain";
import { randomUUID } from "node:crypto";
import type {
  RestaurantBillingStatus, RestaurantCommercialChange, RestaurantInvoice,
  RestaurantOffer, RestaurantRegistrationInput, RestaurantTrial, SiteSnapshot
} from "@pizzaos/domain";
import type { Pool, PoolClient } from "pg";
import { OrderingError } from "../ordering-error";
import { inTransaction, registrationBy, type CommercialTerms, type RegistrationRow } from "./repository";

const day = 86400000;
export function restaurantOffer(snapshot: SiteSnapshot): RestaurantOffer {
  return {
    revision: snapshot.revision,
    months: snapshot.content.trialMonths,
    plans: snapshot.content.plans.flatMap(plan => plan.id !== "complete" && plan.availability === "trial"
      ? [{ id: plan.id, name: plan.name, cents: plan.priceCents }] : [])
  };
}

export function registrationDetails(input: RestaurantRegistrationInput): RestaurantRegistrationInput {
  const details = {
    firstName: input.firstName.trim(), lastName: input.lastName.trim(), phone: input.phone.trim(),
    restaurantName: input.restaurantName.trim(), address: input.address.trim()
  };
  if (Object.values(details).some(value => !value || [...value].some(character => character.charCodeAt(0) < 32))
    || !/^\+?[\d ().-]{6,32}$/.test(details.phone)
    || details.phone.replace(/\D/g, "").length < 6) throw new OrderingError("invalid_input", "Controlla i dati della pizzeria e il numero di telefono.");
  return details;
}

export function trialLocation(address: string) {
  return address.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

export function addMonths(from: Date, count: number) {
  const end = new Date(from);
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + count + 1);
  end.setUTCDate(0);
  end.setUTCDate(Math.min(from.getUTCDate(), end.getUTCDate()));
  return end;
}

export function newTerms(offer: RestaurantOffer, input: RestaurantTrial, now: Date): CommercialTerms {
  const plan = offer.plans.find(item => item.id === input.plan);
  if (!plan || input.revision !== offer.revision) conflict();
  return {
    revision: randomUUID(), method: "trial", plan: plan.id, initialPlan: plan.id, amountCents: plan.cents,
    names: { essential: offer.plans.find(item => item.id === "essential")?.name ?? "",
      grow: offer.plans.find(item => item.id === "grow")?.name ?? "" },
    prices: { essential: offer.plans.find(item => item.id === "essential")?.cents ?? 0,
      grow: offer.plans.find(item => item.id === "grow")?.cents ?? 0 },
    startedAt: now.toISOString(), trialEndsAt: addMonths(now, offer.months).toISOString()
  };
}

export function commercialStatus(row: RegistrationRow, now: Date): RestaurantBillingStatus {
  if(row.commercial?.privateOffer&&Date.parse(row.commercial.startedAt)>+now)return "pending";
  if(row.commercial?.awaitingVerification||row.commercial?.proposal?.pendingPublication) return "pending";
  if (row.period_ends_at && row.period_ends_at > now) return row.renews === false ? "ending" : "active";
  if (row.renews === false) return "ended";
  return row.billing_allowed_until && row.billing_allowed_until > now ? "grace" : "suspended";
}

function conflict(): never {
  throw new OrderingError("revision_conflict", "Le condizioni della sede sono cambiate. Verifica e riprova.");
}

function receipt(cents: number, now: Date): RestaurantInvoice {
  const stamp = now.toISOString();
  return {
    id: "wire-" + randomUUID(), number: null, status: "paid", totalCents: cents, dueCents: 0, paidCents: cents,
    createdAt: stamp, paidAt: stamp, issuedAt: null, url: null
  };
}

export function commercialUpdate(row: RegistrationRow, change: RestaurantCommercialChange, now: Date) {
  if (!row.commercial || row.commercial.revision !== change.revision || !row.period_ends_at || (change.action !== "extend" && row.customer_id && row.commercial.method !== "stripe")) conflict();
  const terms = structuredClone(row.commercial);
  if(terms.privateOffer&&(terms.privateOffer.owner!==row.owner_id||terms.privateOffer.registration!==row.id))conflict();
  const old = terms.plan;
  if (terms.proposal && (change.action==="price" || change.action==="plan" ||
    (change.action==="wire" && (terms.proposal.method!=="wire" || terms.proposal.pendingPublication)))) conflict();
  let end = row.period_ends_at;
  let renews = row.renews;
  let allowed = row.billing_allowed_until;
  let invoice: RestaurantInvoice | undefined;
  if (change.action === "extend") {
    const extension = new Date(change.until);
    if (!Number.isFinite(+extension) || extension <= now || (allowed && extension <= allowed) || renews === false
      || (end > now && !row.first_failure_at)) conflict();
    allowed = extension;
  } else if (terms.method === "stripe") {
    conflict();
  } else if (change.action === "price") {
    if (terms.adjustmentCents || terms.nextPlan) conflict();
    terms.prices[old] = terms.amountCents = change.cents;
  } else if (change.action === "cancel" || change.action === "resume") {
    if (terms.method !== "wire" || end <= now || renews === (change.action === "resume")) conflict();
    renews = change.action === "resume";
    allowed = new Date(+end + (renews ? 7 * day : 0));
    if (renews) delete terms.recoveryEndsAt;
    else terms.recoveryEndsAt = new Date(+end + 90 * day).toISOString();
    delete terms.nextPlan;
    delete terms.adjustmentCents;
  } else if (change.action === "plan") {
    if (renews === false || end <= now || !terms.prices[change.plan]) conflict();
    delete terms.nextPlan;
    delete terms.adjustmentCents;
    if (terms.method === "trial") {
      terms.plan = change.plan;
      terms.amountCents = terms.prices[change.plan];
    } else if (old !== change.plan) {
      terms.nextPlan = change.plan;
      if (change.plan === "grow") {
        const difference = terms.prices.grow - terms.amountCents;
        if (difference <= 0) conflict();
        terms.adjustmentCents = Math.max(1, Math.round(difference * (+end - +now) / (+end - Date.parse(terms.startedAt))));
      }
    }
  } else if (change.action === "wire") {
    if (renews === false || row.customer_id || row.subscription_id) conflict();
    if (terms.adjustmentCents && end > now) {
      if (change.cents !== terms.adjustmentCents) conflict();
    } else {
      if (end > now || change.cents !== (terms.proposal?.dueCents ?? terms.prices[terms.nextPlan ?? old])) conflict();
      const start = allowed && allowed > now && addMonths(end, 1) > now ? end : now;
      terms.startedAt = start.toISOString();
      end = addMonths(start, 1);
      allowed = new Date(+end + 7 * day);
    }
    terms.method = "wire";
    terms.plan = terms.nextPlan ?? old;
    terms.amountCents = terms.prices[terms.plan] ?? terms.amountCents;
    if(terms.privateOffer&&terms.proposal){
      terms.proposal.dueCents=proposalCharge(terms.privateOffer.terms,++terms.privateOffer.paidMonths);
    }
    delete terms.nextPlan;
    delete terms.adjustmentCents;
    renews = true;
    invoice = receipt(change.cents, now);
  }
  terms.revision = randomUUID();
  return { terms, end, allowed, renews, invoice };
}

export async function changeCommercial(pool: Pool, owner: string, superadmin: boolean, storeId: string, change: RestaurantCommercialChange) {
  return inTransaction(pool, async (connection: PoolClient) => {
    const row = await registrationBy(connection, "store_id", storeId);
    if (!row?.provisioned || (["price", "wire", "extend"].includes(change.action) ? !superadmin : owner !== row.owner_id)) {
      throw new OrderingError("forbidden", "Operazione non autorizzata.");
    }
    const result = commercialUpdate(row, change, new Date());
    const { terms, end, allowed, renews, invoice } = result;
    await connection.query(`UPDATE pizzaos_restaurant_onboarding SET commercial=$2,period_ends_at=$3,
      billing_allowed_until=$4,renews=$5,paid_initial=(paid_initial OR $6) WHERE id=$1`,
    [row.id, terms, end, allowed, renews, Boolean(invoice)]);
    if (invoice) await connection.query("INSERT INTO pizzaos_restaurant_invoices(id,registration_id,document) VALUES($1,$2,$3)",
      [invoice.id, row.id, invoice]);
    return terms.revision;
  });
}
