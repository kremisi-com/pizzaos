import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type Stripe from "stripe";
import type { RestaurantInvoice, RestaurantPlan } from "@pizzaos/domain";
import { OrderingError } from "../ordering-service";
import { billingAllowedUntil } from "./billing-state";
import { invoiceIssuedAt } from "./invoice-issue-date";
import { activateExistingStore, billingState, inTransaction, registrationBy, type RegistrationRow } from "./repository";
import type { RestaurantStripeConfiguration } from "./configuration";
import type { PlatformIntegrationService } from "../platform-integrations";

export const growPlan: RestaurantPlan = { name: "Grow", amountCents: 9900, currency: "eur", interval: "month" };

function inlinePrice(terms: NonNullable<RegistrationRow["commercial"]>) {
  return Boolean(terms.proposal) || terms.plan !== "grow" || terms.amountCents !== growPlan.amountCents || terms.names.grow !== growPlan.name;
}

function reference(value: string | { id: string } | null): string | null {
  return typeof value === "string" ? value : value?.id ?? null;
}

function renewsAutomatically(subscription: Stripe.Subscription): boolean {
  return !(subscription.cancel_at_period_end || subscription.cancel_at);
}

function invoiceDto(invoice: Stripe.Invoice): RestaurantInvoice {
  return {
    id: invoice.id, number: invoice.number, status: invoice.status ?? "draft",
    totalCents: invoice.total, paidCents: invoice.amount_paid, dueCents: invoice.amount_remaining,
    createdAt: new Date(invoice.created * 1000).toISOString(),
    issuedAt: invoiceIssuedAt(invoice),
    paidAt: invoice.status_transitions.paid_at ? new Date(invoice.status_transitions.paid_at * 1000).toISOString() : null,
    url: invoice.hosted_invoice_url ?? null,
    hasPdf: Boolean(invoice.invoice_pdf)
  };
}

export async function persistSubscription(connection: PoolClient, row: RegistrationRow, subscription: Stripe.Subscription, invoice?: Stripe.Invoice, failureAt?: Date) {
  const paid = invoice?.status === "paid";
  const paidInitial = row.paid_initial || (paid && invoice?.billing_reason === "subscription_create");
  const latest = reference(subscription.latest_invoice);
  let firstFailureAt = row.first_failure_at;
  let delinquentInvoiceId = row.delinquent_invoice_id;
  if (invoice && paidInitial && paid && (invoice.id === delinquentInvoiceId || invoice.id === latest)) {
    firstFailureAt = null;
    delinquentInvoiceId = null;
  } else if (invoice && paidInitial && invoice.id === latest && invoice.status === "open" && failureAt) {
    // The failed renewal window is measured from the first failure, including when
    // Stripe retries or delivers an older failure event after a newer one.
    if (!firstFailureAt || failureAt < firstFailureAt) firstFailureAt = failureAt;
    delinquentInvoiceId = invoice.id;
  }
  const state = {
    ...billingState(row), paidInitial, subscriptionStatus: subscription.status,
    renews: renewsAutomatically(subscription),
    periodEndsAt: new Date(Math.min(subscription.current_period_end, subscription.cancel_at ?? Infinity) * 1000), firstFailureAt
  };
  const terms = row.commercial;
  if (terms && !paidInitial) {
    // Stripe can emit subscription.created before the first payment has settled.
    await connection.query("UPDATE pizzaos_restaurant_onboarding SET subscription_id=$2 WHERE id=$1", [row.id, subscription.id]);
    return false;
  }
  if (terms) {
    terms.method = "stripe";
    if (row.renews !== state.renews || row.first_failure_at?.getTime() !== firstFailureAt?.getTime()
      || row.period_ends_at?.getTime() !== state.periodEndsAt.getTime()) terms.revision = randomUUID();
    if (state.renews) delete terms.recoveryEndsAt;
    else terms.recoveryEndsAt = new Date(+state.periodEndsAt + 90 * 86400000).toISOString();
    await connection.query("UPDATE pizzaos_restaurant_onboarding SET commercial=$2 WHERE id=$1", [row.id, terms]);
  }
  const extended = row.first_failure_at && firstFailureAt && row.delinquent_invoice_id === delinquentInvoiceId
    && row.billing_allowed_until && +row.billing_allowed_until > +row.first_failure_at + 7 * 86400000
    ? row.billing_allowed_until : null;
  const deadline = billingAllowedUntil(state);
  await connection.query(`UPDATE pizzaos_restaurant_onboarding SET subscription_id=$2,subscription_status=$3,renews=$4,
    period_ends_at=$5,paid_initial=$6,first_failure_at=$7,delinquent_invoice_id=$8,billing_allowed_until=$9 WHERE id=$1`,
    [row.id, subscription.id, state.subscriptionStatus, state.renews, state.periodEndsAt, state.paidInitial,
      state.firstFailureAt, delinquentInvoiceId, extended && deadline && extended > deadline ? extended : deadline]);
  if (invoice) await connection.query(`INSERT INTO pizzaos_restaurant_invoices(id,registration_id,document) VALUES($1,$2,$3)
    ON CONFLICT(id) DO UPDATE SET document=EXCLUDED.document`, [invoice.id, row.id, invoiceDto(invoice)]);
  if (row.adopting_existing_store && !row.published_at && state.paidInitial && row.connect_ready) {
    await activateExistingStore(connection, row.id);
  }
  return state.paidInitial;
}

