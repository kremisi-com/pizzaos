/** Isolated browser-test server. Never imported by the production entry point. */
import { randomUUID } from "node:crypto";
import { initialSiteDraft } from "../../services/checkout-api/src/site-cms";
import { createDefaultWeeklyOrderSchedule, storePromotionLinkPath, type IndividualActor, type IndividualStore, type RestaurantStoreOverview } from "@pizzaos/domain";
import { buildOrderingApp, type OrderingHttpOptions } from "../../services/checkout-api/src/http-app";
import { registerPilotExtensionRoutes } from "../../services/checkout-api/src/pilot-extensions";
import { registerPromotionRoutes } from "../../services/checkout-api/src/promotions";
import { createStorePromotionsService, grantMonthlyStoreOffer } from "../../services/checkout-api/src/store-promotions";
import { registerStorePromotionRoutes } from "../../services/checkout-api/src/store-promotions/http";
import { createOperationalEmailServices, registerOperationalEmailRoutes } from "../../services/checkout-api/src/operational-emails";
import { createOperationalWorkers } from "../../services/checkout-api/src/reconciliation-worker";
import { createDemoAccess } from "../../services/checkout-api/src/demo-access";
import type { OrderingContext, OrderingPayments, OrderingRepository, OrderingSelection, OrderingState, ProviderPayment } from "../../services/checkout-api/src/ordering-contract";
import { OrderingError } from "../../services/checkout-api/src/ordering-error";
import { createGroupOrderingService } from "../../services/checkout-api/src/group/group-service";
import { registerGroupOrderingRoutes } from "../../services/checkout-api/src/group/group-http";
import { createFixtureRealtime } from "./neon-realtime";
import { registerFixtureDeliveryTracking } from "./delivery-tracking";
import { createCustomerProfileService, createMemoryCustomerProfiles, registerCustomerProfileRoutes, type CustomerProfileRepository } from "../../services/checkout-api/src/customer-profile";
import { createCustomerEngagementService, createMemoryEngagementRepository, createCustomerCouponGateway, registerCustomerEngagementRoutes, type CustomerDirectory } from "../../services/checkout-api/src/customer-engagement";
import { createCustomerMembershipService, registerCustomerMembershipRoutes, type MembershipProviderState } from "../../services/checkout-api/src/customer-memberships";

let clockOffsetMs = 0;
const emailNote = process.env.PIZZAOS_E2E_EMAIL_NOTE;
const emailAttempts: { messageId: string; includesNote: boolean }[] = [];
let emailFailureTime: number | undefined;
const fixtureNow = () => new Date((emailFailureTime ?? Date.now()) + clockOffsetMs);

