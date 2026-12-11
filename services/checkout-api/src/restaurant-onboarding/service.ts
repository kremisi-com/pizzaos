import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type Stripe from "stripe";
import {
  isOrderingSubdomain, type IndividualActor, type IndividualStore, type RestaurantInvoice,
  type RestaurantRegistrationInput, type RestaurantRegistrationView, type RestaurantStoreOverview
} from "@pizzaos/domain";
import type { OrderingRepository, OrderingService } from "../ordering-contract";
import { OrderingError } from "../ordering-service";
import { readOrdering } from "../ordering-read";
import { readPlatformAiUsage } from "../ai-usage";
import { createRestaurantBilling, growPlan } from "./billing";
import { createRestaurantBillingProfile } from "./billing-profile";
import { billingStatus } from "./billing-state";
import { createRestaurantConnect } from "./connect";
import type { RestaurantStripeConfiguration } from "./configuration";
import type { RestaurantOnboardingPort } from "./http";
import { provisionRestaurant, restaurantPublication } from "./ordering";
import { billingState, inTransaction, listInvoices, registrationBy, type RegistrationRow } from "./repository";
import { createRestaurantSelfServicePayments } from "./self-service-payments";
import type { PlatformIntegrationService } from "../platform-integrations";

const romeDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" });
const iso = (value: Date | null | undefined) => value?.toISOString() ?? null;
const initialVisibility = { hidden: false, revision: "0" };

function registrationView(row?: RegistrationRow): RestaurantRegistrationView {
  return {
    plan: growPlan, registration: row ? {
      details: row.details, email: row.owner_email, storeId: row.provisioned ? row.store_id : null,
      stage: row.provisioned && row.paid_initial ? "preparation" : row.checkout_id || row.paid_initial ? "payment_pending" : "plan"
    } : null
  };
}

function rangeOf(range: { from?: string; to?: string }, now: Date) {
  const valid = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value;
  const today = romeDate.format(now);
  const from = range.from ?? `${today.slice(0, 7)}-01`;
  const to = range.to ?? today;
  if (!valid(from) || !valid(to) || from > to) throw new OrderingError("invalid_input", "Periodo non valido.");
  return { from, to };
}

function registrationDetails(input: RestaurantRegistrationInput): RestaurantRegistrationInput {
  const details = {
    firstName: input.firstName.trim(), lastName: input.lastName.trim(), phone: input.phone.trim(),
    restaurantName: input.restaurantName.trim(), address: input.address.trim()
  };
  if (Object.values(details).some(value => !value || [...value].some(character => character.charCodeAt(0) < 32))
    || !/^\+?[\d ().-]{6,32}$/.test(details.phone)
    || details.phone.replace(/\D/g, "").length < 6) throw new OrderingError("invalid_input", "Controlla i dati della pizzeria e il numero di telefono.");
  return details;
}