export function createRestaurantBilling(pool: Pool, stripe: Stripe, configuration: RestaurantStripeConfiguration | undefined, integrations?: PlatformIntegrationService) {
  function configured() {
    if (!configuration) throw new OrderingError("service_unavailable", "Registrazione e pagamento non disponibili.");
    return configuration;
  }

  return {
    async checkout(ownerId: string, registrationId?: string, revision?: string): Promise<{ url: string }> {
      const { priceId, adminOrigin } = configured();
      async function eligible(connection: PoolClient) {
        const row = registrationId ? await registrationBy(connection, "id", registrationId) : await registrationBy(connection, "owner_id", ownerId);
        if (!row || row.owner_id !== ownerId || (row.commercial?.privateOffer && (row.commercial.privateOffer.owner!==row.owner_id||row.commercial.privateOffer.registration!==row.id)) || row.commercial?.proposal?.method==="wire" || row.paid_initial || (revision && !row.commercial)
          || (row.commercial && (!revision || revision !== row.commercial.revision || !row.period_ends_at || row.period_ends_at > new Date()))) {
          throw new OrderingError("revision_conflict", "Questa registrazione non richiede un nuovo pagamento.");
        }
        return row;
      }
      const customerId = await inTransaction(pool, async connection => {
        const row = await eligible(connection);
        if (!row.commercial || !inlinePrice(row.commercial)) {
          const price = await stripe.prices.retrieve(priceId);
          if (!price.active || price.currency !== growPlan.currency || price.unit_amount !== growPlan.amountCents
            || price.type !== "recurring" || price.recurring?.interval !== growPlan.interval || price.recurring.interval_count !== 1
            || price.recurring.usage_type !== "licensed") {
            throw new OrderingError("service_unavailable", "Il prezzo del piano Grow non è configurato correttamente.");
          }
        }
        if (row.customer_id) return row.customer_id;
        await integrations?.admit("stripe", `grow-customer:${row.id}`);
        const customer = await stripe.customers.create({
          email: row.owner_email, name: row.details.restaurantName, metadata: { pizzaosRegistration: row.id }
        }, { idempotencyKey: `pizzaos-grow-customer:${row.id}` });
        await connection.query("UPDATE pizzaos_restaurant_onboarding SET customer_id=$2 WHERE id=$1", [row.id, customer.id]);
        return customer.id;
      });

      return inTransaction(pool, async connection => {
        const row = await eligible(connection);
        if (row.customer_id !== customerId) {
          throw new OrderingError("revision_conflict", "Questa registrazione non richiede un nuovo pagamento.");
        }
        const sessions = await stripe.checkout.sessions.list({ customer: customerId, limit: 1 });
        const previous = sessions.data[0];
        if (previous?.status === "open" && previous.url) {
          await connection.query("UPDATE pizzaos_restaurant_onboarding SET checkout_id=$2 WHERE id=$1", [row.id, previous.id]);
          return { url: previous.url };
        }
        if (previous?.status === "complete") {
          throw new OrderingError("revision_conflict", "Il pagamento è in verifica. Ricarica tra poco.");
        }
        const attempt = previous?.status === "expired" ? previous.id : "first";
        await integrations?.admit("stripe", `grow-checkout:${row.id}:${attempt}`);
        const returnPath = row.adopting_existing_store || row.commercial ? `/operazioni/abbonamento?sede=${encodeURIComponent(row.store_id)}` : "/registrazione";
        const offer=row.commercial?.privateOffer?.terms;
        const coupon=offer?.discountMonths ? await stripe.coupons.create({
          currency:"eur",amount_off:offer.monthly-offer.discounted,
          duration:"repeating",duration_in_months:offer.discountMonths,max_redemptions:1
        },{idempotencyKey:"proposal-discount:"+row.id+":"+attempt}):undefined;
        const session = await stripe.checkout.sessions.create({
          ...(coupon?{discounts:[{coupon:coupon.id}]}:{}),
          mode: "subscription", customer: customerId, line_items: [row.commercial && inlinePrice(row.commercial)
            ? { price_data: { currency: "eur", recurring: { interval: "month" },
              unit_amount: row.commercial.amountCents, product_data: { name: row.commercial.names[row.commercial.plan] ?? "Complete" } }, quantity: 1 }
            : { price: priceId, quantity: 1 },
            ...(offer?.activation?[{price_data:{currency:"eur",unit_amount:offer.activation,
              product_data:{name:"Attivazione PizzaOS"}},quantity:1}]:[])],
          payment_method_types: ["card"], billing_address_collection: "required",
          customer_update: { address: "auto", name: "auto" }, tax_id_collection: { enabled: true },
          subscription_data: { metadata: { pizzaosRegistration: row.id } },
          client_reference_id: row.id,
          success_url: `${adminOrigin}${returnPath}${row.adopting_existing_store || row.commercial ? "&" : "?"}pagamento=ritorno`,
          cancel_url: `${adminOrigin}${returnPath}`
        }, { idempotencyKey: `pizzaos-grow-checkout:${row.id}:${attempt}` });
        if (!session.url) throw new OrderingError("service_unavailable", "Stripe Checkout non disponibile.");
        await connection.query("UPDATE pizzaos_restaurant_onboarding SET checkout_id=$2 WHERE id=$1", [row.id, session.id]);
        return { url: session.url };
      });
    },
    async renewal(storeId: string, input: { expected: boolean; enabled: boolean; expectedPeriodEndsAt?: string }, ownerId?: string): Promise<void> {
      configured();
      const conflict = await inTransaction(pool, async connection => {
        const row = await registrationBy(connection, "store_id", storeId);
        if (ownerId && (!row?.provisioned || row.owner_id !== ownerId)) {
          throw new OrderingError("forbidden", "Solo il titolare può gestire il canone.");
        }
        if (!row?.subscription_id || !row.paid_initial) throw new OrderingError("not_found", "Abbonamento non trovato.");
        const subscription = await stripe.subscriptions.retrieve(row.subscription_id);
        if (reference(subscription.customer) !== row.customer_id || subscription.metadata.pizzaosRegistration !== row.id) {
          throw new OrderingError("not_found", "Abbonamento non trovato.");
        }
        const renews = renewsAutomatically(subscription);
        const endsAt = Math.min(subscription.current_period_end, subscription.cancel_at ?? Infinity) * 1000;
        if (subscription.status === "canceled" || endsAt <= Date.now() || renews !== input.expected
          || (input.expectedPeriodEndsAt && Date.parse(input.expectedPeriodEndsAt) !== endsAt)) {
          await persistSubscription(connection, row, subscription);
          return true;
        }
        if (input.enabled !== renews) {
          const change = input.enabled && subscription.cancel_at && !subscription.cancel_at_period_end
            ? { cancel_at: "" as const } : { cancel_at_period_end: !input.enabled };
          const updated = await stripe.subscriptions.update(subscription.id, change).catch(async failure => {
            const recovered = await stripe.subscriptions.retrieve(subscription.id).catch(() => { throw failure; });
            if (recovered.status === "canceled" || renewsAutomatically(recovered) !== input.enabled) throw failure;
            return recovered;
          });
          await persistSubscription(connection, row, updated);
        }
        return false;
      });
      if (conflict) throw new OrderingError("revision_conflict", "Il rinnovo è cambiato su Stripe. Ricarica e verifica lo stato.");
    },
    async webhook(event: Stripe.Event): Promise<RegistrationRow | undefined> {
      if (!configuration || event.account || !(
        event.type.startsWith("invoice.") || event.type.startsWith("customer.subscription.") || event.type === "checkout.session.completed"
      )) return;
      const object = event.data.object;
      let subscriptionId: string | null;
      let invoiceId: string | undefined;
      if (object.object === "subscription") {
        if (!object.metadata.pizzaosRegistration) return;
        subscriptionId = object.id;
      } else if (object.object === "invoice") {
        if (event.type === "invoice.deleted") return;
        // Retrieve through the SDK's API version rather than assuming the
        // event destination and Stripe client use the same schema.
        const invoice = await stripe.invoices.retrieve(object.id);
        if (!invoice.subscription_details?.metadata?.pizzaosRegistration) return;
        subscriptionId = reference(invoice.subscription);
        invoiceId = invoice.id;
      } else if (object.object === "checkout.session") subscriptionId = reference(object.subscription);
      else return;
      if (!subscriptionId) return;
      const observed = await stripe.subscriptions.retrieve(subscriptionId);
      const registrationId = observed.metadata.pizzaosRegistration;
      if (!registrationId) return;
      return inTransaction(pool, async connection => {
        const row = await registrationBy(connection, "id", registrationId);
        if (!row || row.customer_id !== reference(observed.customer) || (row.subscription_id && row.subscription_id !== observed.id)) return;
        // Fetch again after taking the lock to project the latest remote subscription
        // regardless of the ordering of incoming notifications.
        const subscription = await stripe.subscriptions.retrieve(observed.id);
        const price = subscription.items.data[0]?.price;
        const valid = row.commercial && inlinePrice(row.commercial)
          ? price?.unit_amount === row.commercial.amountCents && price.currency === "eur"
            && price.recurring?.interval === "month" && price.recurring.interval_count === 1
          : price?.id === configuration.priceId;
        if (subscription.items.data.length !== 1 || !valid
          || subscription.items.data[0].quantity !== 1) throw new OrderingError("invalid_input", "Piano Stripe della registrazione non valido.");
        const currentInvoiceId = invoiceId ?? reference(subscription.latest_invoice);
        const invoice = currentInvoiceId ? await stripe.invoices.retrieve(currentInvoiceId) : undefined;
        if (invoice && (invoice.currency !== "eur" || reference(invoice.subscription) !== subscription.id)) {
          throw new OrderingError("invalid_input", "Fattura Stripe della registrazione non valida.");
        }
        const confirmed = await persistSubscription(connection, row, subscription, invoice,
          event.type === "invoice.payment_failed" ? new Date(event.created * 1000) : undefined);
        return confirmed && !row.provisioned ? row : undefined;
      });
    }
  };
}