const store: IndividualStore = {
  id: "roma", name: "Roma", latitude: 41.9, longitude: 12.5, acceptingOrders: true,
  contactEmail: "ristorante@example.test", contactPhone: "+390612345678",
  ingredients: [{ id: "dough", name: "Impasto", stock: 1000 }],
  products: [{ id: "pizza", ...(process.env.PIZZAOS_E2E_ORDER_CALENDAR === "1" ? {productType:"pizza" as const,pizza:{kind:"formula" as const,sourceId:"pizza",defaultSelections:[]}} : {}), name: "Pizza", description: "Pizza del pilota", priceCents: 800, available: true, allergens: ["Glutine"], ingredients: { dough: 1 }, options: [] }],
  slots: [{ id: "evening", startsAt: new Date(Date.now() + 20 * 60_000).toISOString(), capacity: 100 }], deliveryBands: [{ upToKm: 5, feeCents: 200, minimumCents: 500 }]
};
if (process.env.PIZZAOS_E2E_PROMOTION_BANNERS === "1") {
  store.products.push({ ...store.products[0], id: "pizza-invernale", name: "Pizza invernale" });
  store.menu = { id: "menu-promozioni", name: "Menu", sections: [
    { id: "classiche", name: "Classiche", description: "", productIds: ["pizza"] },
    { id: "invernali", name: "Pizze Invernali", description: "", productIds: ["pizza-invernale"] }
  ] };
}
const orderingDomain = process.env.PIZZAOS_E2E_ORDERING_DOMAIN;
const stores: OrderingState["stores"] = { roma: store };
if (orderingDomain || process.env.PIZZAOS_E2E_TWO_STORES === "1") stores.napoli = { ...store, id: "napoli", name: "Napoli", products: [{ ...store.products[0], id: "marinara", name: "Marinara" }] };
let state: OrderingState = { stores, memberships: [{ storeId: "roma", email: "operator@example.test" }], orders: {}, idempotency: {}, events: [], cursor: 0 };
let tail = Promise.resolve();
const realtime = createFixtureRealtime();
let simulatedCard = false;
const repository: OrderingRepository = {
  transact<T>(work: (value: OrderingState) => T | Promise<T>, selection?: OrderingSelection): Promise<T> {
    const task = tail.then(async () => {
      const next = structuredClone(state);
      if (simulatedCard && selection && (selection.kind === "stores" || selection.kind === "store" && selection.operation === "catalog"
        || selection.kind === "pricing" || selection.kind === "checkout" && selection.operation === "reserve")) {
        // The isolated demo starts with a single store, an empty kitchen and no promotions.
        const context: OrderingContext = {
          selection, simulatedCardStores: new Set(["roma"]), activeGroupIds: [],
          availability: { storeId: "roma", ingredientIds: new Set(["dough"]), slotIds: new Set(["evening"]),
            reservedIngredients: {}, ownReservations: {}, slotOccupancy: {}, occupiedSlots: [] },
          benefits: { storeId: "roma", couponUsage: {}, wallets: { alice: { balancePoints: 0, heldPoints: 0 } } },
          loadedOrderIds: new Set(Object.keys(next.orders)), loadedGroupIds: new Set(), createdGroupIds: new Set(),
          createdOrderIds: new Set(selection.creates?.filter(item => item.collection === "orders").map(item => item.id)),
          pendingCheckoutOrderIds: Object.values(next.orders).filter(order => order.storeId === "roma" &&
            order.customerId === selection.actorId && order.status === "pending_payment").map(order => order.id),
        };
        Object.defineProperty(next, "__context", { value: context });
      }
      const result = await work(next);
      state = next; realtime.committed(state); return structuredClone(result);
    });
    tail = task.then(() => {}, () => {});
    return task;
  }
};
const intents = new Map<string, ProviderPayment>();
const charges = new Map<string, { orderId: string; totalCents: number; confirmations: number }>();
let manualReconciliation = false;
function paymentIntent(input: Parameters<OrderingPayments["create"]>[0], paid = false): ProviderPayment {
  const id = `pi_${input.key}`;
  const existing = intents.get(id);
  if (existing) return existing;
  const value: ProviderPayment = paid ? { id, status: "paid" } : { id, status: "requires_action", clientSecret: `${id}_secret_fixture` };
  charges.set(id, { orderId: input.orderId, totalCents: input.totalCents, confirmations: 0 });
  intents.set(id, value); return value;
}
const payments: OrderingPayments = {
  async create(input) { return paymentIntent(input); },
  async read(id) { const value = intents.get(id); if (!value) throw new Error("Not found"); return value; },
  async cancel(id) { const value: ProviderPayment = { id, status: "cancelled" }; intents.set(id, value); return value; },
  async refund() { return { id: randomUUID(), status: "succeeded" }; },
  async readRefund(id) { return { id, status: "succeeded" }; }
};
const groupPayments: OrderingPayments = { ...payments,
  async create(input) { return paymentIntent(input, process.env.PIZZAOS_E2E_GROUP_PAYMENTS === "1"); }
};
const media = new Map<string, { type: string; bytes: Buffer }>();
const storeImages = {
  async save(storeId: string, image: { type: string; bytes: Buffer }) {
    const id = randomUUID(); media.set(`${storeId}/${id}`, image); return id;
  },
  async get(storeId: string, imageId: string) { return media.get(`${storeId}/${imageId}`) ?? null; }
};
const operational = createOperationalEmailServices({
  storeImages, now: fixtureNow,
  repository, superadminEmails: ["superadmin@example.test"], activateOrderCalendar: process.env.PIZZAOS_E2E_ORDER_CALENDAR === "1", storeGeocoding: {
  signingSecret: "browser-test-only-store-address-signing-secret",
  async search(query) {
    const first = { address: "Via Verdi 10, Torino", latitude: 45.068, longitude: 7.689 };
    const second = { address: "Via Verdi 20, Torino", latitude: 45.067, longitude: 7.691 };
    if (query === "Via Verdi, Torino") return [first, second];
    if (query === "Via Verdi 20, Torino") return [second];
    return [];
  },
}, email: {
  from: "ordini@example.test", testRecipients: ["alice@example.test"], retryBaseMs: 5000, maxRetryMs: 5000,
  sender: { async send(message) {
    if (!emailNote) return;
    emailAttempts.push({ messageId: message.messageId, includesNote: message.text.includes(emailNote) || message.subject.includes(emailNote) });
    if (emailAttempts.length === 1) {
      // Keep the retry pending until the browser has accepted the order and advanced the clock.
      emailFailureTime = Date.now();
      throw new Error("Errore email del test");
    }
  } }
}, payments });
const { service } = operational;
const groups = createGroupOrderingService({ repository: operational.repository, ordering: service, payments: groupPayments, now: fixtureNow });
const actors: Record<string, IndividualActor> = {
  alice: { id: "alice", name: "Alice", email: "alice@example.test" },
  bob: { id: "bob", name: "Bob", email: "bob@example.test" },
  operator: { id: "operator", name: "Operatore", email: "operator@example.test" },
  rider: { id: "rider", name: "Rider", email: "rider@example.test" },
  superadmin: { id: "superadmin", name: "Superadmin", email: "superadmin@example.test" }
};
const landingOrigin = process.env.PIZZAOS_E2E_DEMO_LANDING_ORIGIN;
const demo = createDemoAccess({
  secret: "browser-test-only-demo-signing-secret",
  password: process.env.PIZZAOS_E2E_DEMO_PASSWORD,
  handoff: landingOrigin ? { origin: landingOrigin, secret: "browser-test-only-landing-handoff-secret" } : undefined
});
const authenticate: OrderingHttpOptions["authenticate"] = async request => {
  const match = request.headers.cookie?.match(/(?:^|;\s*)pizzaos-e2e-actor=([^;]+)/);
  return match ? actors[match[1]] ?? null : null;
};
const customerPhones = new Map<string, { phone: string }>();
const profileMemory = createMemoryCustomerProfiles();
const profileRepository: CustomerProfileRepository = {
  async read(id, fallback) { const result = await profileMemory.read(id, fallback); return { ...result, phone: customerPhones.get(id)?.phone ?? (process.env.PIZZAOS_E2E_EMPTY_CONTACT === "1" ? "" : "3331234567") }; },
  async transact(id, fallback, work) { return profileMemory.transact(id, fallback, async document => {
    document.profile.phone = customerPhones.get(id)?.phone ?? (process.env.PIZZAOS_E2E_EMPTY_CONTACT === "1" ? "" : "3331234567");
    const result = await work(document); customerPhones.set(id, { phone: document.profile.phone });
    const actor = Object.values(actors).find(value => value.id === id); if (actor) actor.name = document.profile.name;
    return result;
  }); }
};
const membershipPayments = new Map<string, MembershipProviderState>();
const memberships = createCustomerMembershipService({ repository: operational.repository, superadminEmails: [actors.superadmin.email], provider: {
  async create(input) { const reference = `fixture-plan:${input.membershipId}`; const existing = membershipPayments.get(reference); if (existing) return existing; const end = new Date(); end.setUTCMonth(end.getUTCMonth() + input.plan.months);
    const value: MembershipProviderState = { reference, status: "active", startsAt: new Date().toISOString(), endsAt: end.toISOString(), cancelAtPeriodEnd: false };
    membershipPayments.set(reference, value); return value; },
  async read(reference) { const value = membershipPayments.get(reference); if (!value) throw new Error("Pagamento fixture non trovato"); return value; },
  async cancel(reference) { const value = membershipPayments.get(reference); if (!value) throw new Error("Pagamento fixture non trovato"); value.cancelAtPeriodEnd = true; return value; },
  async refund(reference) { const value = membershipPayments.get(reference); if (!value) throw new Error("Pagamento fixture non trovato"); value.status = "refunded"; return value; }
} });
const engagementRepository = createMemoryEngagementRepository((storeId, customerId) =>
  storeId === "roma" && process.env.PIZZAOS_E2E_PRIOR_COMPLETION === customerId || Object.values(state.orders).some(order =>
    order.customerId === customerId && order.storeId === storeId && order.status === "completed" && !order.operator && !order.simulatedCard));
