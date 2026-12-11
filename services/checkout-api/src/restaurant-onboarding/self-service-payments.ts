import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import type Stripe from "stripe";
import type {
  RestaurantBillingCard, RestaurantCardSetup, RestaurantCardSetupConfirmation,
  RestaurantInvoicePayment, RestaurantInvoicePaymentChoice
} from "@pizzaos/domain";
import { OrderingError } from "../ordering-error";
import { persistSubscription } from "./billing";
import type { RegistrationRow } from "./repository";
import type { PlatformIntegrationService } from "../platform-integrations";

const cardSetupPurpose = "pizzaos-grow-renewal-card";
const pdfHosts = new Set(["invoice.stripe.com", "pay.stripe.com"]);
const cardConflict = () => new OrderingError("revision_conflict", "La carta di rinnovo è cambiata. Controlla la carta prima di riprovare.");
const invoiceMissing = () => new OrderingError("not_found", "Fattura non disponibile.");

function reference(value: string | { id: string } | null | undefined): string | null {
  return typeof value === "string" ? value : value?.id ?? null;
}

function cardRevision(id: string): string {
  return createHash("sha256").update(id).digest("base64url");
}

function cardSummary(method: Stripe.PaymentMethod | null): RestaurantBillingCard | null {
  if (!method?.card) return null;
  const { brand, last4, exp_month: expMonth, exp_year: expYear } = method.card;
  return { revision: cardRevision(method.id), brand, last4, expMonth, expYear };
}

function serviceUnavailable(message: string) {
  return new OrderingError("service_unavailable", message);
}

