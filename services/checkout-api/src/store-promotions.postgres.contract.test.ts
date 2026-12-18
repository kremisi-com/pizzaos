// @vitest-environment node
// Independent behavior contract, exercised through two real scoped PostgreSQL repositories.
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { activateOrderingEntityStorage, convertOrderingStorage, createEntityOrderingRepository, entityOrderingSchemaSql } from "./entity-ordering-repository";
import { createPromotionsOrderingServices } from "./promotions";
import { createStorePromotionsService, grantMonthlyStoreOffer } from "./store-promotions";
import { cart, customer, operator, root, store, TestPayments } from "./promotions/promotions.test-fixture";
import type { OrderingState } from "./ordering-contract";

const databaseUrl = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
const target = new URL(databaseUrl);
if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") {
  throw new Error("Il test promozioni richiede PostgreSQL loopback, database pizzaos_individual_test.");
}
const admin = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 2000 });
const fixtures: { schema: string; pools: Pool[] }[] = [];
afterAll(async () => {
  try {
    for (const f of fixtures) {
      await Promise.all(f.pools.map(pool => pool.end())); await admin.query(`DROP SCHEMA IF EXISTS "${f.schema}" CASCADE`);
    }
  } finally { await admin.end(); }
}, 15_000);

async function setup() {
  const schema = `offer_contract_${randomUUID().replaceAll("-", "")}`;
  const pools = [0, 1].map(() => new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}`, max: 3, connectionTimeoutMillis: 2000 }));
  fixtures.push({ schema, pools }); await admin.query(`CREATE SCHEMA "${schema}"`);
  await pools[0].query(await readFile(new URL("./schema.sql", import.meta.url), "utf8"));
  const source: OrderingState = { stores: { "store-a": store() }, memberships: [{ storeId: "store-a", email: operator.email }], orders: {}, idempotency: {}, events: [], cursor: 0 };
  await pools[0].query("INSERT INTO individual_ordering_state(id,snapshot) VALUES (1,$1)", [JSON.stringify(source)]);
  await pools[0].query(entityOrderingSchemaSql);
  const dryRun = await convertOrderingStorage(pools[0], { apply: false, environment: "test" });
  await convertOrderingStorage(pools[0], { apply: true, environment: "test", expectedSourceHash: dryRun.sourceHash });
  await activateOrderingEntityStorage(pools[0], { environment: "test", expectedSourceHash: dryRun.sourceHash, writersStopped: true });
  const firstRepository = createEntityOrderingRepository(pools[0]); const secondRepository = createEntityOrderingRepository(pools[1]);
  const options = { repository: firstRepository, payments: new TestPayments(), superadminEmails: [root.email], now: () => new Date("2030-01-01T12:00:00Z"), id: randomUUID };
  const first = createPromotionsOrderingServices(options);
  const restarted = createPromotionsOrderingServices({ ...options, repository: secondRepository });
  const checkoutInput = async (selected = cart()) => ({ cart: selected, fingerprint: (await first.service.quote(selected, customer)).fingerprint,
    phone: "+393331234567", method: "cash" as const, idempotencyKey: randomUUID() });
  return { pool: pools[0], ...first, options, checkoutInput, restarted, a: createStorePromotionsService(options), b: createStorePromotionsService({ ...options, repository: secondRepository }) };
}

describe("promozioni con persistenza per entità e due pool PostgreSQL", () => {
  it("rifiuta copie obsolete e dipendenze incoerenti e permette una sede vuota", async () => {
    const f = await setup();
    const preview = await f.service.duplicateStore(root, "store-a", { mode: "preview" });
    if (preview.status !== "preview") throw Error("Anteprima assente");
    const options = { menu: false, photos: false, promotions: false, schedule: false, delivery: false, branding: false };
    const input = { mode: "apply" as const, requestId: randomUUID(), revision: preview.revision, name: "Vuota", options };
    await expect(f.service.duplicateStore(root, "store-a", { ...input, options: { ...options, photos: true } }))
      .rejects.toMatchObject({ code: "invalid_input" });
    await f.options.repository.transact(state => {
      state.stores["store-a"].products[0].name = "Nuovo nome";
    }, { kind: "store", operation: "save", storeId: "store-a" });
    await expect(f.service.duplicateStore(root, "store-a", input)).rejects.toMatchObject({ code: "revision_conflict" });
    const updated = await f.service.duplicateStore(root, "store-a", { mode: "preview" });
    if (updated.status !== "preview") throw Error("Anteprima assente");
    const result = await f.service.duplicateStore(root, "store-a", { ...input, revision: updated.revision });
    if (result.status !== "created") throw Error("Copia assente");
    const empty: Awaited<ReturnType<typeof f.service.catalog>> = JSON.parse(JSON.stringify(await f.service.catalog(result.storeId, root)));
    for (const orderingSubdomain of [undefined, "copia"]) {
      await expect(f.service.saveStore(root, { ...empty, ...(orderingSubdomain ? { orderingSubdomain } : {}), acceptingOrders: true }))
        .rejects.toMatchObject({ code: "invalid_input", message: expect.stringContaining("indirizzo e sottodominio") });
    }
    const { products, ingredients, menu, ...profile } = empty;
    expect({ products, ingredients, menu }).toEqual({ products: [], ingredients: [], menu: undefined });
    expect(profile).not.toHaveProperty("pendingCopySetup");
    const configured = await f.service.profile?.save(root, { ...profile, orderingSubdomain: "copia" });
    expect(configured).toMatchObject({ orderingSubdomain: "copia", acceptingOrders: false });
    expect(empty).toMatchObject({
      name: "Vuota", acceptingOrders: false, products: [], ingredients: [], deliveryBands: []
    });
  });

  it("duplica una sola volta tra pool, separando foto, offerte, scorte e accessi", async () => {
    const f = await setup();
    await f.options.repository.transact(state => {
      const source = state.stores["store-a"];
      source.contactEmail = "private@example.test";
      source.orderingSubdomain = "original";
      source.products[0].imageId = "photo";
      source.menu = { id: "original", name: "Menu", sections: [{ id: "s", name: "Pizze", productIds: ["a","b","cent"] }] };
    }, { kind: "store", operation: "save", storeId: "store-a" });
    const offer = await f.a.create(operator, "store-a", { requestId: "create-offer-pg" });
    const saved = await f.a.save(operator, "store-a", offer.id, { changes: {
      title: { expected: offer.draft.title, value: "Offerta" }, productId: { expected: offer.draft.productId, value: "a" },
      offer: { expected: offer.draft.offer, value: { kind: "price", value: 800 } }
    } });
    await f.a.publish(operator, "store-a", offer.id, { revision: saved.revision });
    const preview = await f.service.duplicateStore(root, "store-a", { mode: "preview" });
    if (preview.status !== "preview") throw Error("Anteprima assente");
    const requestId = randomUUID();
    const input = { mode: "apply" as const, requestId, revision: preview.revision, name: "Nuova",
      options: { menu: true, photos: true, promotions: true, schedule: true, delivery: true, branding: false } };
    const status = { mode: "status" as const, requestId };
    await expect(f.service.duplicateStore(operator, "store-a", input)).rejects.toMatchObject({ code: "forbidden" });
    await expect(f.service.duplicateStore(root, "store-a", input)).rejects.toMatchObject({ code: "revision_conflict" });
    expect(await f.restarted.service.duplicateStore(root, "store-a", status)).toEqual({ status: "absent" });
    await f.pool.query("INSERT INTO ordering_menu_images(store_id,id,type,bytes) VALUES ('store-a','photo','image/png',$1)", [Buffer.from("photo")]);
    const [one, two] = await Promise.all([f.service, f.restarted.service].map(service => service.duplicateStore(root, "store-a", input)));
    expect(one).toEqual(two);
    if (one.status !== "created") throw Error("Copia assente");
    const { storeId } = one;
    expect(await f.restarted.service.duplicateStore(root, "store-a", status)).toEqual(one);
    await expect(f.service.duplicateStore(root, "store-a", { ...input, name: "Diversa" })).rejects.toMatchObject({ code: "revision_conflict" });
    const copy = await f.restarted.service.catalog(storeId, root);
    expect(copy).toMatchObject({ name: "Nuova", acceptingOrders: false, ingredients: [{ id: "dough", stock: null }] });
    expect(copy.orderingSubdomain).toBeUndefined();
    expect(copy.contactEmail).toBeUndefined();
    expect(copy.menu?.id).not.toBe("original");
    const photo = copy.products[0].imageId;
    expect(photo).not.toBe("photo");
    expect((await f.pool.query("SELECT bytes FROM ordering_menu_images WHERE store_id=$1 AND id=$2", [storeId, photo])).rows).toEqual([{ bytes: Buffer.from("photo") }]);
    const promos = await f.b.adminList(root, storeId);
    expect(promos.items[0].id).not.toBe(offer.id);
    expect(promos.items[0].published?.productId).toBe("a");
    await expect(f.b.adminList(operator, storeId)).rejects.toMatchObject({ code: "forbidden" });
    expect((await f.service.catalog("store-a", root)).ingredients[0].stock).toBe(1000);
  });

  it("preserva campi indipendenti, rifiuta una precondizione superata e recupera snapshot dopo cambio pool", async () => {
    const f = await setup(); const created = await f.a.create(operator, "store-a", { requestId: "create-offer-pg" });
    await Promise.all([
      f.a.save(operator, "store-a", created.id, { changes: { title: { expected: created.draft.title, value: "Offerta persistente" }, productId: { expected: created.draft.productId, value: "a" } } }),
      f.b.save(operator, "store-a", created.id, { changes: { caption: { expected: created.draft.caption, value: "Caption indipendente" }, offer: { expected: created.draft.offer, value: { kind: "price", value: 800 } } } }),
    ]);
    const saved = (await f.b.adminList(operator, "store-a")).items.find(item => item.id === created.id)!;
    expect(saved.draft).toMatchObject({ title: "Offerta persistente", caption: "Caption indipendente", productId: "a", offer: { kind: "price", value: 800 } });
    await expect(f.a.save(operator, "store-a", created.id, { changes: { title: { expected: created.draft.title, value: "Sovrascrittura superata" } } })).rejects.toMatchObject({ code: "revision_conflict" });
    const published = await f.b.publish(operator, "store-a", saved.id, { revision: saved.revision });
    const activation = await f.a.activate({ actor: customer }, "store-a", published.id, { expectedRevision: (await f.a.context("store-a", published.id)).promotion.revision, expectedCatalogRevision: (await f.a.context("store-a", published.id)).catalogRevision, requestId: "activate-pg", line: { productId: "a", quantity: 1, optionIds: [], notes: "" } });
    await f.b.suspend(operator, "store-a", published.id, { revision: published.revision });
    expect(await f.a.list("store-a")).toEqual([]);
    expect((await f.b.activationContext({ actor: customer }, "store-a", activation.id)).promotion.offer).toEqual({ kind: "price", value: 800 });
    expect((await f.restarted.service.quote(cart({ lines: [activation.line] }), customer)).subtotalCents).toBe(800);
  }, 30_000);

  it("due checkout concorrenti non consumano la stessa attivazione in due ordini", async () => {
    const f = await setup(); const created = await f.a.create(operator, "store-a", { requestId: "checkout-offer-pg" });
    const saved = await f.a.save(operator, "store-a", created.id, { changes: {
      title: { expected: created.draft.title, value: "Offerta concorrente" }, productId: { expected: created.draft.productId, value: "a" },
      offer: { expected: created.draft.offer, value: { kind: "price", value: 800 } },
    } });
    const published = await f.a.publish(operator, "store-a", saved.id, { revision: saved.revision });
    const activation = await f.a.activate({ actor: customer }, "store-a", published.id, { expectedRevision: (await f.a.context("store-a", published.id)).promotion.revision, expectedCatalogRevision: (await f.a.context("store-a", published.id)).catalogRevision, requestId: "checkout-activation-pg", line: { productId: "a", quantity: 1, optionIds: [], notes: "" } });
    const selected = cart({ lines: [activation.line] }); const first = await f.checkoutInput(selected);
    const second = { ...first, idempotencyKey: "another-order-same-activation" };
    const outcomes = await Promise.allSettled([f.service.checkout(customer, first), f.restarted.service.checkout(customer, second)]);
    expect(outcomes.filter(result => result.status === "fulfilled")).toHaveLength(1);
    const orders = await f.restarted.service.orders(customer); expect(orders).toHaveLength(1); expect(orders[0].quote.subtotalCents).toBe(800);
  }, 30_000);

  it("due richieste su pool distinti confermano una singola attivazione privata e il profilo riflette l'utilizzo", async () => {
    const f = await setup();
    const storeId = "store-a";
    const awardId = "monthly-2030-01";
    const model = await f.a.create(operator, storeId, { requestId: "private-pg" });
    const draft = await f.a.save(operator, storeId, model.id, { changes: {
      title: { expected: "", value: "Cliente del mese" },
      productId: { expected: "", value: "a" },
      audience: { expected: "public", value: "monthly-award" },
      offer: { expected: model.draft.offer, value: { kind: "price", value: 800 } }
    } });
    await f.a.publish(operator, storeId, model.id, { revision: draft.revision });
    await f.options.repository.transact(state => grantMonthlyStoreOffer(state, {
      storeId, templateId: model.id, customerId: customer.id, awardId,
      startsAt: f.options.now().toISOString(), endsAt: "2030-01-15T12:00:00.000Z"
    }), { kind: "store-offers", operation: "write", storeId });
    const { promotion, catalogRevision } = await f.b.context(storeId, awardId, customer);
    const request = (requestId: string) => ({
      requestId, line: { productId: "a", quantity: 1, notes: "", optionIds: [] },
      expectedRevision: promotion.revision, expectedCatalogRevision: catalogRevision
    });
    const activationRace = await Promise.allSettled([
      f.a.activate({ actor: customer }, storeId, awardId, request("private-a")),
      f.b.activate({ actor: customer }, storeId, awardId, request("private-b"))
    ]);
    expect(activationRace.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(activationRace.find(result => result.status === "rejected")).toMatchObject({ reason: { code: "idempotency_conflict" } });
    const activation = (await f.b.context(storeId, awardId, customer)).recoveredActivation!;
    expect(await f.b.awards(customer, storeId)).toMatchObject([{ id: awardId, available: true, activationId: activation.id }]);
    const first = await f.checkoutInput(cart({ lines: [activation.line] }));
    const orders = await Promise.allSettled([
      f.service.checkout(customer, first), f.restarted.service.checkout(customer, { ...first, idempotencyKey: randomUUID() })
    ]);
    expect(orders.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(await f.b.awards(customer, storeId)).toMatchObject([{ id: awardId, available: false, activationId: activation.id }]);
  }, 30_000);
});