const directory: CustomerDirectory = {
  async authorize(actor, storeId) { await service.menu?.imageAccess(actor, storeId); },
  async customer(id) { return Object.values(actors).find(actor => actor.id === id) ?? null; },
  async customers(storeId) {
    const ids = new Set(Object.values(state.orders).filter(order => order.storeId === storeId).map(order => order.customerId));
    for (const member of await memberships.memberships(actors.superadmin, storeId)) ids.add(member.customerId);
    for (const preference of await engagementRepository.list<{ customerId: string; storeId: string; preferences: { email: boolean; push: boolean } }>("preferences"))
      if (preference.storeId === storeId && (preference.preferences.email || preference.preferences.push)) ids.add(preference.customerId);
    return Object.values(actors).filter(actor => ids.has(actor.id));
  },
  async store(storeId) { const value = await service.catalog(storeId); return { timeZone: value.timeZone ?? "Europe/Rome" }; }
};
const profiles = createCustomerProfileService({ repository: profileRepository });
const campaignLinks: { channel: string; url: string }[] = [];
const engagement = createCustomerEngagementService({ repository: engagementRepository, profiles, directory,
  coupons: createCustomerCouponGateway({ repository: operational.repository, superadminEmails: [actors.superadmin.email] }),
  sender: {
    available: async () => true,
    async send(input) {
      if (input.promotion) campaignLinks.push({ channel: input.channel, url: input.promotion.url });
      return "sent";
    },
    reconcile: async () => "sent"
  },
  async campaignPromotion(storeId, promotionId, at) {
    if (process.env.PIZZAOS_E2E_PROMOTION_BANNERS !== "1") return null;
    const collection = await operational.offers.adminList(actors.superadmin, storeId, "public");
    const item = collection.items.find(candidate => candidate.id === promotionId);
    const published = item?.published;
    if (!published || item.suspended || published.startsAt && Date.parse(published.startsAt) > at.getTime() || published.endsAt && Date.parse(published.endsAt) <= at.getTime()) return null;
    const origin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:4061";
    return { destinationKey: published.kind === "category" ? String(published.categoryId) : published.productId, url: new URL(storePromotionLinkPath(storeId, promotionId), origin).href };
  },
  async admit(storeId, campaignId, at) { if (campaignId === "@birthdays" || campaignId.startsWith("@inactivity") || campaignId.startsWith("@customer-of-month:")) return;
    setTimeout(() => { void engagement.dispatch(storeId, campaignId); }, Math.max(50, Date.parse(at) - Date.now())); }
});
const app = buildOrderingApp({ service,
  assistedCarts: {
    async read(customerId, storeId, id) {
      if (customerId !== "alice" || storeId !== "roma" || !["2679d6cb-4531-487d-bd1f-6193f34d0930", "2679d6cb-4531-487d-bd1f-6193f34d0931"].includes(id)) return null;
      return {
        id, expiresAt: new Date(Date.now() + 60_000).toISOString(), currency: "EUR", subtotalCents: 1600,
        lines: [{ productId: "pizza", name: "Pizza", unitCents: 800, quantity: 2, optionIds: [] }],
        cart: { storeId, mode: id.endsWith("0") ? "pickup" : "delivery", slotId: null, notes: "",
          lines: [{ productId: "pizza", quantity: 2, optionIds: [], notes: "" }] },
      };
    },
  },
  async deliveryAddressLocation({ latitude, longitude }) {
    return latitude === 41.901 && longitude === 12.501
      ? { text: "Via Verdi 10, Roma", latitude: 41.902, longitude: 12.502 } : null;
  },
  customerContacts: {
    async get(customerId) { return customerPhones.get(customerId) ?? (process.env.PIZZAOS_E2E_EMPTY_CONTACT === "1" ? null : { phone: "3331234567" }); },
    async save(customerId, contact) { customerPhones.set(customerId, { ...contact }); return { ...contact }; }
  },
  menuImages: storeImages,
  ...(orderingDomain ? { orderingSites: { domain: orderingDomain,
    origins: [process.env.PIZZAOS_E2E_CLIENT_URL ?? "", process.env.PIZZAOS_E2E_ADMIN_URL ?? ""], repository: operational.repository } } : {}),
  isDemoRequest(request) { return demo.isActive(request.headers.cookie ?? "", String(request.headers["x-pizzaos-origin"])); },
  async authHandler(request) {
    const origin = String(request.headers["x-pizzaos-origin"]);
    const headers = new Headers();
    for (const name of ["cookie", "origin", "content-type"]) { const value = request.headers[name]; if (typeof value === "string") headers.set(name, value); }
    const body = request.method === "GET" ? undefined : typeof request.body === "string" ? request.body : JSON.stringify(request.body);
    const response = await demo.handle(new Request(new URL(request.url, origin), { method: request.method, headers, body }));
    if (response) return response;
    // Only the isolated browser harness supplies a fake CSRF for its fake live identity.
    return request.url === "/api/pilot/auth/csrf" ? Response.json({ csrfToken: "browser-test-only-live-csrf" }) : new Response(null, { status: 404 });
  },
  authorizeProxy(request) { return Boolean(landingOrigin && ["/v1/site","/v1/site/events","/v1/site/leads"].includes(request.routeOptions.url ?? "")) || request.headers["x-pizzaos-proxy-secret"] === "individual-e2e-proxy-secret-32-characters"; },
  authenticate
});
const initialState = structuredClone(state);
function legacyRestaurant(store: IndividualStore, superadmin: boolean): RestaurantStoreOverview {
  return {
    storeId: store.id, registrationId: null, name: store.name, email: null, billingStatus: null, connectStatus: null,
    renews: null, periodEndsAt: null, graceEndsAt: null, publishedAt: null, subdomain: store.orderingSubdomain ?? null,
    canManage: superadmin, canPublish: false, invoices: []
  };
}
app.get("/v1/pilot/restaurant-onboarding/platform", async (request, reply) => {
  const actor = await authenticate(request);
  if (!actor || !(await service.session(actor)).superadmin) return reply.code(403).send({ code: "forbidden" });
  return { restaurants: (await service.stores(actor)).map(store => legacyRestaurant(store, true)), collectedCents: 0, outstandingCents: 0, upcomingRenewals: 0 };
});
app.get<{ Params: { id: string } }>("/v1/pilot/restaurant-onboarding/stores/:id", async (request, reply) => {
  const actor = await authenticate(request);
  if (!actor) return reply.code(403).send({ code: "forbidden" });
  const session = await service.session(actor);
  if (!session.superadmin && !session.storeIds.includes(request.params.id)) return reply.code(403).send({ code: "forbidden" });
  return legacyRestaurant(await service.catalog(request.params.id, actor), session.superadmin);
});
if (orderingDomain) app.patch<{ Params: { id: string }; Body: { expectedRevision: string; hidden: boolean } }>(
  "/v1/pilot/restaurant-onboarding/stores/:id/site-visibility", async (request, reply) => {
    const actor = await authenticate(request);
    if (!actor || !(await service.session(actor)).superadmin) return reply.code(403).send({ code: "forbidden" });
    const { expectedRevision, hidden } = request.body;
    return repository.transact(value => {
      const current = Object.hasOwn(value.stores, request.params.id) ? value.stores[request.params.id] : undefined;
      if (!current) throw new OrderingError("not_found", "Sede non trovata.");
      if ((current.siteVisibility?.revision ?? "0") !== expectedRevision) throw new OrderingError("revision_conflict", "La visibilità è cambiata.");
      const visibility = { hidden, revision: randomUUID() };
      current.siteVisibility = visibility;
      return visibility;
    });
  });
