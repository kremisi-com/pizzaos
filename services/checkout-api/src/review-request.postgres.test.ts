// @vitest-environment node
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { OrderingState } from "./ordering-contract";
import { activateOrderingEntityStorage, convertOrderingStorage, createEntityOrderingRepository, entityOrderingSchemaSql } from "./entity-ordering-repository";
import { createPostgresEngagementRepository, engagementSchemaSql } from "./customer-engagement/repository";
import { createReviewRequestOrderHook, createReviewRequestService } from "./customer-engagement/review-requests";
import type { CustomerCampaignSender, CustomerDirectory } from "./customer-engagement/contract";
import { cart, customer as fixtureCustomer, fixture, operator, root, rider } from "./promotions/promotions.test-fixture";
import { createGroupOrderingService } from "./group/group-service";

const customer = { ...fixtureCustomer, id: "101" };
const deliveryCustomer = { id: "102", name: "Cliente consegna", email: "delivery-review@example.test" };
const groupHost = { id: "103", name: "Organizzatore", email: "host-review@example.test" };
const groupParticipant = { id: "104", name: "Partecipante", email: "participant-review@example.test" };
const identities = [customer, deliveryCustomer, groupHost, groupParticipant];

const database = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
const target = new URL(database);
if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") throw new Error("Test consentiti solo sul database locale pizzaos_individual_test.");
const schema = `review_request_${randomUUID().replaceAll("-", "")}`;
const admin = new Pool({ connectionString: database, connectionTimeoutMillis: 2000 });
const pools = [0, 1].map(() => new Pool({ connectionString: database, options: `-c search_path=${schema}`, max: 4, connectionTimeoutMillis: 2000 }));
let commerce: Awaited<ReturnType<typeof fixture>>;
let rejectAdmission = false;
let instant = new Date("2030-01-01T12:00:00Z");
const admitted: { storeId: string; id: string; at: string }[] = [];
const admit = async (storeId: string, id: string, at: string) => {
  admitted.push({ storeId, id, at });
  if (rejectAdmission) throw new Error("Admission unavailable");
};
const sender = {
  available: vi.fn<CustomerCampaignSender["available"]>(async () => true),
  send: vi.fn<CustomerCampaignSender["send"]>(async () => "sent"),
  reconcile: vi.fn<CustomerCampaignSender["reconcile"]>(async () => "uncertain")
};
const directory: CustomerDirectory = {
  async authorize(actor, storeId) { if (actor.id !== root.id || storeId !== "store-a") throw Object.assign(new Error("Accesso negato"), { code: "forbidden" }); },
  async customer(id) { return identities.find(person => person.id === id) ?? null; },
  async customers() { return identities; },
  async store() { return { timeZone: "Europe/Rome" }; }
};
const engagement = pools.map(pool => createPostgresEngagementRepository(pool, { superadminEmails: [root.email] }));
const reviews = engagement.map(repository => createReviewRequestService({ repository, directory, sender, admit, now: () => instant }));

async function consent(value: boolean) {
  await engagement[0].transact("preferences", JSON.stringify(["store-a", customer.id]),
    { storeId: "store-a", customerId: customer.id, version: 1, preferences: { email: false, push: false } }, document => { document.preferences.email = value; });
}
beforeAll(async () => {
  await admin.query(`CREATE SCHEMA "${schema}"`);
  await pools[0].query(await readFile(new URL("./schema.sql", import.meta.url), "utf8"));
  await pools[0].query(engagementSchemaSql);
  await pools[0].query("INSERT INTO users(id,name,email) VALUES(101,$1,$2)", [customer.name, customer.email]);
  for (const person of identities.slice(1)) await pools[0].query("INSERT INTO users(id,name,email) VALUES($1,$2,$3)", [Number(person.id), person.name, person.email]);
  const source: OrderingState = { stores: {}, memberships: [{ storeId: "store-a", email: operator.email }], orders: {}, idempotency: {}, events: [], cursor: 0 };
  await pools[0].query("INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,$1)", [JSON.stringify(source)]);
  await pools[0].query(entityOrderingSchemaSql);
  const conversion = await convertOrderingStorage(pools[0], { apply: false, environment: "test" });
  await convertOrderingStorage(pools[0], { apply: true, environment: "test", expectedSourceHash: conversion.sourceHash });
  await activateOrderingEntityStorage(pools[0], { environment: "test", expectedSourceHash: conversion.sourceHash, writersStopped: true });
  commerce = await fixture(createEntityOrderingRepository(pools[0], { beforeCommit: createReviewRequestOrderHook({ admit }) }));
}, 20000);
afterAll(async () => { await Promise.all(pools.map(pool => pool.end())); try { await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); } finally { await admin.end(); } }, 10000);

