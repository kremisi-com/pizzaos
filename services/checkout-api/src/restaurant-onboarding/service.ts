import { paymentsUnavailable } from "../payments-disabled";
import { availableProposals, reserveProposal } from "./proposal-registration";
import { createProposals } from "./proposals";
import { agreementSummaries, restaurantAgreements } from "./agreements";
import { transferDemo, type TransferAdapter } from "./demo-transfer";
import { simulateCards } from "../restaurant-order-access";
import { inviteToConnect, invitationView } from "./connect-invitation";
import type { OperationalEmailOptions } from "../operational-emails";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type Stripe from "stripe";
import {
  isOrderingSubdomain, type IndividualActor, type IndividualStore, type RestaurantInvoice, type ReleaseTarget,
  type RestaurantRegistrationInput, type RestaurantRegistrationView, type RestaurantStoreOverview
} from "@pizzaos/domain";
import type { OrderingRepository, OrderingService } from "../ordering-contract";
import { OrderingError } from "../ordering-error";
import { readOrdering } from "../ordering-read";
import { execution } from "./execution";
import { pcPower } from "./pc-power";
import { sentryState } from "./sentry";
import { agentRun } from "./agent-runs";
import { canReadAgents, readAgentReports } from "./agent-reports";
import { readPlatformAiUsage } from "../ai-usage";
import { lockedPublishedSite, readPublishedSite, recordSiteRegistration } from "../site-cms";
import { changeCommercial, commercialStatus, newTerms, registrationDetails, restaurantOffer, trialLocation } from "./commercial";
import { createRestaurantBilling, growPlan } from "./billing";
import { createRestaurantBillingProfile } from "./billing-profile";
import { billingStatus } from "./billing-state";
import { createRestaurantConnect } from "./connect";
import type { RestaurantStripeConfiguration } from "./configuration";
import type { RestaurantOnboardingPort } from "./http";
import { missingStoreRequirements } from "../store-publication-requirements";
import { provisionRestaurant, restaurantPublication } from "./ordering";
import { billingState, inTransaction, listInvoices, registrationBy, type RegistrationRow } from "./repository";
import { createRestaurantSelfServicePayments } from "./self-service-payments";
import type { PlatformIntegrationService } from "../platform-integrations";

const romeDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" });
const iso = (value: Date | null | undefined) => value?.toISOString() ?? null;
const initialVisibility = { hidden: false, revision: "0" };

