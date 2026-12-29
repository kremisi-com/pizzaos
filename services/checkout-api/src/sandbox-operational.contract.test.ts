// @vitest-environment node
import { randomUUID } from "node:crypto";
import { migrateDatabase } from "./database-schema";
import { hasDeliveryPoint, createDefaultWeeklyOrderSchedule, type IndividualOrder, type IndividualStore } from "@pizzaos/domain";
import { Pool } from "pg";
import { expect, it, vi } from "vitest";
import { activateOrderingEntityStorage, convertOrderingStorage } from "./entity-ordering-repository";
import { createSandboxBootstrapInvite } from "./sandbox-invites";
import { buildOperationalSandbox } from "./sandbox-operational";

const db = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
const config = { authSecret: randomUUID(), proxySecret: randomUUID(), superadminEmails: ["root@example.test"] };
const store: IndividualStore = {
  id: "copia", name: "Copia", latitude: 0, longitude: 0, acceptingOrders: false,
  deliveryBands: [{ upToKm: 5, minimumCents: 0, feeCents: 0 }], ingredients: [],
  products: [{ id: "pizza", name: "Pizza", description: "", priceCents: 800, available: true, allergens: [], ingredients: {}, options: [] }],
  slots: [], orderSchedule: { ...createDefaultWeeklyOrderSchedule(), services: {
    week: Array.from({ length: 7 }, () => ({ kitchen: [{ from: 600, until: 840 }], delivery: [{ from: 660, until: 840 }], pickup: [] })),
    exceptions: {}, ovens: [{ id: "oven", size: 5, cycle: 5 }], interval: 15, deliveryLead: 0, reserve: 0, age: 30,
  } },
};