export function createRestaurantOnboarding(options: {
  pool: Pool; stripe: Stripe; configuration?: RestaurantStripeConfiguration;
  orderingDomain?: string; repository: OrderingRepository; ordering: OrderingService; superadminEmails: string[];
  integrations?: PlatformIntegrationService;
}) {
  const { pool, stripe, configuration, ordering, repository } = options;
  const billing = createRestaurantBilling(pool, stripe, configuration, options.integrations);
  const profile = createRestaurantBillingProfile(pool, stripe);
  const payments = createRestaurantSelfServicePayments(stripe, configuration?.environment === "production", options.integrations);
  const connect = createRestaurantConnect(pool, stripe, configuration, options.integrations);
  const isSuper = (actor: IndividualActor) => options.superadminEmails.includes(actor.email.toLowerCase());
  function superadmin(actor: IndividualActor) {
    if (!isSuper(actor)) throw new OrderingError("forbidden", "Funzione riservata al super admin.");
  }
  async function billingRegistration(connection: Pool | PoolClient, actor: IndividualActor, storeId: string, allowSuperadmin = false) {
    const row = await registrationBy(connection, "store_id", storeId);
    if (!row?.provisioned || (!(allowSuperadmin && isSuper(actor)) && row.owner_id !== actor.id)) {
      throw new OrderingError("forbidden", "Solo il titolare può gestire il canone.");
    }
    if (!row.customer_id || !row.subscription_id || !row.paid_initial) throw new OrderingError("not_found", "Abbonamento non trovato.");
    if (!configuration) throw new OrderingError("service_unavailable", "Gestione dell’abbonamento non disponibile.");
    return { ...row, customer_id: row.customer_id };
  }
  function overview(row: RegistrationRow | undefined, store: IndividualStore | undefined, canManage: boolean,
    invoices: RestaurantInvoice[], now: Date, superadminView: boolean): RestaurantStoreOverview {
    const status = row ? billingStatus(billingState(row), now) : null;
    const publication = restaurantPublication(row, store, options.orderingDomain, now);
    return {
      storeId: store?.id ?? null, registrationId: row?.id ?? null,
      name: store?.name ?? row?.details.restaurantName ?? "",
      email: canManage ? row?.owner_email ?? null : null, billingStatus: status, connectStatus: row?.connect_status ?? null,
      renews: canManage ? row?.renews ?? null : null, periodEndsAt: canManage ? iso(row?.period_ends_at) : null,
      graceEndsAt: canManage && row?.first_failure_at ? new Date(row.first_failure_at.getTime() + 7 * 86400000).toISOString() : null,
      publishedAt: iso(row?.published_at), subdomain: store?.orderingSubdomain ?? null, canManage,
      canPublish: publication.status === "ready",
      ...(superadminView ? { publication, canStartExistingGrowCheckout: Boolean(configuration
        && row?.adopting_existing_store && row.provisioned && !row.paid_initial) } : {}),
      invoices
    };
  }
  async function storeView(actor: IndividualActor, storeId: string): Promise<RestaurantStoreOverview> {
    const session = await ordering.session(actor);
    if (!session.superadmin && !session.storeIds.includes(storeId)) throw new OrderingError("forbidden", "Sede non assegnata.");
    const [row, store] = await Promise.all([registrationBy(pool, "store_id", storeId), ordering.catalog(storeId, actor)]);
    const canManage = Boolean(session.superadmin || row?.owner_id === actor.id);
    const invoices = row && canManage ? (await listInvoices(pool, row.id)).map(value => value.document) : [];
    return {
      ...overview(row, store, canManage, invoices, new Date(), session.superadmin),
      canManageBilling: Boolean(configuration && row?.provisioned && row.paid_initial
        && row.customer_id && row.subscription_id && row.owner_id === actor.id)
    };
  }
  const port: RestaurantOnboardingPort = {
    async registration(actor) {
      const row = await registrationBy(pool, "owner_id", actor.id);
      if (!configuration && !row) throw new OrderingError("service_unavailable", "Registrazione non disponibile.");
      return registrationView(row);
    },
    async saveRegistration(actor, input) {
      if (!configuration) throw new OrderingError("service_unavailable", "Registrazione non disponibile.");
      const details = registrationDetails(input);
      const inserted = await pool.query<RegistrationRow>(`INSERT INTO pizzaos_restaurant_onboarding(id,owner_id,owner_email,details,store_id)
        VALUES($1,$2,$3,$4,$5) ON CONFLICT(owner_id) DO NOTHING RETURNING *`,
        [randomUUID(), actor.id, actor.email.toLowerCase(), details, randomUUID()]);
      const row = inserted.rows[0] ?? await registrationBy(pool, "owner_id", actor.id);
      if (!row || (Object.keys(details) as (keyof RestaurantRegistrationInput)[]).some(key => row.details[key] !== details[key])) {
        throw new OrderingError("revision_conflict", "La registrazione è già stata inviata. Ricarica per riprenderla.");
      }
      return registrationView(row);
    },
    checkout: actor => billing.checkout(actor.id),
    async existingGrowCheckout(actor, storeId) {
      superadmin(actor);
      const row = await registrationBy(pool, "store_id", storeId);
      if (!row?.adopting_existing_store || !row.provisioned || row.paid_initial) {
        throw new OrderingError("revision_conflict", "Questa sede non richiede un nuovo pagamento.");
      }
      return billing.checkout(row.owner_id, row.id);
    },
    async platform(actor, range) {
      superadmin(actor);
      const now = new Date();
      const { from, to } = rangeOf(range, now);
      const [registrations, stores, documents, visibility] = await Promise.all([
        pool.query<RegistrationRow>("SELECT * FROM pizzaos_restaurant_onboarding ORDER BY created_at DESC"),
        ordering.stores(actor), listInvoices(pool),
        readOrdering(repository, state => new Map(Object.values(state.stores).map(store => [store.id, store.siteVisibility ?? initialVisibility])),
          { kind: "identity", operation: "session", actorId: actor.id, superadmin: true })
      ]);
      const invoices = new Map<string, RestaurantInvoice[]>();
      let collectedCents = 0;
      let outstandingCents = 0;
      for (const { registration_id: id, document } of documents) {
        const group = invoices.get(id) ?? [];
        group.push(document);
        invoices.set(id, group);
        const paid = document.paidAt ? romeDate.format(new Date(document.paidAt)) : null;
        if (paid && from <= paid && paid <= to) collectedCents += document.paidCents;
        if (document.status === "open" || document.status === "uncollectible") outstandingCents += document.dueCents;
      }
      const storeById = new Map(stores.map(store => [store.id, store]));
      const restaurants = registrations.rows.map(row => {
        const store = row.provisioned ? storeById.get(row.store_id) : undefined;
        storeById.delete(row.store_id);
        return overview(row, store, true, invoices.get(row.id) ?? [], now, true);
      });
      for (const store of storeById.values()) restaurants.push(overview(undefined, store, true, [], now, true));
      const renewThrough = new Date(now.getTime() + 30 * 86400000);
      for (const row of restaurants) if (row.storeId) row.siteVisibility = visibility.get(row.storeId) ?? initialVisibility;
      return { restaurants, collectedCents, outstandingCents,
        upcomingRenewals: registrations.rows.filter(row => row.renews && row.period_ends_at
          && row.period_ends_at > now && row.period_ends_at <= renewThrough && billingStatus(billingState(row), now) === "active").length };
    },
    async siteVisibility(actor, storeId, input) {
      superadmin(actor);
      return repository.transact(state => {
        const store = Object.hasOwn(state.stores, storeId) ? state.stores[storeId] : undefined;
        if (!store) throw new OrderingError("not_found", "Sede non trovata.");
        const current = store.siteVisibility ?? initialVisibility;
        if (input.expectedRevision !== current.revision) {
          throw new OrderingError("revision_conflict", "La visibilità del sito è cambiata. Verifica lo stato e riprova.");
        }
        if (input.hidden === current.hidden) return current;
        const next = { hidden: input.hidden, revision: randomUUID() };
        store.siteVisibility = next;
        return next;
      }, { kind: "store", operation: "site-visibility", storeId, actorId: actor.id });
    },
    aiUsage(actor) {
      superadmin(actor);
      return readPlatformAiUsage(pool, new Date());
    },
    store: storeView,
    connect: connect.connect,
    async billingProfile(actor, storeId) {
      const row = await billingRegistration(pool, actor, storeId);
      const [details, card] = await Promise.all([profile.read(row), payments.card(row)]);
      return { ...details, card };
    },
    saveBillingDetails: (actor, storeId, input) =>
      profile.saveDetails(connection => billingRegistration(connection, actor, storeId), input),
    saveBillingVat: (actor, storeId, input) =>
      profile.saveVat(connection => billingRegistration(connection, actor, storeId), input),
    startBillingCard: (actor, storeId, requestId) =>
      inTransaction(pool, async connection => payments.startCardSetup(await billingRegistration(connection, actor, storeId), requestId)),
    confirmBillingCard: (actor, storeId, input) =>
      inTransaction(pool, async connection => payments.confirmCard(await billingRegistration(connection, actor, storeId), input)),
    async invoicePdf(actor, storeId, invoiceId) {
      return payments.invoicePdf(await billingRegistration(pool, actor, storeId, true), invoiceId);
    },
    prepareInvoicePayment: (actor, storeId, invoiceId, input) =>
      inTransaction(pool, async connection =>
        payments.prepareInvoicePayment(connection, await billingRegistration(connection, actor, storeId), invoiceId, input)),
    reconcileInvoicePayment: (actor, storeId, invoiceId) =>
      inTransaction(pool, async connection =>
        payments.reconcileInvoicePayment(connection, await billingRegistration(connection, actor, storeId), invoiceId)),
    async renewal(actor, storeId, input) {
      await billing.renewal(storeId, input, isSuper(actor) ? undefined : actor.id);
      return storeView(actor, storeId);
    },
    async publish(actor, storeId, subdomain) {
      superadmin(actor);
      if (!options.orderingDomain || !isOrderingSubdomain(subdomain)) throw new OrderingError("invalid_input", "Sottodominio non valido o non disponibile.");
      try {
        await repository.transact(state => {
          const store = state.stores[storeId];
          if (!store) throw new OrderingError("not_found", "Sede non trovata.");
          if (store.orderingSubdomain === subdomain) return;
          if (store.orderingSubdomain) throw new OrderingError("revision_conflict", "La sede ha già un sottodominio.");
          store.orderingSubdomain = subdomain;
        }, { kind: "store", operation: "save", storeId, actorId: actor.id, actorEmail: actor.email, restaurantOnboarding: "publish" });
      } catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === "23505") {
          throw new OrderingError("revision_conflict", "Il sottodominio è già in uso.");
        }
        throw error;
      }
      return storeView(actor, storeId);
    }
  };
  return {
    port, callback: connect.callback, connectWebhook: connect.webhook,
    async billingWebhook(event: Stripe.Event) {
      const row = await billing.webhook(event);
      if (row) await provisionRestaurant(repository, { storeId: row.store_id, email: row.owner_email, name: row.details.restaurantName });
    }
  };
}
