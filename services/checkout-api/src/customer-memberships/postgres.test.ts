// @vitest-environment node
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterAll, describe, expect, it } from "vitest";
import type { CustomerPlanInput, IndividualCheckout } from "@pizzaos/domain";
import { activateOrderingEntityStorage, convertOrderingStorage, createEntityOrderingRepository, entityOrderingSchemaSql } from "../entity-ordering-repository";
import { createPromotionsOrderingServices } from "../promotions";
import { cart, customer, operator, otherCustomer, root, store, TestPayments } from "../promotions/promotions.test-fixture";
import { createGroupOrderingService } from "../group/group-service";
import type { OrderingState } from "../ordering-contract";
import { createCustomerMembershipService, type MembershipProvider } from "./index";

const databaseUrl = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
const target = new URL(databaseUrl);
if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") throw new Error("Test piani consentiti solo sul database locale pizzaos_individual_test.");
const admin = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 2000 });
const fixtures: { schema: string; pools: Pool[] }[] = [];
const offer: CustomerPlanInput = { name: "Offerta configurata", priceCents: 1500, months: 1, recurring: false, kind: "percent", value: 1000, productIds: [], orderLimit: 1 };
const now = () => new Date("2030-01-01T12:00:00Z");
const provider: MembershipProvider = {
  create: async input => ({ reference: `paid:${input.membershipId}`, status: "active", startsAt: "2030-01-01T11:00:00Z", endsAt: "2030-02-01T11:00:00Z", cancelAtPeriodEnd: true }),
  read: async reference => ({ reference, status: "active", startsAt: "2030-01-01T11:00:00Z", endsAt: "2030-02-01T11:00:00Z", cancelAtPeriodEnd: true }),
  cancel: async reference => ({ reference, status: "active", startsAt: "2030-01-01T11:00:00Z", endsAt: "2030-02-01T11:00:00Z", cancelAtPeriodEnd: true }),
  refund: async reference => ({ reference, status: "refunded", startsAt: "2030-01-01T11:00:00Z", endsAt: "2030-02-01T11:00:00Z", cancelAtPeriodEnd: true })
};
async function setup() {
  const schema = `membership_${randomUUID().replaceAll("-", "")}`;
  const pools = [0, 1].map(() => new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}`, max: 4, connectionTimeoutMillis: 2000 }));
  fixtures.push({ schema, pools });
  expect((await admin.query<{ database: string }>("SELECT current_database() AS database")).rows[0].database).toBe("pizzaos_individual_test");
  await admin.query(`CREATE SCHEMA "${schema}"`); await pools[0].query(await readFile(new URL("../schema.sql", import.meta.url), "utf8"));
  const source: OrderingState = { stores: { "store-a": store() }, memberships: [{ storeId: "store-a", email: operator.email }], orders: {}, idempotency: {}, events: [], cursor: 0 };
  await pools[0].query("INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,$1)", [JSON.stringify(source)]); await pools[0].query(entityOrderingSchemaSql);
  const preview = await convertOrderingStorage(pools[0], { environment: "test", apply: false });
  await convertOrderingStorage(pools[0], { environment: "test", apply: true, expectedSourceHash: preview.sourceHash });
  await activateOrderingEntityStorage(pools[0], { environment: "test", expectedSourceHash: preview.sourceHash, writersStopped: true });
  const payments = new TestPayments();
  const runtimes = pools.map(pool => {
    const operational = createPromotionsOrderingServices({ repository: createEntityOrderingRepository(pool), payments, superadminEmails: [root.email], now });
    return { ...operational, payments, memberships: createCustomerMembershipService({ repository: operational.repository, provider, superadminEmails: [root.email], now }) };
  });
  const draft = await runtimes[0].memberships.savePlan(operator, "store-a", offer);
  const plan = await runtimes[0].memberships.publish(operator, "store-a", draft.id, draft.revision);
  return { a: runtimes[0], b: runtimes[1], plan, pools };
}
afterAll(async () => {
  for (const fixture of fixtures) { await Promise.all(fixture.pools.map(pool => pool.end())); await admin.query(`DROP SCHEMA IF EXISTS "${fixture.schema}" CASCADE`); }
  await admin.end();
}, 10000);
describe("piani nel writer canonico PostgreSQL, due pool indipendenti", () => {
  it("verifica registrazione e identità prima di creare il pagamento", async () => {
    const { pools, plan } = await setup();
    const db = pools[0];
    const service = createCustomerMembershipService({ repository: createEntityOrderingRepository(db),
      requireRegisteredCustomer: true, provider, superadminEmails: [root.email], now });
    const user = { ...customer, id: "123" };
    const buy = () => service.purchase(user, "store-a", plan.id, "purchase");
    await db.query("INSERT INTO users (id,email) VALUES (123,$1)", [user.email]);
    await expect(buy()).rejects.toMatchObject({ code: "documents_required" });
    await db.query("UPDATE users SET adult_declared_at=now(),customer_registration_started=true WHERE id=123");
    await expect(buy()).rejects.toMatchObject({ code: "documents_required" });
    await db.query("DELETE FROM users WHERE id=123");
    await expect(buy()).rejects.toMatchObject({ code: "unauthorized" });
    await db.query("INSERT INTO users (id,email,customer_registration_started,adult_declared_at) VALUES (123,$1,true,now())", [user.email]);
    await db.query("INSERT INTO customer_document_evidence(user_id,action,version) VALUES(123,'terms_accepted','1')");
    await expect(buy()).rejects.toMatchObject({ code: "documents_required" });
    await db.query("INSERT INTO customer_document_evidence(user_id,action,version) VALUES(123,'privacy_read','1')");
    expect((await buy()).membership.status).toBe("active");
  });
  it("serializza la conferma del recesso tra pool e conserva la ricevuta nel riacquisto", async () => {
    const f = await setup();
    const { membership } = await f.a.memberships.purchase(customer, "store-a", f.plan.id, "purchase");
    const command = { expectedActorId: customer.id, name: customer.name, channel: "profile", confirm: true } as const;
    expect(await f.b.memberships.withdrawalStores(customer)).toEqual(["store-a"]);
    expect(await f.b.memberships.withdrawalStores(otherCustomer)).toEqual([]);
    const receipts = await Promise.all([f.a, f.b].map(({ memberships }) =>
      memberships.withdraw(customer, "store-a", membership.id, command)));
    expect(receipts[0]).toEqual(receipts[1]);
    expect(await f.b.memberships.withdrawalNotices(operator, "store-a")).toEqual([{ ...receipts[0], customerId: customer.id }]);
    await f.b.memberships.refund(operator, "store-a", membership.id, "refund-first");
    await f.a.memberships.purchase(customer, "store-a", f.plan.id, "purchase-second");
    expect((await f.b.memberships.withdrawals(customer, "store-a")).contracts.map(item => item.receipt)).toEqual([null, receipts[0]]);
  });
  it("persiste il piano e serializza l'ultimo utilizzo nella transazione dell'ordine", async () => {
    const f = await setup(); await f.a.memberships.purchase(customer, "store-a", f.plan.id, "purchase");
    expect((await f.b.memberships.current(customer, "store-a"))?.status).toBe("active");
    const firstQuote = await f.a.service.quote(cart(), customer); const secondQuote = await f.b.service.quote(cart(), customer);
    expect(firstQuote.subtotalCents).toBe(1800); expect(secondQuote.subtotalCents).toBe(1800);
    const input = (fingerprint: string, key: string): IndividualCheckout => ({ cart: cart(), fingerprint, phone: "3331234567", method: "cash", idempotencyKey: key });
    const results = await Promise.allSettled([f.a.service.checkout(customer, input(firstQuote.fingerprint, "checkout-a")), f.b.service.checkout(customer, input(secondQuote.fingerprint, "checkout-b"))]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect((await f.b.memberships.current(customer, "store-a"))).toMatchObject({ usedOrders: 1, heldOrders: 0 });
    const winner = results.find(result => result.status === "fulfilled"); if (!winner || winner.status !== "fulfilled") throw new Error("Nessun ordine");
    await f.b.service.action(customer, winner.value.order.id, { action: "cancel" });
    expect((await f.a.memberships.current(customer, "store-a"))).toMatchObject({ usedOrders: 0, heldOrders: 0 });
    expect((await f.a.service.quote(cart(), customer)).subtotalCents).toBe(1800);
  });
  it("impedisce due acquisti concorrenti e conserva condizioni pubblicate e acquistate", async () => {
    const f = await setup();
    const results = await Promise.allSettled([f.a.memberships.purchase(customer, "store-a", f.plan.id, "purchase-a"), f.b.memberships.purchase(customer, "store-a", f.plan.id, "purchase-b")]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    const edited = await f.a.memberships.savePlan(operator, "store-a", { ...offer, id: f.plan.id, revision: f.plan.revision, priceCents: 2500, value: 2000 });
    expect((await f.b.memberships.plans(customer, "store-a"))[0].priceCents).toBe(1500);
    await f.a.memberships.publish(operator, "store-a", edited.id, edited.revision);
    expect((await f.b.memberships.plans(customer, "store-a"))[0].priceCents).toBe(2500);
    expect((await f.b.memberships.current(customer, "store-a"))?.plan.priceCents).toBe(1500);
  });
  it("il piano del creatore sconta soltanto il residuo gruppo e persiste l'ultimo utilizzo dopo restart", async () => {
    const f = await setup(); await f.a.memberships.purchase(customer, "store-a", f.plan.id, "purchase-group-plan");
    f.a.payments.createStatus = "paid";
    const first = createGroupOrderingService({ repository: f.a.repository, ordering: f.a.service, payments: f.a.payments, now });
    const second = createGroupOrderingService({ repository: f.b.repository, ordering: f.b.service, payments: f.b.payments, now });
    const host = { actor: customer, capability: "pg-host-capability" }; const guest = { actor: otherCustomer, capability: "pg-guest-capability" };
    let group = await first.create(host, { storeId: "store-a", lines: cart().lines, idempotencyKey: "create-membership-group" });
    group = await first.join(guest, group.id, { inviteToken: group.inviteToken!, lines: [{ productId: "b", quantity: 1, optionIds: [], notes: "" }] });
    const paid = await first.payShare(guest, group.id, { revision: group.revision, idempotencyKey: "prepay-guest" });
    expect(paid.payment).toMatchObject({ amountCents: 800, status: "paid" });
    const fulfillment = { mode: "pickup" as const, slotId: "slot", notes: "" };
    const quote = await second.quote(host, group.id, { revision: paid.group.revision, fulfillment });
    expect(quote).toMatchObject({ prepaidCents: 800, remainingCents: 1800, quote: { subtotalCents: 2600, promotions: { membership: { discountCents: 200 }, lines: [{ netCents: 1800 }, { grossCents: 800, discountCents: 0, netCents: 800 }] } } });
    const sent = await second.checkout(host, group.id, { revision: quote.revision, fingerprint: quote.quote.fingerprint, fulfillment, phone: "3331234567", method: "cash", idempotencyKey: "submit-membership-group" });
    expect(sent.order).toMatchObject({ quote: { subtotalCents: 2600 }, settlement: { prepaidCents: 800, remainingCents: 1800 } });
    const restarted = createCustomerMembershipService({ repository: createEntityOrderingRepository(f.pools[0]), provider, superadminEmails: [root.email], now });
    expect(await restarted.current(customer, "store-a")).toMatchObject({ usedOrders: 1, heldOrders: 0 });
    const next = await f.a.service.quote(cart(), customer);
    expect(next.subtotalCents).toBe(2000); expect(next.promotions?.membership).toBeUndefined();
  });
});
