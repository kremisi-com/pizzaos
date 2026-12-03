/** Isolated browser-test server. Never imported by the production entry point. */
import { randomUUID } from "node:crypto";
import type { IndividualActor, IndividualStore } from "@pizzaos/domain";
import { buildOrderingApp, type OrderingHttpOptions } from "../../services/checkout-api/src/http-app";
import { registerPilotExtensionRoutes } from "../../services/checkout-api/src/pilot-extensions";
import { registerPromotionRoutes } from "../../services/checkout-api/src/promotions";
import { createOperationalEmailServices, registerOperationalEmailRoutes } from "../../services/checkout-api/src/operational-emails";
import { createOperationalWorkers } from "../../services/checkout-api/src/reconciliation-worker";
import { createDemoAccess } from "../../services/checkout-api/src/demo-access";
import type { OrderingPayments, OrderingRepository, OrderingState, ProviderPayment } from "../../services/checkout-api/src/ordering-contract";
import { createGroupOrderingService } from "../../services/checkout-api/src/group/group-service";
import { registerGroupOrderingRoutes } from "../../services/checkout-api/src/group/group-http";
import { createFixtureRealtime } from "./neon-realtime";

const store: IndividualStore = {
  id: "roma", name: "Roma", latitude: 41.9, longitude: 12.5, acceptingOrders: true,
  contactEmail: "ristorante@example.test", contactPhone: "+390612345678",
  ingredients: [{ id: "dough", name: "Impasto", stock: 1000 }],
  products: [{ id: "pizza", name: "Pizza", description: "Pizza del pilota", priceCents: 800, available: true, allergens: ["Glutine"], ingredients: { dough: 1 }, options: [] }],
  slots: [{ id: "evening", startsAt: new Date(Date.now() + 20 * 60_000).toISOString(), capacity: 100 }], deliveryBands: [{ upToKm: 5, feeCents: 200, minimumCents: 500 }]
};
const orderingDomain = process.env.PIZZAOS_E2E_ORDERING_DOMAIN;
const stores: OrderingState["stores"] = { roma: store };
if (orderingDomain || process.env.PIZZAOS_E2E_TWO_STORES === "1") stores.napoli = { ...store, id: "napoli", name: "Napoli", products: [{ ...store.products[0], id: "marinara", name: "Marinara" }] };
let state: OrderingState = { stores, memberships: [{ storeId: "roma", email: "operator@example.test" }], orders: {}, idempotency: {}, events: [], cursor: 0 };
let tail = Promise.resolve();
const realtime = createFixtureRealtime();
const repository: OrderingRepository = {
  transact<T>(work: (value: OrderingState) => T | Promise<T>): Promise<T> {
    const task = tail.then(async () => { const next = structuredClone(state); const result = await work(next); state = next; realtime.committed(state); return structuredClone(result); });
    tail = task.then(() => {}, () => {});
    return task;
  }
};
const intents = new Map<string, ProviderPayment>();
const emailFailures = new Set<string>();
function paymentIntent(input: Parameters<OrderingPayments["create"]>[0], paid = false): ProviderPayment {
  const id = `pi_${input.key}`;
  const existing = intents.get(id);
  if (existing) return existing;
  const value: ProviderPayment = paid ? { id, status: "paid" } : { id, status: "requires_action", clientSecret: "browser_test_secret" };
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
  storeImages,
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
    if (message.text.includes("email-e2e-failure") && !emailFailures.has(message.messageId)) { emailFailures.add(message.messageId); throw new Error("Errore email del test"); }
  } }
}, payments });
const { service } = operational;
const groups = createGroupOrderingService({ repository: operational.repository, ordering: service, payments: groupPayments });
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
const app = buildOrderingApp({ service,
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
  authorizeProxy(request) { return Boolean(landingOrigin && request.routeOptions.url === "/_test/demo-mail") || request.headers["x-pizzaos-proxy-secret"] === "individual-e2e-proxy-secret-32-characters"; },
  authenticate
});
const initialState = structuredClone(state);
app.post("/_test/reset-menu-state", async (request, reply) => {
  if (request.headers["x-pizzaos-fixture-reset"] !== "menu-ordering-reset") return reply.code(403).send({ reset: false });
  await repository.transact(value => {
    for (const key of Reflect.ownKeys(value)) Reflect.deleteProperty(value, key);
    Object.assign(value, structuredClone(initialState));
  });
  intents.clear(); media.clear(); emailFailures.clear(); customerPhones.clear();
  return { reset: true };
});
if (landingOrigin) app.post<{ Body: string }>("/_test/demo-mail", async (request, reply) => {
  const email = new URLSearchParams(request.body).get("email") ?? "";
  if (!email.endsWith("@example.test")) return reply.code(400).send({ success: false, error: "Email di prova non valida." });
  return { success: true };
});
registerPilotExtensionRoutes(app, { analytics: operational.analytics, delivery: operational.delivery, authenticate });
registerPromotionRoutes(app, { promotions: operational.promotions, authenticate });
registerGroupOrderingRoutes(app, { groups, authenticate });
registerOperationalEmailRoutes(app, { emails: operational.emails, authenticate });
realtime.attach(app, authenticate, state);
const workers = createOperationalWorkers({ reconcileOrders: async () => { await groups.tick(); await service.tick(); }, dispatchEmails: () => operational.emails.dispatch(), intervalMs: 1000 });
void workers.start();
app.addHook("onClose", async () => { await workers.stop(); });
for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, () => { void app.close(); });
void app.listen({ host: "127.0.0.1", port: Number(process.env.PIZZAOS_E2E_SERVICE_PORT ?? 3104) }).catch((error: unknown) => { process.stderr.write(`Avvio harness fallito: ${error instanceof Error ? error.message : "errore sconosciuto"}\n`); process.exitCode = 1; });