describe("recensioni: ordine e programmazione atomici PostgreSQL", () => {
  it("configura da un pool e preserva le scritture indipendenti di un altro", async () => {
    expect(await reviews[0].configuration(root, "store-a")).toEqual({ enabled: false, googleReviewUrl: null });
    await reviews[0].saveConfiguration(root, "store-a", { googleReviewUrl: { expected: null, value: "https://g.page/r/initial/review" } });
    await Promise.all([
      reviews[0].saveConfiguration(root, "store-a", { enabled: { expected: false, value: true } }),
      reviews[1].saveConfiguration(root, "store-a", { googleReviewUrl: { expected: "https://g.page/r/initial/review", value: "https://g.page/r/frozen/review" } })
    ]);
    expect(await reviews[1].configuration(root, "store-a")).toEqual({ enabled: true, googleReviewUrl: "https://g.page/r/frozen/review" });
    await expect(reviews[0].saveConfiguration(root, "store-a", { googleReviewUrl: { expected: "https://g.page/r/initial/review", value: "https://g.page/r/stale/review" }, enabled: { expected: true, value: false } })).rejects.toMatchObject({ code: "revision_conflict" });
    expect((await reviews[1].configuration(root, "store-a")).enabled).toBe(true);
  });

  it("rollback dell'ammissione conserva l'ordine pronto e rende innocuo il workflow orfano", async () => {
    await consent(true);
    let order = (await commerce.submit(cart(), "cash", customer)).order;
    for (const action of ["accept", "prepare", "ready"] as const) order = await commerce.service.action(operator, order.id, { action });
    rejectAdmission = true;
    await expect(commerce.service.action(operator, order.id, { action: "complete" })).rejects.toBeDefined();
    rejectAdmission = false;
    expect((await commerce.service.orders(root, "store-a")).find(value => value.id === order.id)?.status).toBe("ready");
    const orphan = admitted.at(-1)!;
    instant = new Date(orphan.at);
    await reviews[1].dispatch(orphan.storeId, orphan.id);
    expect(sender.send).not.toHaveBeenCalled();
    instant = new Date("2030-01-01T12:00:00Z");
    await commerce.service.action(operator, order.id, { action: "complete" });
    expect(admitted.at(-1)?.at).toBe("2030-01-02T09:00:00.000Z");
  }, 20000);

  it("due ordini concorrenti non duplicano la pendente; disattivazione e riavvio conservano link e richiesta", async () => {
    const count = admitted.length;
    const orders = await Promise.all([commerce.submit(cart(), "cash", customer), commerce.submit(cart(), "cash", customer)]);
    await Promise.all(orders.map(value => commerce.complete(value.order)));
    expect(admitted).toHaveLength(count);
    const pending = admitted.at(-1)!;
    await reviews[0].saveConfiguration(root, "store-a", {
      enabled: { expected: true, value: false }, googleReviewUrl: { expected: "https://g.page/r/frozen/review", value: "https://g.page/r/new/review" }
    });
    instant = new Date(pending.at);
    let providerLockFree = false;
    let providerEntered = () => {};
    let releaseProvider = () => {};
    const entered = new Promise<void>(resolve => { providerEntered = resolve; });
    const gate = new Promise<void>(resolve => { releaseProvider = resolve; });
    sender.send.mockImplementationOnce(async () => {
      const connection = await pools[1].connect();
      try {
        await connection.query("BEGIN");
        const result = await connection.query<{ acquired: boolean }>("SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS acquired", [`customer-engagement:review-customer:${JSON.stringify(["store-a", customer.id])}`]);
        providerLockFree = result.rows[0].acquired;
        await connection.query("ROLLBACK");
      } finally { connection.release(); }
      providerEntered();
      await gate;
      return "sent";
    });
    const first = reviews[0].dispatch(pending.storeId, pending.id);
    try {
      await Promise.race([entered, first.then(() => { throw new Error("Il primo dispatcher non ha raggiunto il provider."); })]);
      // The first dispatcher stays inside the provider while the other pool
      // reconciles its uncertain claim; the SMTP request must remain unique.
      await reviews[1].dispatch(pending.storeId, pending.id);
      expect(sender.send).toHaveBeenCalledTimes(1);
    } finally { releaseProvider(); await first; }
    expect(providerLockFree).toBe(true);
    expect(sender.send).toHaveBeenCalledTimes(1);
    expect(sender.send.mock.calls[0][0]).toMatchObject({ channel: "email", customer });
    expect(sender.send.mock.calls[0][0].body).toContain("https://g.page/r/frozen/review");
    expect(sender.send.mock.calls[0][0].body).not.toContain("https://g.page/r/new/review");
    await reviews[1].dispatch(pending.storeId, pending.id);
    expect(sender.send).toHaveBeenCalledTimes(1);
  }, 20000);

  it("il claim verifica il consenso sotto lock e non invia dopo una revoca confermata", async () => {
    await reviews[0].saveConfiguration(root, "store-a", { enabled: { expected: false, value: true } });
    instant = new Date("2030-08-01T12:00:00Z");
    // Trusted notification used with the same persistent repository after cooldown.
    await reviews[0].completed({ orderId: "august-order", storeId: "store-a", customerId: customer.id, customerName: customer.name, storeName: "Sede A", timeZone: "Europe/Rome", completedAt: instant.toISOString() });
    const pending = admitted.at(-1)!;
    await consent(false);
    instant = new Date(pending.at);
    await reviews[1].dispatch(pending.storeId, pending.id);
    expect(sender.send).toHaveBeenCalledTimes(1);
  });

  it("programma la consegna soltanto dopo il completamento canonico del rider assegnato", async () => {
    await engagement[0].transact("preferences", JSON.stringify(["store-a", deliveryCustomer.id]),
      { storeId: "store-a", customerId: deliveryCustomer.id, version: 1, preferences: { email: true, push: false } }, () => undefined);
    const admissionCount = admitted.length;
    const sendCount = sender.send.mock.calls.length;
    const order = (await commerce.submit(cart({ mode: "delivery", address: { text: "Via Test 1", latitude: 45, longitude: 9 } }), "cash", deliveryCustomer)).order;
    expect(admitted).toHaveLength(admissionCount);
    for (const action of ["accept", "prepare", "ready"] as const) await commerce.service.action(operator, order.id, { action });
    expect(admitted).toHaveLength(admissionCount);
    const assigned = await commerce.delivery.inviteRider(operator, "store-a", rider.email, rider.name);
    await commerce.delivery.assign(operator, order.id, assigned.id);
    await commerce.delivery.dispatch(rider, order.id);
    expect(admitted).toHaveLength(admissionCount);
    expect((await commerce.service.orders(root, "store-a")).find(value => value.id === order.id)?.status).toBe("out_for_delivery");
    await commerce.delivery.complete(rider, order.id);
    expect((await commerce.service.orders(root, "store-a")).find(value => value.id === order.id)).toMatchObject({ status: "completed", payment: "cash_paid" });
    expect(admitted).toHaveLength(admissionCount + 1);
    const pending = admitted.at(-1)!;
    expect(pending.at).toBe("2030-01-02T09:00:00.000Z");
    instant = new Date(pending.at);
    await reviews[1].dispatch(pending.storeId, pending.id);
    await reviews[0].dispatch(pending.storeId, pending.id);
    expect(sender.send).toHaveBeenCalledTimes(sendCount + 1);
    expect(sender.send.mock.calls.at(-1)?.[0]).toMatchObject({ channel: "email", customer: deliveryCustomer });
  }, 20000);

  it("l'ordine di gruppo completato invia solo all'organizzatore, escludendo il partecipante finanziatore con consenso", async () => {
    for (const person of [groupHost, groupParticipant]) await engagement[0].transact("preferences", JSON.stringify(["store-a", person.id]),
      { storeId: "store-a", customerId: person.id, version: 1, preferences: { email: true, push: false } }, () => undefined);
    const admissionCount = admitted.length;
    const sendCount = sender.send.mock.calls.length;
    commerce.payments.createStatus = "paid";
    const groups = createGroupOrderingService({ repository: commerce.repository, ordering: commerce.service, payments: commerce.payments, now: commerce.options.now });
    const hostAccess = { actor: groupHost, capability: "review-group-host" };
    const participantAccess = { actor: groupParticipant, capability: "review-group-participant" };
    let group = await groups.create(hostAccess, { storeId: "store-a", lines: cart().lines, idempotencyKey: "review-create-group" });
    group = await groups.join(participantAccess, group.id, { inviteToken: group.inviteToken!, lines: [{ productId: "b", quantity: 1, optionIds: [], notes: "" }], idempotencyKey: "review-join-group" });
    const financed = await groups.payShare(participantAccess, group.id, { revision: group.revision, idempotencyKey: "review-finance-group" });
    expect(financed.payment).toMatchObject({ status: "paid", amountCents: 800 });
    expect(admitted).toHaveLength(admissionCount);
    const fulfillment = { mode: "pickup" as const, slotId: "slot", notes: "" };
    const quote = await groups.quote(hostAccess, group.id, { revision: financed.group.revision, fulfillment });
    const submitted = await groups.checkout(hostAccess, group.id, { revision: quote.revision, fingerprint: quote.quote.fingerprint, fulfillment, phone: "3331234567", method: "cash", idempotencyKey: "review-submit-group" });
    expect(submitted.order).toMatchObject({ customerId: groupHost.id, settlement: { prepaidCents: 800 } });
    expect(admitted).toHaveLength(admissionCount);
    await commerce.complete(submitted.order);
    expect(admitted).toHaveLength(admissionCount + 1);
    const pending = admitted.at(-1)!;
    instant = new Date(pending.at);
    await reviews[1].dispatch(pending.storeId, pending.id);
    expect(sender.send).toHaveBeenCalledTimes(sendCount + 1);
    expect(sender.send.mock.calls.slice(sendCount).map(([input]) => input.customer)).toEqual([groupHost]);
    expect(sender.send.mock.calls.slice(sendCount).some(([input]) => input.customer.id === groupParticipant.id)).toBe(false);
  }, 20000);
});