function registrationView(row?: RegistrationRow): RestaurantRegistrationView {
  return {
    plan: row?.commercial ? { ...growPlan, name: row.commercial.names[row.commercial.plan] ?? "Complete",
      amountCents: row.commercial.amountCents } : growPlan,
    ...(row?.commercial ? { trialEndsAt: row.commercial.trialEndsAt, trialRequestId: row.id, initialPlan: row.commercial.initialPlan } : {}),
    registration: row ? {
      details: row.details, email: row.owner_email, storeId: row.provisioned ? row.store_id : null,
      stage: row.provisioned && (row.paid_initial || row.commercial) ? "preparation" : row.checkout_id || row.paid_initial ? "payment_pending" : "plan"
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

export function createRestaurantOnboarding(options: {
  adminOrigin?: string;
  proposalSecret?: string;
  releaseTarget?: ReleaseTarget;
  copyDestinations?: ("sandbox" | "production")[];
  transfers?: TransferAdapter;
  demoStores?: ReadonlySet<string>;
  pool: Pool; stripe: Stripe | undefined; configuration?: RestaurantStripeConfiguration;
  orderingDomain?: string; repository: OrderingRepository; ordering: OrderingService; superadminEmails: string[];
  integrations?: PlatformIntegrationService;
  email?: OperationalEmailOptions;
}) {
  const { pool, stripe, ordering, repository } = options;
  const configuration = stripe && options.configuration;
  const environment = options.releaseTarget === "production" || options.releaseTarget === "sandbox"
    ? options.releaseTarget : undefined;
  const transfers = environment === "production" ? options.transfers : undefined;
  const cashControls = environment === "production";
  const needsCashControl = (row?: RegistrationRow) => cashControls && !(stripe && row?.connect_ready && row.connect_account_id);
  function cashStatus(store: import("../ordering-contract").OrderingState["stores"][string]) {
    const grant = store.cashAuthorization;
    return grant?.storeId === store.id ? { enabled: grant.enabled, revision: grant.revision } : { enabled: false, revision: "0" };
  }
  function requireRegistration() {
    if (environment === "sandbox") throw new OrderingError("forbidden", "Registrazione non disponibile.");
  }
  const billing = stripe ? createRestaurantBilling(pool, stripe, configuration, options.integrations)
    : { checkout: paymentsUnavailable, renewal: paymentsUnavailable, webhook: paymentsUnavailable };
  const profile = stripe ? createRestaurantBillingProfile(pool, stripe)
    : { read: paymentsUnavailable, saveDetails: paymentsUnavailable, saveVat: paymentsUnavailable };
  const payments = stripe ? createRestaurantSelfServicePayments(stripe, configuration?.environment === "production", options.integrations)
    : { card: paymentsUnavailable, startCardSetup: paymentsUnavailable, confirmCard: paymentsUnavailable,
      invoicePdf: paymentsUnavailable, prepareInvoicePayment: paymentsUnavailable, reconcileInvoicePayment: paymentsUnavailable };
  const connect = stripe ? createRestaurantConnect(pool, stripe, configuration, options.integrations)
    : { connect: paymentsUnavailable, callback: paymentsUnavailable, webhook: paymentsUnavailable };
  const isSuper = (actor: IndividualActor) => options.superadminEmails.includes(actor.email.toLowerCase());
  function superadmin(actor: IndividualActor) {
    if (!isSuper(actor)) throw new OrderingError("forbidden", "Funzione riservata al super admin.");
  }
  async function billingRegistration(connection: Pool | PoolClient, actor: IndividualActor, storeId: string, allowSuperadmin = false) {
    if (!stripe) paymentsUnavailable();
    const row = await registrationBy(connection, "store_id", storeId);
    if (!row?.provisioned || (!(allowSuperadmin && isSuper(actor)) && row.owner_id !== actor.id)) {
      throw new OrderingError("forbidden", "Solo il titolare può gestire il canone.");
    }
    if (!row.customer_id || !row.subscription_id || !row.paid_initial) throw new OrderingError("not_found", "Abbonamento non trovato.");
    if (!configuration) throw new OrderingError("service_unavailable", "Gestione dell’abbonamento non disponibile.");
    return { ...row, customer_id: row.customer_id };
  }
  function overview(row: RegistrationRow | undefined, store: IndividualStore | undefined, canManage: boolean,
    invoices: RestaurantInvoice[], now: Date, superadminView: boolean, agreements?: RestaurantStoreOverview["agreements"]): RestaurantStoreOverview {
    const terms = row?.commercial;
    const manual = row && terms && terms.method !== "stripe";
    const status = manual ? commercialStatus(row, now)
      : row?.first_failure_at && row.billing_allowed_until && row.paid_initial ? row.billing_allowed_until > now ? "grace" : "suspended"
      : row ? billingStatus(billingState(row), now) : null;
    const publication = restaurantPublication(row, store, options.orderingDomain, now, agreements);
    return {
      ...(store && simulateCards(options.demoStores, store.id, row) ? { simulatedCard: true } : {}),
      storeId: store?.id ?? null, registrationId: row?.id ?? null,
      name: store?.name ?? row?.details.restaurantName ?? "",
      email: canManage ? row?.owner_email ?? null : null, billingStatus: status, connectStatus: row?.connect_status ?? null,
      renews: canManage ? row?.renews ?? null : null, periodEndsAt: canManage ? iso(row?.period_ends_at) : null,
      ...(canManage && terms ? { commercial: {
        revision: terms.revision, awaitingVerification:terms.awaitingVerification, proposal:terms.proposal, names: terms.names, plan: terms.plan, amountCents: terms.amountCents,
        alternativeCents: terms.prices[terms.plan === "grow" ? "essential" : "grow"], method: terms.method, trialEndsAt: terms.trialEndsAt,
        nextPlan: terms.nextPlan, nextCents: terms.nextPlan && terms.prices[terms.nextPlan],
        adjustmentCents: terms.adjustmentCents, checkoutPending: Boolean(row?.customer_id && terms.method !== "stripe"),
        recoveryEndsAt: terms.recoveryEndsAt
      } } : {}),
      graceEndsAt: canManage && (row?.first_failure_at || status === "grace" || status === "suspended") ? iso(row?.billing_allowed_until) : null,
      publishedAt: iso(row?.published_at), subdomain: store?.orderingSubdomain ?? null, canManage,
      canPublish: publication.status === "ready",
      ...(canManage && agreements ? { agreements } : {}),
      ...(superadminView && row && store && configuration ? { connectInvitation: invitationView(row) } : {}),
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
      ...(session.superadmin && needsCashControl(row) && { cashOrders: await readOrdering(repository, state => cashStatus(state.stores[storeId]),
        { kind: "store", operation: "catalog", storeId, actorId: actor.id, actorEmail: actor.email }) }),
      ...overview(row, store, canManage, invoices, new Date(), session.superadmin,
        row && (await agreementSummaries(pool, actor, storeId)).get(storeId)),
      canManageBilling: Boolean(configuration && row?.provisioned && row.paid_initial
        && row.customer_id && row.subscription_id && row.owner_id === actor.id)
    };
  }
  const port: RestaurantOnboardingPort = {
    proposals: createProposals({ ...options, superadmin, paymentsDisabled: !stripe, checkout: billing.checkout }),
    ...restaurantAgreements(pool, options.adminOrigin ?? configuration?.adminOrigin, superadmin, isSuper,
      async (actor, storeId) => (await ordering.session(actor)).storeIds.includes(storeId)),
    async transfer(actor, demoId, input) {
      superadmin(actor);
      return transferDemo(transfers, actor.id, demoId, input);
    },
    async claimProposal(actor,id){
      requireRegistration();
      const r=await reserveProposal(pool,actor,id);
      if(!r.provisioned) await provisionRestaurant(repository,{storeId:r.store_id,email:r.owner_email,name:r.details.restaurantName});
      return registrationView(await registrationBy(pool,"id",id));
    },
    async registration(actor, trialId) {
      const row = trialId ? await inTransaction(pool, async connection => {
        await connection.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["trial-request:" + trialId]);
        const found = await registrationBy(connection, "id", trialId);
        return found?.owner_id === actor.id && found.commercial ? found : undefined;
      }) : (await pool.query<RegistrationRow>(`SELECT * FROM pizzaos_restaurant_onboarding
        WHERE owner_id=$1 AND NOT transferred ORDER BY created_at DESC,id LIMIT 1`, [actor.id])).rows[0];
      const proposals=options.proposalSecret&&environment!=="sandbox"?await availableProposals(pool,actor):[];
      return { ...registrationView(row), offer: restaurantOffer(await readPublishedSite(pool)),...(proposals.length?{privateProposals:proposals}:{}) };
    },
    async trial(actor, input) {
      requireRegistration();
      const details = registrationDetails(input.details);
      const location = trialLocation(details.address);
      if (!location) throw new OrderingError("invalid_input", "Indirizzo della sede non valido.");
      const id = await inTransaction(pool, async connection => {
        await connection.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["trial:" + location]);
        await connection.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["trial-request:" + input.requestId]);
        const existing = await registrationBy(connection, "id", input.requestId);
        if (existing) {
          if (existing.commercial?.awaitingVerification || existing.commercial?.proposal || existing.owner_id !== actor.id || existing.commercial?.initialPlan !== input.plan
            || Object.entries(details).some(([key, value]) => existing.details[key as keyof RestaurantRegistrationInput] !== value)) {
            throw new OrderingError("revision_conflict", "La richiesta di registrazione è cambiata.");
          }
          return existing.id;
        }
        const previous = await connection.query<{ address: string }>("SELECT details->>'address' AS address FROM pizzaos_restaurant_onboarding WHERE commercial IS NULL");
        if (previous.rows.some(item => item.address && trialLocation(item.address) === location)) {
          throw new OrderingError("revision_conflict", "Sede già registrata. Contatta l’assistenza.");
        }
        const offer = restaurantOffer(await lockedPublishedSite(connection));
        const terms = newTerms(offer, input, new Date());
        const inserted = await connection.query(`INSERT INTO pizzaos_restaurant_onboarding
          (id,owner_id,owner_email,details,store_id,trial_location,commercial,subscription_status,period_ends_at,billing_allowed_until)
          VALUES($1,$2,$3,$4,$5,$6,$7,'active',$8,$8::timestamptz+interval '168 hours')
          ON CONFLICT DO NOTHING`, [input.requestId, actor.id, actor.email.toLowerCase(), details, randomUUID(), location, terms, terms.trialEndsAt]);
        if (!inserted.rowCount) throw new OrderingError("revision_conflict", "Sede già registrata. Contatta l’assistenza.");
        await recordSiteRegistration(connection, input.requestId, input.attribution);
        return input.requestId;
      });
      const row = await registrationBy(pool, "id", id);
      if (!row) throw new OrderingError("revision_conflict", "Registrazione non trovata.");
      if (!row.provisioned) {
        try {
          await provisionRestaurant(repository, { storeId: row.store_id, email: row.owner_email, name: details.restaurantName });
        } catch (error) {
          if (!(await registrationBy(pool, "id", id))?.provisioned) throw error;
        }
      }
      return { ...registrationView(await registrationBy(pool, "id", id)), offer: restaurantOffer(await readPublishedSite(pool)) };
    },
    async commercial(actor, storeId, change) {
      if (!stripe && change.action === "wire") paymentsUnavailable();
      return changeCommercial(pool, actor.id, isSuper(actor), storeId, change);
    },
    async trialCheckout(actor, storeId, revision) {
      if (!stripe) paymentsUnavailable();
      requireRegistration();
      const row = await registrationBy(pool, "store_id", storeId);
      if (!row?.provisioned || row.owner_id !== actor.id) throw new OrderingError("forbidden", "Operazione non autorizzata.");
      return billing.checkout(actor.id, row.id, revision);
    },
    async saveRegistration(actor, input) {
      requireRegistration();
      if (!configuration) throw new OrderingError("service_unavailable", "Registrazione non disponibile.");
      const details = registrationDetails(input);
      const location = trialLocation(details.address);
      if (!location) throw new OrderingError("invalid_input", "Indirizzo della sede non valido.");
      const row = await inTransaction(pool, async connection => {
        await connection.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["trial:" + location]);
        if (environment === "production") {
          const existing = await registrationBy(connection, "owner_id", actor.id);
          if (existing) return existing;
          const legacy = await connection.query<{ address: string }>(
            "SELECT details->>'address' AS address FROM pizzaos_restaurant_onboarding WHERE trial_location IS NULL");
          if (legacy.rows.some(row => row.address && trialLocation(row.address) === location)) {
            throw new OrderingError("revision_conflict", "Sede già registrata. Contatta l’assistenza.");
          }
        } else {
          const duplicate = await connection.query("SELECT 1 FROM pizzaos_restaurant_onboarding WHERE trial_location=$1", [location]);
          if (duplicate.rowCount) throw new OrderingError("revision_conflict", "Sede già registrata. Contatta l’assistenza.");
        }
        const inserted = await connection.query<RegistrationRow>(`INSERT INTO pizzaos_restaurant_onboarding(id,owner_id,owner_email,details,store_id,trial_location)
          VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING *`,
          [randomUUID(), actor.id, actor.email.toLowerCase(), details, randomUUID(), environment === "production" ? location : null]);
        return inserted.rows[0] ?? await registrationBy(connection, "owner_id", actor.id);
      });
      if (!row || (Object.keys(details) as (keyof RestaurantRegistrationInput)[]).some(key => row.details[key] !== details[key])) {
        throw new OrderingError("revision_conflict", "La registrazione è già stata inviata. Ricarica per riprenderla.");
      }
      return registrationView(row);
    },
    async checkout(actor) {
      requireRegistration();
      return billing.checkout(actor.id);
    },
    async existingGrowCheckout(actor, storeId) {
      superadmin(actor);
      if (!stripe) paymentsUnavailable();
      requireRegistration();
      const row = await registrationBy(pool, "store_id", storeId);
      if (!row?.adopting_existing_store || !row.provisioned || row.paid_initial) {
        throw new OrderingError("revision_conflict", "Questa sede non richiede un nuovo pagamento.");
      }
      return billing.checkout(row.owner_id, row.id);
    },
    async inviteStripe(actor, storeId, expectedRevision) {
      superadmin(actor);
      if (!stripe) paymentsUnavailable();
      return inviteToConnect(pool, storeId, expectedRevision, configuration?.adminOrigin, options.email);
    },
    async platform(actor, range) {
      superadmin(actor);
      const now = new Date();
      const { from, to } = rangeOf(range, now);
      const [registrations, stores, documents, visibility, agreements] = await Promise.all([
        pool.query<RegistrationRow>("SELECT * FROM pizzaos_restaurant_onboarding ORDER BY created_at DESC"),
        ordering.stores(actor), listInvoices(pool),
        readOrdering(repository, state => new Map(Object.values(state.stores).map(store => [store.id, { siteVisibility: store.siteVisibility ?? initialVisibility, ...(cashControls && { cashOrders: cashStatus(store) }) }])),
          { kind: "identity", operation: "session", actorId: actor.id, superadmin: true }), agreementSummaries(pool, actor)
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
        return overview(row, store, true, invoices.get(row.id) ?? [], now, true, agreements.get(row.store_id));
      });
      for (const store of storeById.values()) restaurants.push(overview(undefined, store, true, [], now, true));
      const renewThrough = new Date(now.getTime() + 30 * 86400000);
      const byStore = new Map(registrations.rows.map(row => [row.store_id, row]));
      for (const row of restaurants) if (row.storeId) {
        const flags = visibility.get(row.storeId);
        row.siteVisibility = flags?.siteVisibility ?? initialVisibility;
        if (flags?.cashOrders && needsCashControl(byStore.get(row.storeId))) row.cashOrders = flags.cashOrders;
      }
      return { restaurants, collectedCents, outstandingCents,
        releaseTarget: options.releaseTarget,
        copyDestinations: options.copyDestinations ?? [],
        sentryPilot: options.releaseTarget === "pilot",
        canReadAgents: await canReadAgents(pool, actor),
        environment,
        commercialStores: await transfers?.directory(actor.id),
        upcomingRenewals: registrations.rows.filter(row => row.renews && row.period_ends_at
          && row.period_ends_at > now && row.period_ends_at <= renewThrough && billingStatus(billingState(row), now) === "active").length };
    },
    ...(cashControls && { cashOrders: async (actor: IndividualActor, storeId: string, input: { enabled: boolean; expectedRevision: string }) => {
      superadmin(actor);
      return repository.transact(state => {
        const store = Object.hasOwn(state.stores, storeId) ? state.stores[storeId] : undefined;
        if (!store) throw new OrderingError("not_found", "Sede non trovata.");
        const current = cashStatus(store);
        if (stripe && state.__context?.restaurantAccess?.[storeId]?.card || input.expectedRevision !== current.revision) {
          throw new OrderingError("revision_conflict", "La configurazione è cambiata. Ricarica la sede e ripeti la modifica.");
        }
        if (current.enabled === input.enabled) return current;
        if (input.enabled && (!state.__context?.cashActivationAllowed || !store.orderingSubdomain || store.siteVisibility?.hidden
          || store.pendingCopySetup || store.cashAllowed === false || missingStoreRequirements(store).length)) {
          throw new OrderingError("ordering_suspended", "La sede non accetta nuovi ordini in questo momento.");
        }
        const next = { enabled: input.enabled, revision: randomUUID() };
        store.cashAuthorization = { ...next, storeId };
        store.acceptingOrders = input.enabled;
        return next;
      }, { kind: "store", operation: "cash-orders", storeId, actorId: actor.id });
    } }),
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
    async execution(actor, change) {
      superadmin(actor);
      if (options.releaseTarget !== "pilot") throw new OrderingError("forbidden", "Accesso riservato.");
      return execution(pool, actor, change);
    },
    async power(actor, change) {
      superadmin(actor);
      if (options.releaseTarget !== "pilot") throw new OrderingError("forbidden", "Accesso riservato.");
      return pcPower(pool, actor, change);
    },
    async sentry(actor, change) {
      superadmin(actor);
      if (options.releaseTarget !== "pilot") throw new OrderingError("forbidden", "Accesso riservato.");
      return sentryState(pool, actor, change);
    },
    async agentRun(actor, expectedId) {
      superadmin(actor);
      return agentRun(pool, actor, expectedId);
    },
    async agentReports(actor) {
      superadmin(actor);
      return readAgentReports(pool, actor);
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
      !stripe ? paymentsUnavailable() : inTransaction(pool, async connection => payments.startCardSetup(await billingRegistration(connection, actor, storeId), requestId)),
    confirmBillingCard: (actor, storeId, input) =>
      !stripe ? paymentsUnavailable() : inTransaction(pool, async connection => payments.confirmCard(await billingRegistration(connection, actor, storeId), input)),
    async invoicePdf(actor, storeId, invoiceId) {
      return payments.invoicePdf(await billingRegistration(pool, actor, storeId, true), invoiceId);
    },
    prepareInvoicePayment: (actor, storeId, invoiceId, input) =>
      !stripe ? paymentsUnavailable() : inTransaction(pool, async connection =>
        payments.prepareInvoicePayment(connection, await billingRegistration(connection, actor, storeId), invoiceId, input)),
    reconcileInvoicePayment: (actor, storeId, invoiceId) =>
      !stripe ? paymentsUnavailable() : inTransaction(pool, async connection =>
        payments.reconcileInvoicePayment(connection, await billingRegistration(connection, actor, storeId), invoiceId)),
    async renewal(actor, storeId, input) {
      await billing.renewal(storeId, input, isSuper(actor) ? undefined : actor.id);
      return storeView(actor, storeId);
    },
    async publish(actor, storeId, subdomain, agreementApproval) {
      superadmin(actor);
      if (!options.orderingDomain || !isOrderingSubdomain(subdomain)) throw new OrderingError("invalid_input", "Sottodominio non valido o non disponibile.");
      try {
        await repository.transact(state => {
          const store = state.stores[storeId];
          if (!store) throw new OrderingError("not_found", "Sede non trovata.");
          if (store.orderingSubdomain === subdomain) return;
          if (store.orderingSubdomain) throw new OrderingError("revision_conflict", "La sede ha già un sottodominio.");
          store.orderingSubdomain = subdomain;
          store.acceptingOrders = false;
        }, { kind: "store", operation: "save", storeId, actorId: actor.id, actorEmail: actor.email, restaurantOnboarding: "publish", agreementApproval });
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
