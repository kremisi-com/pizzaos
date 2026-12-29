// @vitest-environment node
// Independent acceptance tests based on approved requirements and public contracts.
import { choose } from "./customer-engagement/preferences.test-fixture";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { OrderingRepository, OrderingState } from "./ordering-contract";
import { activateOrderingEntityStorage, convertOrderingStorage, createEntityOrderingRepository, entityOrderingSchemaSql } from "./entity-ordering-repository";
import { createCustomerEngagementService, createCustomerCouponGateway, createPostgresEngagementRepository, createReviewRequestOrderHook, engagementSchemaSql } from "./customer-engagement";
import type { CustomerCampaignSender, CustomerEngagementService } from "./customer-engagement";
import { createCustomerProfileService, createMemoryCustomerProfiles } from "./customer-profile";
import { coupon, customer as fixtureCustomer, fixture, operator, otherCustomer, root } from "./promotions/promotions.test-fixture";

const customer = { ...fixtureCustomer, id: "101" };
const database = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
const target = new URL(database);
if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") throw new Error("Test consentiti solo sul database locale pizzaos_individual_test.");
const schema = `marketing_automations_${randomUUID().replaceAll("-", "")}`;
const admin = new Pool({ connectionString: database, connectionTimeoutMillis: 2000 });
const pools = [0, 1].map(() => new Pool({ connectionString: database, options: `-c search_path=${schema}`, max: 4, connectionTimeoutMillis: 2000 }));
let commerce: Awaited<ReturnType<typeof fixture>>;
let instant = new Date("2030-01-31T09:00:00Z");
const now = () => instant;
const repositories = pools.map(pool => createEntityOrderingRepository(pool, { beforeCommit: createReviewRequestOrderHook({ admit: async () => undefined }) }));
const gateways = repositories.map(repository => createCustomerCouponGateway({ repository, superadminEmails: [root.email], now }));
const sender = {
  available: vi.fn<CustomerCampaignSender["available"]>(async () => true),
  send: vi.fn<CustomerCampaignSender["send"]>(async () => "sent"),
  reconcile: vi.fn<CustomerCampaignSender["reconcile"]>(async () => "uncertain")
};
let services: CustomerEngagementService[];
let templateId: string;
let completedId: string;
beforeAll(async () => {
  await admin.query(`CREATE SCHEMA "${schema}"`);
  await pools[0].query(await readFile(new URL("./schema.sql", import.meta.url), "utf8"));
  await pools[0].query(engagementSchemaSql);
  await pools[0].query("INSERT INTO users(id,name,email) VALUES($1,$2,$3)", [customer.id, customer.name, customer.email]);
  const source: OrderingState = { stores: {}, memberships: [{ storeId: "store-a", email: operator.email }], orders: {}, idempotency: {}, events: [], cursor: 0 };
  await pools[0].query("INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,$1)", [JSON.stringify(source)]);
  await pools[0].query(entityOrderingSchemaSql);
  const conversion = await convertOrderingStorage(pools[0], { apply: false, environment: "test" });
  await convertOrderingStorage(pools[0], { apply: true, environment: "test", expectedSourceHash: conversion.sourceHash });
  await activateOrderingEntityStorage(pools[0], { environment: "test", expectedSourceHash: conversion.sourceHash, writersStopped: true });
  commerce = await fixture(repositories[0]);
  templateId = (await commerce.promotions.saveCoupon(root, "store-a", coupon({ code: "MODELLO-PRIVATO", public: false, globalLimit: 1, perCustomerLimit: 7 }))).id;
  completedId = (await commerce.complete((await commerce.submit(undefined, "cash", customer)).order)).id;
  services = pools.map((pool, index) => createCustomerEngagementService({
    repository: createPostgresEngagementRepository(pool, { superadminEmails: [root.email] }),
    profiles: createCustomerProfileService({ repository: createMemoryCustomerProfiles() }),
    directory: {
      authorize: async actor => { if (actor.id !== root.id) throw Object.assign(new Error("Non autorizzato"), { code: "forbidden" }); },
      customers: async () => [customer], customer: async id => id === customer.id ? customer : null,
      store: async () => ({ timeZone: "Europe/Rome" })
    },
    coupons: gateways[index], sender, admit: async () => undefined, now
  }));
  await choose(services[0], customer, "store-a", { profiling: { expected: false, value: true }, email: { expected: false, value: true } });
}, 60000);
afterAll(async () => {
  await Promise.all(pools.map(pool => pool.end()));
  try { await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); } finally { await admin.end(); }
}, 10000);