export function createRestaurantSelfServicePayments(stripe: Stripe, live = false, integrations?: PlatformIntegrationService) {
  async function subscriptionFor(row: RegistrationRow): Promise<Stripe.Subscription> {
    if (!row.subscription_id || !row.customer_id) throw new OrderingError("not_found", "Abbonamento non trovato.");
    const subscription = await stripe.subscriptions.retrieve(row.subscription_id);
    if (subscription.livemode !== live || subscription.id !== row.subscription_id || reference(subscription.customer) !== row.customer_id
      || subscription.metadata.pizzaosRegistration !== row.id) {
      throw new OrderingError("not_found", "Abbonamento non trovato.");
    }
    return subscription;
  }

  async function findCard(method: string | Stripe.PaymentMethod | null, customerId: string | null, allowUnattached = false) {
    if (!method) return null;
    const card = typeof method === "string" ? await stripe.paymentMethods.retrieve(method) : method;
    const owner = reference(card.customer);
    return card.type === "card" && card.card && card.livemode === live && (owner === customerId || (allowUnattached && !owner)) ? card : null;
  }

  async function renewalCard(row: RegistrationRow, subscription: Stripe.Subscription) {
    const customerId = row.customer_id;
    if (!customerId) return null;
    if (subscription.default_payment_method) return findCard(subscription.default_payment_method, customerId);
    if (subscription.default_source) return null;
    const customer = await stripe.customers.retrieve(customerId);
    if (customer.deleted || customer.livemode !== live || customer.id !== customerId) return null;
    return findCard(customer.invoice_settings.default_payment_method, customerId);
  }

  async function invoiceFor(row: RegistrationRow, invoiceId: string, withIntent: boolean): Promise<Stripe.Invoice> {
    if (!row.customer_id || !row.subscription_id || !/^in_[A-Za-z0-9_]+$/.test(invoiceId)) throw invoiceMissing();
    const invoice = await stripe.invoices.retrieve(invoiceId, withIntent ? { expand: ["payment_intent.payment_method"] } : {}).catch((error: unknown) => {
      if (typeof error === "object" && error && "statusCode" in error && error.statusCode === 404) throw invoiceMissing();
      throw error;
    });
    if (invoice.id !== invoiceId || invoice.livemode !== live || invoice.currency !== "eur"
      || reference(invoice.customer) !== row.customer_id || reference(invoice.subscription) !== row.subscription_id
      || invoice.subscription_details?.metadata?.pizzaosRegistration !== row.id) throw invoiceMissing();
    return invoice;
  }

  async function paymentIntentFor(row: RegistrationRow, invoice: Stripe.Invoice) {
    const ref = invoice.payment_intent;
    const intent = typeof ref === "string" ? await stripe.paymentIntents.retrieve(ref) : ref;
    if (!intent || intent.livemode !== live || reference(intent.invoice) !== invoice.id
      || reference(intent.customer) !== row.customer_id || intent.currency !== invoice.currency
      || !intent.payment_method_types.includes("card")) return null;
    return intent;
  }

  function paymentPending(intent: Stripe.PaymentIntent) {
    return intent.status === "processing" || intent.status === "succeeded" || intent.status === "requires_capture";
  }

  function canConfirm(intent: Stripe.PaymentIntent) {
    return intent.confirmation_method === "automatic"
      && (intent.status === "requires_payment_method" || intent.status === "requires_confirmation" || intent.status === "requires_action");
  }

  async function settledInvoice(connection: PoolClient, row: RegistrationRow, invoice: Stripe.Invoice): Promise<RestaurantInvoicePayment> {
    if (invoice.status !== "paid") return { status: "unavailable" };
    const subscription = await subscriptionFor(row);
    await persistSubscription(connection, row, subscription, invoice);
    return { status: "paid" };
  }

  return {
    async card(row: RegistrationRow): Promise<RestaurantBillingCard | null> {
      return cardSummary(await renewalCard(row, await subscriptionFor(row)));
    },

    async startCardSetup(row: RegistrationRow, requestId: string): Promise<RestaurantCardSetup> {
      await integrations?.admit("stripe", `grow-card:${row.id}:${requestId}`);
      const subscription = await subscriptionFor(row);
      if (subscription.status === "canceled") throw new OrderingError("revision_conflict", "L’abbonamento è terminato.");
      const card = cardSummary(await renewalCard(row, subscription));
      const setup = await stripe.setupIntents.create({
        customer: reference(subscription.customer) ?? undefined,
        usage: "off_session",
        payment_method_types: ["card"],
        metadata: { pizzaosRegistration: row.id, purpose: cardSetupPurpose, expectedCardRevision: card?.revision ?? "none" }
      }, { idempotencyKey: `pizzaos-grow-card-setup:${row.id}:${requestId}` });
      if (!setup.client_secret) throw serviceUnavailable("Verifica della carta non disponibile.");
      return { id: setup.id, clientSecret: setup.client_secret };
    },

    async confirmCard(row: RegistrationRow, input: RestaurantCardSetupConfirmation): Promise<RestaurantBillingCard> {
      const subscription = await subscriptionFor(row);
      const setup = await stripe.setupIntents.retrieve(input.setupId, { expand: ["payment_method"] });
      const metadata = setup.metadata;
      if (setup.id !== input.setupId || setup.livemode !== live || reference(setup.customer) !== row.customer_id || metadata?.pizzaosRegistration !== row.id
        || metadata.purpose !== cardSetupPurpose || setup.usage !== "off_session") {
        throw new OrderingError("not_found", "Verifica della carta non disponibile.");
      }
      if (setup.status !== "succeeded") throw new OrderingError("revision_conflict", "La verifica della carta non è stata completata.");
      const method = await findCard(setup.payment_method, row.customer_id);
      const next = cardSummary(method);
      if (!method || !next) throw new OrderingError("revision_conflict", "La carta verificata non è disponibile.");
      if (metadata.expectedCardRevision !== (input.expected ?? "none")) throw cardConflict();
      const current = cardSummary(await renewalCard(row, subscription));
      if (current?.revision === next.revision) return next;
      if ((current?.revision ?? null) !== input.expected) throw cardConflict();
      if (subscription.status === "canceled") throw new OrderingError("revision_conflict", "L’abbonamento è terminato.");
      try {
        const updated = await stripe.subscriptions.update(subscription.id, { default_payment_method: method.id }, {
          idempotencyKey: `pizzaos-grow-card-confirm:${row.id}:${setup.id}`
        });
        if (reference(updated.default_payment_method) === method.id) return next;
      } catch {
        // The provider may have applied the write even if the response was lost.
      }
      const observed = await subscriptionFor(row);
      if (reference(observed.default_payment_method) === method.id) return next;
      throw serviceUnavailable("Impossibile confermare il cambio della carta. Controlla la carta prima di riprovare.");
    },

    async invoicePdf(row: RegistrationRow, invoiceId: string): Promise<string> {
      const invoice = await invoiceFor(row, invoiceId, false);
      if (invoice.status === "draft" || !invoice.invoice_pdf) throw invoiceMissing();
      const link = URL.parse(invoice.invoice_pdf);
      if (!link || link.protocol !== "https:" || !pdfHosts.has(link.hostname) || link.port || link.username || link.password) {
        throw invoiceMissing();
      }
      return link.href;
    },

    async prepareInvoicePayment(connection: PoolClient, row: RegistrationRow, invoiceId: string,
      input: RestaurantInvoicePaymentChoice): Promise<RestaurantInvoicePayment> {
      const invoice = await invoiceFor(row, invoiceId, true);
      if (invoice.status !== "open") return settledInvoice(connection, row, invoice);
      if (invoice.amount_remaining <= 0) return { status: "processing" };
      if (invoice.amount_remaining !== input.expectedDueCents) {
        throw new OrderingError("revision_conflict", "L’importo della fattura è cambiato. Controlla il saldo prima di pagare.");
      }
      const intent = await paymentIntentFor(row, invoice);
      if (!intent) return { status: "unavailable" };
      if (paymentPending(intent)) return { status: "processing" };
      if (!canConfirm(intent) || !intent.client_secret || intent.amount !== invoice.amount_remaining) return { status: "unavailable" };
      const subscription = await subscriptionFor(row);
      const actionRequired = intent.status === "requires_action";
      const chosenCard = input.method === "saved" ? await renewalCard(row, subscription) : null;
      if (input.method === "saved" && (!chosenCard || cardRevision(chosenCard.id) !== input.expectedCardRevision)) throw cardConflict();
      const isAlternatePayment = !chosenCard || (actionRequired && reference(intent.payment_method) !== chosenCard.id);
      if (isAlternatePayment && subscription.status !== "canceled"
        && subscription.payment_settings?.save_default_payment_method === "on_subscription") {
        const updated = await stripe.subscriptions.update(subscription.id, { payment_settings: { save_default_payment_method: "off" } });
        if (updated.payment_settings?.save_default_payment_method === "on_subscription") {
          throw serviceUnavailable("Impossibile completare il pagamento dalla sezione Abbonamento.");
        }
      }
      if (actionRequired) {
        const method = await findCard(intent.payment_method, row.customer_id, true);
        const actionCard = method?.card ? { brand: method.card.brand, last4: method.card.last4 } : null;
        return { status: "ready", clientSecret: intent.client_secret, paymentMethodId: null, actionRequired, actionCard };
      }
      return { status: "ready", clientSecret: intent.client_secret, paymentMethodId: chosenCard?.id ?? null, actionRequired };
    },

    async reconcileInvoicePayment(connection: PoolClient, row: RegistrationRow, invoiceId: string): Promise<RestaurantInvoicePayment> {
      const invoice = await invoiceFor(row, invoiceId, true);
      if (invoice.status !== "open") return settledInvoice(connection, row, invoice);
      if (invoice.amount_remaining <= 0) return { status: "processing" };
      const intent = await paymentIntentFor(row, invoice);
      if (!intent) return { status: "unavailable" };
      if (paymentPending(intent)) return { status: "processing" };
      return { status: canConfirm(intent) ? "retry" : "unavailable" };
    }
  };
}
