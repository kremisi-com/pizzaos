import { fulfillmentWindow, storePrivacyPath, type IndividualActor, type IndividualOrder, type IndividualQuote, type PromotionSelection } from "@pizzaos/domain";
import type { CustomerContactRepository } from "../../customer-contact";
import type { DeliveryAddressAutocomplete } from "../../delivery-address-autocomplete";
import type { OrderingService } from "../../ordering-contract";
import { OrderingError } from "../../ordering-error";
import { createApprovalReferences } from "./approval";
import type { createAssistedOrdering } from "./ordering";

interface Dependencies {
  service: Pick<OrderingService, "customerCatalog" | "quote" | "checkout" | "orders" | "customerAttempt" |
    "action" | "additionQuote" | "additions">;
  assisted: ReturnType<typeof createAssistedOrdering>;
  contacts: Pick<CustomerContactRepository, "get">;
  addresses?: DeliveryAddressAutocomplete;
  secret: string;
  customerOrigin: string;
}

type Cart = { storeId: string; cartId: string };
type Order = { storeId: string; orderId: string };
type Method = "cash" | "card" | "satispay" | "free";
type Purchase = Cart & { slotId: string; addressId?: string; benefits?: PromotionSelection; method?: Method };
const unavailable = () => new OrderingError("not_found", "Ordine non disponibile.");
const conflict = () => new OrderingError("revision_conflict", "Verifica i dati e richiedi un nuovo preventivo.");
const key = (cartId: string) => "muse:" + cartId;
const lifetime = 15 * 60_000;
const policy = "Annullamento diretto in attesa di accettazione o di risposta del cliente. Dopo l’accettazione contatta la sede. Per pagamenti online il rimborso richiede verifica.";
const prices = (quote: IndividualQuote) => ({
  currency: "EUR", subtotalCents: quote.subtotalCents, deliveryCents: quote.deliveryCents,
  discountCents: quote.promotions?.discountCents ?? 0, totalCents: quote.totalCents,
  lines: quote.lines.map(({ productId, name, quantity, unitCents, optionIds, composition }) => ({
    productId, name, quantity, unitCents, optionIds,
    choices: composition?.choices.map(({ optionId, name, quantity }) => ({ optionId, name, quantity })),
    mealSteps: composition?.mealSteps?.map(({ stepId, productId, productName, quantity, removedIngredientIds, removedIngredientNames, composition }) => ({
      stepId, productId, productName, quantity, removedIngredientIds, removedIngredientNames,
      choices: composition.choices.map(({ optionId, name, quantity }) => ({ optionId, name, quantity })),
    })),
  })),
});

function describe(order: IndividualOrder, base: string, additionId?: string) {
  const window = fulfillmentWindow(order);
  const additions = order.additions ?? [];
  const verifyPurchase = order.status === "pending_payment" && order.payment === "requires_action";
  const verifyAddition = additions.some(item => !item.applied && item.payment === "requires_action");
  const fragment = "#ordine-" + encodeURIComponent(order.id);
  return {
    orderId: order.id, storeId: order.storeId, revision: order.revision, status: order.status,
    payment: order.payment, method: order.quote.totalCents === 0 ? "free" : order.wallet ?? order.method, mode: order.cart.mode,
    slotStartsAt: window.slotStartsAt, slotEndsAt: window.slotEndsAt, ...prices(order.quote),
    additions: additions.map(item => ({ deltaCents: item.deltaCents, payment: item.payment, applied: item.applied,
      requested: item.id === additionId })),
    detailsUrl: base + "/ordini" + fragment,
    ...(verifyPurchase || verifyAddition ? { verificationUrl: base + (verifyPurchase ? "/checkout" : "/ordini") + fragment } : {}),
    policy,
  };
}