app.post("/_test/reset-menu-state", async (request, reply) => {
  if (request.headers["x-pizzaos-fixture-reset"] !== "menu-ordering-reset") return reply.code(403).send({ reset: false });
  clockOffsetMs = 0;
  await repository.transact(value => {
    for (const key of Reflect.ownKeys(value)) Reflect.deleteProperty(value, key);
    Object.assign(value, structuredClone(initialState));
    if (request.headers["x-fixture-week"] === "open") value.stores.roma!.orderSchedule = createDefaultWeeklyOrderSchedule();
  });
  manualReconciliation = request.headers["x-fixture-reconciliation"] === "manual";
  simulatedCard = request.headers["x-fixture-simulated-card"] === "1";
  intents.clear(); charges.clear(); media.clear(); customerPhones.clear();
  emailAttempts.length = 0;
  emailFailureTime = undefined;
  return { reset: true };
});
app.post<{ Body: { secret: string } }>("/_test/confirm-card", async (request, reply) => {
  if (request.headers["x-pizzaos-fixture-reset"] !== "menu-ordering-reset") return reply.code(403).send();
  const id = request.body.secret.replace(/_secret_fixture$/, "");
  const charge = charges.get(id);
  if (!charge) return reply.code(404).send();
  charge.confirmations++;
  if (intents.get(id)?.clientSecret !== request.body.secret) return reply.code(409).send();
  intents.set(id, { id, status: "paid" });
  return { confirmed: true };
});
app.get("/_test/card-charges", async (request, reply) => {
  if (request.headers["x-pizzaos-fixture-reset"] !== "menu-ordering-reset") return reply.code(403).send();
  return [...charges.values()];
});
if (emailNote) app.get("/_test/email-attempts", async (request, reply) => {
  if (request.headers["x-pizzaos-fixture-reset"] !== "menu-ordering-reset") return reply.code(403).send();
  return emailAttempts;
});
app.post<{ Body: { milliseconds?: number } }>("/_test/advance-clock", async (request, reply) => {
  if (request.headers["x-pizzaos-fixture-reset"] !== "menu-ordering-reset") return reply.code(403).send({ advanced: false });
  const milliseconds = request.body?.milliseconds;
  if (typeof milliseconds !== "number" || !Number.isSafeInteger(milliseconds) || milliseconds <= 0) return reply.code(400).send({ advanced: false });
  clockOffsetMs += milliseconds;
  return { now: fixtureNow().toISOString() };
});
app.post<{ Body: { templateId: string } }>("/_test/customer-of-month-offer", async (request, reply) => {
  if (request.headers["x-pizzaos-fixture-reset"] !== "menu-ordering-reset") return reply.code(403).send({ awarded: false });
  const startsAt = fixtureNow();
  const offer = await repository.transact(value => grantMonthlyStoreOffer(value, {
    storeId: "roma", templateId: request.body.templateId, customerId: "alice", awardId: "monthly-browser-award",
    startsAt: startsAt.toISOString(), endsAt: new Date(startsAt.getTime() + 14 * 86400000).toISOString()
  }));
  return offer ?? reply.code(400).send({ awarded: false });
});
if(landingOrigin){
  app.get("/v1/site", async () => ({ revision: 0, content: {
    ...initialSiteDraft,
    pages: initialSiteDraft.pages.map(page => ({ ...page, visible: true })),
  }}));
  app.post("/v1/site/events",async()=>({ok:true}));
  app.post<{Body:{contact:string}}>("/v1/site/leads",async(request,reply)=>{
    if(!request.body.contact.endsWith("@example.test"))return reply.code(400).send({ok:false});
    return {ok:true};
  });
}
registerPilotExtensionRoutes(app, { analytics: operational.analytics, delivery: operational.delivery, authenticate });
if (process.env.PIZZAOS_E2E_DELIVERY_TRACKING === "1") {
  registerFixtureDeliveryTracking(app, authenticate, () => state, realtime.deliveryTrackingChanged);
}
registerPromotionRoutes(app, { promotions: operational.promotions, authenticate });
const offers = createStorePromotionsService({ repository: operational.repository, payments, storeImages, superadminEmails: [actors.superadmin.email] });
registerStorePromotionRoutes(app, { offers, authenticate, images: storeImages });
registerCustomerProfileRoutes(app, { profiles, authenticate });
if (process.env.PIZZAOS_E2E_PROMOTION_BANNERS === "1") {
  app.get("/_test/promotion-links", request => request.headers["x-pizzaos-fixture-reset"] === "menu-ordering-reset" ? campaignLinks : []);
}
registerCustomerEngagementRoutes(app, { engagement, authenticate });
registerCustomerMembershipRoutes(app, { memberships, authenticate });
registerGroupOrderingRoutes(app, { groups, authenticate });
registerOperationalEmailRoutes(app, { emails: operational.emails, authenticate });
realtime.attach(app, authenticate, state);
const workers = createOperationalWorkers({ reconcileOrders: async () => {
  if (manualReconciliation) return;
  await groups.tick(); await service.tick();
}, dispatchEmails: () => operational.emails.dispatch(), intervalMs: 1000 });
void workers.start();
app.addHook("onClose", async () => { await workers.stop(); });
for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, () => { void app.close(); });
void app.listen({ host: "127.0.0.1", port: Number(process.env.PIZZAOS_E2E_SERVICE_PORT ?? 3104) }).then(() => {
  if (!process.send) return;
  if (!process.connected) return app.close();
  process.once("disconnect", () => { void app.close(); });
  process.send("ready");
}).catch((error: unknown) => {
  process.stderr.write(`Avvio harness fallito: ${error instanceof Error ? error.message : "errore sconosciuto"}\n`);
  process.exitCode = 1;
  void app.close();
});