describe("automazioni marketing: atomicità PostgreSQL indipendente", () => {
  it("due worker e due pool assegnano un solo beneficio allo storico completato e inviano una sola volta", async () => {
    instant = new Date("2030-01-31T08:00:00Z");
    await services[0].saveAutomation(root, "store-a", {
      inactivityEnabled: { expected: false, value: true }, inactivityCouponId: { expected: null, value: templateId },
      inactivityTitle: { expected: "", value: "Torna a trovarci" }, inactivityBody: { expected: "", value: "Un vantaggio sul prossimo ordine." }
    });
    const revision = async () => Number((await pools[1].query<{ revision: string }>("SELECT COALESCE(SUM(revision),0)::text AS revision FROM realtime_revisions WHERE scope_id=$1", ["store-a"])).rows[0].revision);
    const beforePending = await revision();
    await Promise.all(services.map(service => service.runInactivity("store-a")));
    expect(sender.send).not.toHaveBeenCalled();
    expect(await services[1].automationDeliveries(root, "store-a")).toContainEqual(expect.objectContaining({ type: "inactivity", status: "pending" }));
    expect(await revision()).toBeGreaterThan(beforePending);
    instant = new Date("2030-01-31T09:00:00Z");
    await Promise.all(services.map(service => service.runInactivity("store-a")));
    expect(await gateways[1].list(customer, "store-a")).toHaveLength(1);
    expect(sender.send).toHaveBeenCalledTimes(1);
    expect((await services[1].automationDeliveries(root, "store-a")).filter(item => item.type === "inactivity")).toEqual([
      expect.objectContaining({ customerId: customer.id, status: "sent" })
    ]);
  });

  it("assegnazione concorrente e retry dopo risposta persa recuperano stesso codice e scadenza senza limiti condivisi del modello", async () => {
    const input = { storeId: "store-a", customerId: customer.id, couponId: templateId, requestId: "response-lost", validityDays: 14, channel: "email" as const };
    const results = await Promise.all(gateways.map(gateway => gateway.assignAutomatic!(input)));
    expect(results[0]).toMatchObject({ personal: true, available: true });
    expect(results[1]).toEqual(results[0]);
    // The caller lost the response after commit and restarts the following day.
    instant = new Date("2030-02-01T09:00:00Z");
    const replay = await gateways[1].assignAutomatic!({ ...input, validityDays: 30 });
    expect(replay).toEqual(results[0]);
    expect(await gateways[1].list(otherCustomer, "store-a")).toEqual([]);
    const assigned = (await commerce.promotions.configuration(root, "store-a")).coupons.find(item => item.id === replay?.id);
    expect(assigned).toMatchObject({ globalLimit: 1, perCustomerLimit: 1 });
  });

  it("completamento concorrente prima del claim invalida il riferimento storico senza generare coupon", async () => {
    const before = await gateways[0].list(customer, "store-a");
    const order = await commerce.submit(undefined, "cash", customer); commerce.advance(1000);
    let enter = () => {}; let resume = () => {};
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const gate = new Promise<void>(resolve => { resume = resolve; });
    const paused: OrderingRepository = { ...repositories[1], async transact(work, plan) { enter(); await gate; return repositories[1].transact(work, plan); } };
    const gateway = createCustomerCouponGateway({ repository: paused, superadminEmails: [root.email], now });
    const claim = gateway.assignAutomatic!({ storeId: "store-a", customerId: customer.id, couponId: templateId, requestId: "stale-completion", validityDays: 14, expectedLastCompletedOrderId: completedId, channel: "email" });
    const rejected = expect(claim).rejects.toMatchObject({ code: "revision_conflict" });
    try { await entered; await commerce.complete(order.order); } finally { resume(); }
    await rejected;
    expect(await gateways[1].list(customer, "store-a")).toEqual(before);
  });

  it("revoca confermata prima del claim impedisce assegnazione e invio", async () => {
    await choose(services[0], customer, "store-a", { email: { expected: true, value: false } });
    const before = await gateways[0].list(customer, "store-a");
    const sends = sender.send.mock.calls.length;
    instant = new Date("2030-02-02T09:00:00Z");
    await Promise.all(services.map(service => service.runInactivity("store-a")));
    expect(sender.send).toHaveBeenCalledTimes(sends);
    expect(await gateways[1].list(customer, "store-a")).toEqual(before);
    await expect(gateways[1].assignAutomatic!({ storeId: "store-a", customerId: customer.id, couponId: templateId, requestId: "revoked-direct-assignment", validityDays: 14, channel: "email" })).rejects.toBeDefined();
    expect(await gateways[0].list(customer, "store-a")).toEqual(before);
  });

  it("provider fuori lock: una revoca su altro pool completa mentre l'invio già ammesso attende", async () => {
    await choose(services[0], customer, "store-a", { email: { expected: false, value: true } });
    let enter = () => {}; let resume = () => {};
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const gate = new Promise<void>(resolve => { resume = resolve; });
    sender.send.mockImplementationOnce(async () => { enter(); await gate; return "sent"; });
    const work = services[0].runInactivity("store-a");
    try {
      await Promise.race([entered, work.then(() => { throw new Error("Nessun invio ammesso per il nuovo periodo."); })]);
      await choose(services[1], customer, "store-a", { email: { expected: true, value: false } });
      await services[1].runInactivity("store-a");
    } finally { resume(); await work; }
    expect((await services[1].automationDeliveries(root, "store-a")).filter(item => item.type === "inactivity" && item.status === "sent")).toHaveLength(2);
  }, 10000);
});