it("riapre la copia, isola i ruoli e completa una consegna in contanti senza invii", async () => {
  const target = new URL(db);
  expect(["127.0.0.1", "localhost", "[::1]"]).toContain(target.hostname);
  expect(target.pathname).toBe("/pizzaos_individual_test");
  const schema = "sandbox_" + randomUUID().replaceAll("-", "");
  const pool = new Pool({ connectionString: db, options: "-c search_path=" + schema });
  const app = await buildOperationalSandbox(pool, config, {});
  const network = vi.fn(() => { throw new Error("Chiamata esterna"); });
  vi.stubGlobal("fetch", network);
  try {
    await pool.query("CREATE SCHEMA " + schema);
    await migrateDatabase(pool);
    await pool.query("INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,$1)", [{
      stores: { copia: { ...store, pendingCopySetup: true, siteVisibility: { hidden: true, revision: "0" } } },
      orders: {}, memberships: [], idempotency: {}, events: [], cursor: 0,
    }]);

    const { sourceHash } = await convertOrderingStorage(pool, { environment: "test", apply: false });
    await convertOrderingStorage(pool, { environment: "test", apply: true, expectedSourceHash: sourceHash });
    await activateOrderingEntityStorage(pool, { environment: "test", expectedSourceHash: sourceHash, writersStopped: true });
    const headers = (surface: string, cookie = "") => {
      const origin = "https://" + surface + ".sandbox.pizzaos.app";
      return { cookie, origin, "x-pizzaos-origin": origin, "x-pizzaos-proxy-secret": config.proxySecret };
    };
    type Session = ReturnType<typeof headers>;
    const call = async (session: Session, method: "GET" | "POST" | "PUT" | "PATCH", path: string, payload?: object, status = 200) => {
      const result = await app.inject({ method, url: "/v1/pilot/" + path, headers: session, payload });
      expect(result.statusCode, method + " " + path + " " + result.body.slice(0, 200)).toBe(status);
      return result;
    };
    const redeem = async (url: string) => {
      const surface = new URL(url).hostname.split(".")[0]!;
      const response = await app.inject({ method: "POST", url: "/api/pilot/auth/sandbox-redeem",
        headers: headers(surface), payload: { token: new URL(url).hash.slice(7), adult: true } });
      expect(response.statusCode).toBe(200);
      return headers(surface, String(response.headers["set-cookie"]).split(";")[0]);
    };
    const root = await redeem((await createSandboxBootstrapInvite(pool, config,
      { email: "root@example.test", name: "Root" }, randomUUID())).url);
    const invite = async (surface: string, email = surface + "@example.test") => {
      const result = await app.inject({ method: "POST", url: "/api/pilot/auth/sandbox-invite", headers: root,
        payload: { surface, email, name: surface, requestId: randomUUID() } });
      expect(result.statusCode).toBe(200);
      return redeem(result.json<{ url: string }>().url);
    };
    const customer = await invite("client"), operator = await invite("admin"), rider = await invite("rider");
    await call(headers("client"), "GET", "stores", undefined, 401);
    await call(rider, "GET", "stores", undefined, 403);
    await call(operator, "GET", "restaurant-onboarding/platform", undefined, 403);
    await call(root, "POST", "restaurant-onboarding/registration/checkout", {}, 403);
    expect((await call(root, "GET", "restaurant-onboarding/platform")).json()).toMatchObject({
      restaurants: [{ storeId: store.id, siteVisibility: { hidden: true } }], environment: "sandbox",
    });
    expect((await call(customer, "GET", "stores")).json()).toEqual([]);
    const path = "stores/copia";
    const version = (await call(root, "GET", path)).json<IndividualStore>().configurationRevision;
    const [match] = (await call(root, "POST", path + "/address-search", { query: "Via della Prova 1" })).json<{ confirmation: string }[]>();
    const profile = { ...store, ingredients: undefined, products: undefined, configurationRevision: version, acceptingOrders: true };
    await call(root, "PUT", path + "/profile", profile, 400);
    await call(root, "PUT", path + "/profile", { ...profile, addressConfirmation: match!.confirmation });
    expect((await call(customer, "GET", "stores")).json()).toEqual([]);
    await call(root, "PATCH", "restaurant-onboarding/" + path + "/site-visibility", { expectedRevision: "0", hidden: false });
    await call(root, "POST", path + "/invitations", { email: "admin@example.test" }, 204);
    expect((await call(customer, "GET", "groups/context?storeId=copia")).json()).toMatchObject({ activeId: null, groups: [] });
    expect((await call(operator, "GET", path + "/groups")).json()).toEqual([]);
    await call(customer, "GET", path + "/groups", undefined, 403);
    const { id: riderId } = (await call(operator, "POST", path + "/riders", { name: "Rider", email: "rider@example.test" })).json<{ id: string }>();
    const { actor } = (await call(customer, "GET", "session")).json<{ actor: { id: string } }>();
    await call(customer, "PUT", "customer-documents", { expectedCustomerId: actor.id, termsVersion: "1", privacyVersion: "1", termsAccepted: true, privacyRead: true });
    const { phone } = (await call(customer, "GET", "customer-contact")).json<{ phone: string }>();
    const catalog = (await call(customer, "GET", path)).json<IndividualStore>();
    expect(catalog.acceptingCards).toBe(false);
    const [suggestion] = (await call(customer, "POST", path + "/delivery-address-search", { query: "Via della Prova 2" })).json<{ text: string; latitude: number; longitude: number; coordinatesAt: number }[]>();
    const { text, latitude, longitude, coordinatesAt } = suggestion!;
    expect(hasDeliveryPoint({ text, latitude: 0, longitude: 0 })).toBe(false);
    expect(hasDeliveryPoint({ text, latitude, longitude })).toBe(true);
    const cart = { storeId: store.id, mode: "delivery", slotId: catalog.slots.find(slot => slot.service === "delivery")!.id, notes: "",
      address: { text, latitude, longitude, coordinatesAt }, lines: [{ productId: "pizza", quantity: 1, notes: "", optionIds: [] }] };
    const { fingerprint } = (await call(customer, "POST", "quote", { cart })).json<{ fingerprint: string }>();
    const input = { cart, fingerprint, phone, method: "cash", idempotencyKey: randomUUID() };
    await call(customer, "POST", "checkouts", { ...input, method: "card" }, 409);
    await call(customer, "POST", "checkouts", { ...input, phone: "+12025550124" }, 400);
    const { order } = (await call(customer, "POST", "checkouts", input)).json<{ order: IndividualOrder }>();
    expect((await call(customer, "POST", "checkouts", input)).json()).toMatchObject({ order: { id: order.id } });
    const actions = "orders/" + order.id + "/actions";
    const sameAccount = await invite("admin", "client@example.test");
    expect((await call(sameAccount, "GET", "session")).json()).toMatchObject({ actor: { id: actor.id }, storeIds: [] });
    for (const personal of ["customer-contact", "food-preferences", "orders", "groups/context?storeId=copia", path + "/loyalty", path + "/offers/awards"]) {
      await call(sameAccount, "GET", personal, undefined, 403);
    }
    await call(sameAccount, "GET", "orders?storeId=copia", undefined, 403);
    await call(sameAccount, "PUT", "customer-contact", { phone }, 403);
    await call(sameAccount, "PATCH", "orders/" + order.id + "/notes", { notes: "Modifica" }, 403);
    await call(sameAccount, "POST", "orders/" + order.id + "/reconcile", {}, 403);
    await call(sameAccount, "POST", actions, { action: "cancel" }, 403);
    for (const action of ["accept", "prepare", "ready"]) await call(operator, "POST", actions, { action });
    const [ready] = (await call(operator, "GET", "orders?storeId=copia")).json<IndividualOrder[]>();
    await call(operator, "PUT", "orders/" + order.id + "/assignment", { riderId, expectedRevision: ready!.revision }, 204);
    const { version: expectedVersion } = (await call(rider, "GET", "rider/stores/copia/load")).json<{ version: string }>();
    await call(rider, "POST", "rider/stores/copia/depart", { expectedVersion, requestId: randomUUID(), orderIds: [order.id] }, 204);
    expect((await call(rider, "GET", "rider/deliveries")).json()).toMatchObject([{ orderId: order.id, status: "out_for_delivery" }]);
    const complete = "rider/deliveries/" + order.id + "/complete";
    await call(rider, "POST", complete, { collection: { method: "external", expectedRevision: ready!.revision + 1 } }, 409);
    await call(rider, "POST", complete, {}, 204);
    expect((await call(customer, "GET", "orders")).json()).toMatchObject([{ id: order.id, status: "completed", payment: "cash_paid", providerIntentId: null }]);
    expect(network).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
    await app.close();
    try { await pool.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE"); } finally { await pool.end(); }
  }
}, 30000);