export function createCustomerTransactions({ service, assisted, contacts, addresses, secret, customerOrigin }: Dependencies) {
  const references = createApprovalReferences(secret);
  async function phone(actor: IndividualActor) {
    const contact = await contacts.get(actor.id);
    if (!contact?.phone || !["verified", "legacy"].includes(contact.verificationStatus ?? "")) {
      throw new OrderingError("forbidden", "Verifica prima il numero di telefono nel tuo account PizzaOS.");
    }
    return contact.phone;
  }

  async function history(actor: IndividualActor, storeId: string) {
    if (!assisted.enabled(storeId)) throw unavailable();
    const orders = await service.orders(actor, undefined, storeId);
    return orders.filter(order => order.customerId === actor.id && order.storeId === storeId && !order.operator && !order.settlement);
  }

  async function owned(actor: IndividualActor, { storeId, orderId }: Order) {
    const order = (await history(actor, storeId)).find(item => item.id === orderId);
    if (!order) throw unavailable();
    return order;
  }

  // Recovery must survive hidden storefronts and must not depend on a second catalog request after commit.
  const show = (order: IndividualOrder, additionId?: string) => describe(order, customerOrigin + "/ordina", additionId);

  return {
    async get_cart(actor: IndividualActor, { storeId, cartId }: Cart) {
      const { lines, currency, subtotalCents, expiresAt, cart } = await assisted.cart(actor, storeId, cartId);
      return { storeId, cartId, currency, subtotalCents, expiresAt, mode: cart.mode, slotId: cart.slotId,
        lines: lines.map((line, index) => {
          const selected = cart.lines[index];
          return { ...line,
            selections: selected.selections?.map(({ optionId, quantity }) => ({ optionId, quantity })),
            mealSelections: selected.mealSelections?.map(({ stepId, productId, quantity, doughOptionId, removedIngredientIds }) =>
              ({ stepId, productId, quantity, doughOptionId, removedIngredientIds })),
          };
        }) };
    },
    async search_delivery_addresses(actor: IndividualActor, { storeId, query }: { storeId: string; query: string }) {
      const { store } = await assisted.catalog(storeId);
      if (!addresses || !store.deliveryBands.length) throw new OrderingError("service_unavailable", "Ricerca indirizzi non disponibile.");
      const suggestions = await addresses.search(query, store);
      return { suggestions: suggestions.map(item => {
        if (item.kind === "street" || !item.coordinatesAt) return { text: item.text };
        const { text, latitude, longitude, coordinatesAt } = item;
        return { text, addressId: references.seal(actor.id, storeId, {
          kind: "address", address: { text, latitude, longitude, coordinatesAt }, expiresAt: Date.now() + lifetime,
        }) };
      }) };
    },
    async quote_order(actor: IndividualActor, input: Purchase) {
      const { storeId, cartId, slotId, benefits } = input;
      const saved = await assisted.cart(actor, storeId, cartId);
      const { site, store } = await assisted.catalog(storeId);
      const seller = await service.customerCatalog?.(storeId, actor) ?? store;
      const selected = input.addressId ? references.open(actor.id, storeId, input.addressId) : undefined;
      if ((saved.cart.mode === "delivery") !== !!selected || selected && selected.kind !== "address") {
        throw new OrderingError("invalid_input", "Seleziona un indirizzo valido solo per la consegna.");
      }
      const address = selected?.address;
      const cart = { ...saved.cart, slotId, ...(address && { address }), ...(benefits && { benefits }) };
      const quote = await service.quote(cart, actor);
      const methods: Method[] = [];
      if (quote.totalCents === 0) methods.push("free");
      else {
        if (quote.cashAllowed !== false && seller.cashAllowed !== false) methods.push("cash");
        if (seller.acceptingCards && quote.totalCents >= 50) {
          methods.push("card");
          if (seller.acceptsSatispay && quote.totalCents <= 99_999_999) methods.push("satispay");
        }
      }
      const method = quote.totalCents === 0 ? "free" : input.method;
      if (method && !methods.includes(method)) throw new OrderingError("payment_method_unavailable", "Metodo di pagamento non disponibile.");
      const expiresAt = Math.min(Date.parse(saved.expiresAt), Date.now() + lifetime);
      const quoteId = method && references.seal(actor.id, storeId, {
        kind: "purchase", cartId, slotId, address, benefits, method, seller: site.name, account: seller.checkoutCard ?? null,
        expiresAt, fingerprint: quote.fingerprint, phoneFingerprint: references.contact(await phone(actor)), totalCents: quote.totalCents,
      });
      const notice = storePrivacyPath(storeId);
      return { privacyUrl: customerOrigin + "/privacy/pizzaos.pdf", profileUrl: customerOrigin + "/ordina/profilo",
        ...(notice && { storePrivacyUrl: customerOrigin + notice }),
        ...prices(quote), storeId, cartId, seller: site.name, mode: cart.mode, address: address?.text,
        slotId, slotStartsAt: quote.slotStartsAt, slotEndsAt: quote.slotEndsAt, methods, method, quoteId,
        expiresAt: new Date(expiresAt).toISOString(), policy };
    },
    async confirm_order(actor: IndividualActor, input: Cart & { quoteId: string; totalCents: number; method: Method; confirm: true }) {
      const { storeId, cartId } = input;
      const ref = references.open(actor.id, storeId, input.quoteId);
      if (!input.confirm || ref.kind !== "purchase" || ref.cartId !== cartId ||
          ref.method !== input.method || ref.totalCents !== input.totalCents) throw conflict();
      const saved = await assisted.cart(actor, storeId, cartId);
      const contact = await phone(actor);
      if (references.contact(contact) !== ref.phoneFingerprint) throw conflict();
      const cart = { ...saved.cart, slotId: ref.slotId, ...(ref.address && { address: ref.address }),
        ...(ref.benefits && { benefits: ref.benefits }) };
      const { order } = await service.checkout(actor, {
        cart, phone: contact, method: ref.method === "cash" ? "cash" : "card",
        ...(ref.method === "satispay" ? { wallet: "satispay" } : {}),
        idempotencyKey: key(cartId), fingerprint: ref.fingerprint,
      }, { seller: ref.seller, expiresAt: ref.expiresAt, account: ref.account });
      return show(order);
    },
    async get_checkout_status(actor: IndividualActor, { storeId, cartId, orderId }: Cart & { orderId?: string }) {
      if (!assisted.enabled(storeId) || !service.customerAttempt) throw unavailable();
      const found = await service.customerAttempt(actor, storeId, key(cartId), orderId);
      if (!found) return { found: false };
      return { found: true, order: show(found.order, found.additionId) };
    },
    async list_orders(actor: IndividualActor, { storeId, offset }: { storeId: string; offset: number }) {
      const orders = await history(actor, storeId);
      return { orders: orders.slice(offset, offset + 10).map(order => show(order)), hasMore: orders.length > offset + 10 };
    },
    async get_order(actor: IndividualActor, input: Order) {
      return show(await owned(actor, input));
    },
    async cancel_order(actor: IndividualActor, input: Order & { revision: number; confirm: true }) {
      if (!input.confirm) throw conflict();
      await owned(actor, input);
      return show(await service.action(actor, input.orderId, { action: "cancel" }, true, input.revision));
    },
    async quote_order_additions(actor: IndividualActor, input: Order & Cart) {
      const { storeId, orderId, cartId } = input;
      const original = await owned(actor, input);
      const saved = await assisted.cart(actor, storeId, cartId);
      const { site } = await assisted.catalog(storeId);
      const { fingerprint, quote, deltaCents } = await service.additionQuote(actor, orderId, saved.cart.lines);
      const expiresAt = Math.min(Date.parse(saved.expiresAt), Date.now() + lifetime);
      const quoteId = references.seal(actor.id, storeId, { kind: "addition", seller: site.name, cartId, orderId, deltaCents, expiresAt, fingerprint });
      return { storeId, cartId, orderId, seller: site.name, method: original.method, ...prices(quote),
        deltaCents, quoteId, expiresAt: new Date(expiresAt).toISOString(), policy };
    },
    async add_order_items(actor: IndividualActor, input: Order & Cart & { quoteId: string; deltaCents: number; confirm: true }) {
      const { storeId, orderId, cartId } = input;
      const ref = references.open(actor.id, storeId, input.quoteId);
      if (!input.confirm || ref.kind !== "addition" || ref.cartId !== cartId || ref.orderId !== orderId || ref.deltaCents !== input.deltaCents) throw conflict();
      await owned(actor, input);
      const saved = await assisted.cart(actor, storeId, cartId);
      const { order } = await service.additions(actor, orderId, { lines: saved.cart.lines,
        fingerprint: ref.fingerprint, idempotencyKey: key(cartId) }, { expiresAt: ref.expiresAt, seller: ref.seller });
      return show(order);
    },
  };
}

export type CustomerTransactions = ReturnType<typeof createCustomerTransactions>;
