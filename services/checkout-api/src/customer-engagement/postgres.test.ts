// @vitest-environment node
import { choose, priorCompletion } from "./preferences.test-fixture";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { IndividualActor } from "@pizzaos/domain";
import type { OrderingState } from "../ordering-contract";
import { activateOrderingEntityStorage, convertOrderingStorage, createEntityOrderingRepository, entityOrderingSchemaSql } from "../entity-ordering-repository";
import { createPostgresCustomerContacts } from "../customer-contact";
import { phoneVerificationSchemaSql } from "../phone-verification";
import { createCustomerProfileService, createPostgresCustomerProfiles, customerProfileSchemaSql } from "../customer-profile";
import { createCustomerCouponGateway } from "./customer-coupons";
import { createCustomerDirectory } from "./directory";
import { createPostgresEngagementRepository, engagementSchemaSql } from "./repository";
import { createCustomerEngagementService } from "./index";
import type { CustomerCampaignSender, CustomerEngagementService, EngagementRepository, EngagementWriteGuard } from "./index";
import { cart, coupon, customer, fixture, otherCustomer, root } from "../promotions/promotions.test-fixture";

const database = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
const target = new URL(database);
if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") throw new Error("Test consentiti solo sul database locale pizzaos_individual_test.");
const schema = `customer_profile_${randomUUID().replaceAll("-", "")}`;
const admin = new Pool({ connectionString: database, connectionTimeoutMillis: 2000 });
const pools = [0, 1].map(() => new Pool({ connectionString: database, options: `-c search_path=${schema}`, max: 4, connectionTimeoutMillis: 2000 }));
const now = () => new Date("2030-01-01T12:00:00Z");
let commerce: Awaited<ReturnType<typeof fixture>>;
function pausedRepository(base: EngagementRepository, shouldPause: (kind: string, guard?: EngagementWriteGuard) => boolean) {
  let enter = () => {}; let resume = () => {}; let paused = false;
  const entered = new Promise<void>(resolve => { enter = resolve; }); const gate = new Promise<void>(resolve => { resume = resolve; });
  const repository: EngagementRepository = { ...base, async transact(kind, id, initial, work, guard) {
    if (!paused && shouldPause(kind, guard)) { paused = true; enter(); await gate; }
    return base.transact(kind, id, initial, work, guard);
  } };
  return { repository, entered, resume };
}
function engagement(repository: EngagementRepository, sender?: CustomerCampaignSender) {
  return createCustomerEngagementService({ repository, profiles: createCustomerProfileService({ repository: createPostgresCustomerProfiles(pools[0], { environment: "test" }), now }), directory: createCustomerDirectory(pools[0], commerce.service),
    sender: sender ?? { available: async () => true, send: async () => "sent", reconcile: async () => "uncertain" },
    admit: async () => {}, coupons: createCustomerCouponGateway({ repository: createEntityOrderingRepository(pools[0]), superadminEmails: [root.email], now }), now });
}
beforeAll(async () => {
  await admin.query(`CREATE SCHEMA "${schema}"`);
  await pools[0].query(await readFile(new URL("../schema.sql", import.meta.url), "utf8"));
  await pools[0].query(customerProfileSchemaSql); await pools[0].query(engagementSchemaSql);
  const source: OrderingState = { stores: {}, memberships: [], orders: {}, idempotency: {}, events: [], cursor: 0 };
  await pools[0].query("INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,$1)", [JSON.stringify(source)]);
  await pools[0].query(entityOrderingSchemaSql);
  await pools[0].query(phoneVerificationSchemaSql);
  const conversion = await convertOrderingStorage(pools[0], { apply: false, environment: "test" });
  await convertOrderingStorage(pools[0], { apply: true, environment: "test", expectedSourceHash: conversion.sourceHash });
  await activateOrderingEntityStorage(pools[0], { environment: "test", expectedSourceHash: conversion.sourceHash, writersStopped: true });
  commerce = await fixture(createEntityOrderingRepository(pools[0]));
}, 20000);
afterAll(async () => { await Promise.all(pools.map(pool => pool.end())); try { await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); } finally { await admin.end(); } }, 10000);

describe("profilo/coupon: persistenza autorevole tra pool distinti", () => {
  it("conserva nome, telefono e dati account tra connessioni, rifiutando conflitti reali", async () => {
    await pools[0].query("INSERT INTO users(id,name,email) VALUES(101,'Alice','alice@example.test')");
    const alice: IndividualActor = { id: "101", name: "Alice", email: "alice@example.test" };
    await pools[0].query("INSERT INTO customer_ordering_contacts(customer_id,phone,verification_status) VALUES($1,$2,'legacy')", [alice.id, "3331111111"]);
    async function proof(phone: string, expected: string) {
      const id = randomUUID();
      await pools[0].query("INSERT INTO phone_verifications(id,customer_id,request_id,phone,expected_phone,channel,status,environment,ip_hash,reserved_cents,created_at,expires_at,resend_at) VALUES($1,$2,$1,$3,$4,'sms','approved','test','fixture',0,now(),now()+interval '10 minutes',now())", [id, alice.id, phone, expected]);
      return id;
    }
    const a = createCustomerProfileService({ repository: createPostgresCustomerProfiles(pools[0], { environment: "test" }), now });
    const b = createCustomerProfileService({ repository: createPostgresCustomerProfiles(pools[1], { environment: "test" }), now });
    const firstProof = await proof("+393332222222", "3331111111");
    await Promise.all([a.save(alice, { name: { expected: "Alice", value: "Alice aggiornata" } }), b.save(alice, { phone: { expected: "3331111111", value: "+393332222222" }, phoneVerificationId: firstProof })]);
    expect(await b.get(alice)).toMatchObject({ name: "Alice aggiornata", phone: "+393332222222" });
    expect(await createPostgresCustomerContacts(pools[1], { environment: "test" }).get(alice.id)).toMatchObject({ phone: "+393332222222", verificationStatus: "verified" });
    expect((await pools[1].query<{ name: string }>("SELECT name FROM users WHERE id=101")).rows[0].name).toBe("Alice aggiornata");
    const secondProof = await proof("+393334444444", "+393332222222");
    await Promise.all([a.save(alice, { name: { expected: "Alice aggiornata", value: "Nome con contatto legacy" } }), createPostgresCustomerContacts(pools[1], { environment: "test" }).save(alice.id, { phone: "+393334444444" }, "+393332222222", secondProof)]);
    expect(await b.get(alice)).toMatchObject({ name: "Nome con contatto legacy", phone: "+393334444444" });
    const results = await Promise.allSettled([a.save(alice, { name: { expected: "Nome con contatto legacy", value: "Prima" } }), b.save(alice, { name: { expected: "Nome con contatto legacy", value: "Seconda" } })]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect((await pools[1].query("SELECT revision FROM realtime_revisions WHERE scope_kind='customer' AND scope_id='101' AND topic='access'")).rows[0]).toBeTruthy();
    const profileProof = await proof("+393335555555", "+393334444444");
    const contactProof = await proof("+393336666666", "+393334444444");
    const phoneResults = await Promise.allSettled([a.save(alice, { phone: { expected: "+393334444444", value: "+393335555555" }, phoneVerificationId: profileProof }), createPostgresCustomerContacts(pools[1], { environment: "test" }).save(alice.id, { phone: "+393336666666" }, "+393334444444", contactProof)]);
    expect(phoneResults.filter(result => result.status === "fulfilled")).toHaveLength(1);
    const conflict = phoneResults.find(result => result.status === "rejected");
    expect(conflict?.status === "rejected" ? conflict.reason : null).toMatchObject({ code: "revision_conflict" });
    const actualPhone = (await b.get(alice)).phone;
    expect(await createPostgresCustomerContacts(pools[1], { environment: "test" }).save(alice.id, { phone: actualPhone }, "+393334444444")).toMatchObject({ phone: actualPhone, verificationStatus: "verified" });
  });
  it("persiste il coupon assegnato nuovo sotto lock configurazione e non lo rende spendibile da altri", async () => {
    const repository = createEntityOrderingRepository(pools[0]); const f = commerce;
    const template = await f.promotions.saveCoupon(root, "store-a", coupon());
    const a = createCustomerCouponGateway({ repository, superadminEmails: [root.email], now });
    const b = createCustomerCouponGateway({ repository: createEntityOrderingRepository(pools[1]), superadminEmails: [root.email], now });
    await Promise.all([a.assign(root, "store-a", template.id, customer.id, "same-assignment"), b.assign(root, "store-a", template.id, customer.id, "same-assignment")]);
    const assigned = await b.list(customer, "store-a"); expect(assigned).toHaveLength(1); expect(assigned[0]).toMatchObject({ personal: true, available: true });
    expect(await b.list(otherCustomer, "store-a")).toHaveLength(0);
    const snapshot = await f.promotions.configuration(root, "store-a"); expect(snapshot.coupons).toHaveLength(2);
    const chosen = cart({ benefits: { couponCodes: [assigned[0].code], redeemReward: false } });
    expect((await f.service.quote(chosen, customer)).promotions?.coupons[0]?.id).toBe(assigned[0].id);
    await expect(f.service.quote(chosen, otherCustomer)).rejects.toMatchObject({ code: "coupon_unavailable" });
    const published = await f.promotions.saveCoupon(root, "store-a", coupon({ code: "PUBLIC", public: true }));
    expect((await b.list(otherCustomer, "store-a")).map(item => item.id)).toEqual([published.id]);
  });
  it("persiste preferenze per cliente/sede e directory filtra account non collegati", async () => {
    const first = createPostgresEngagementRepository(pools[0]); const second = createPostgresEngagementRepository(pools[1]);
    const alice = { id: "101", name: "Alice", email: "alice@example.test" };
    expect(await engagement(first).preferences(alice, "store-a")).toMatchObject({ eligible: false });
    await expect(choose(engagement(first), alice, "store-a", { email: { expected: false, value: true } })).rejects.toMatchObject({ code: "forbidden" });
    await priorCompletion(pools[0], alice.id, "store-a");
    await choose(engagement(first), alice, "store-a", { email: { expected: false, value: true } });
    expect(await second.read("preferences", JSON.stringify(["store-a", "101"]), {})).toMatchObject({ customerId: "101", preferences: { email: true, push: false } });
    const directory = createCustomerDirectory(pools[1], commerce.service);
    expect((await directory.customers("store-a")).map(actor => actor.id)).toContain("101");
    expect((await directory.customers("store-b")).map(actor => actor.id)).not.toContain("101");
  });
  it("recupera campagna e outbox dopo restart senza duplicare creazione, invio o destinatario incerto", async () => {
    await pools[0].query("INSERT INTO users(id,name,email) VALUES(102,'Bob','bob@example.test')");
    const bob: IndividualActor = { id: "102", name: "Bob", email: "bob@example.test" };
    const directory = createCustomerDirectory(pools[0], commerce.service);
    const sender = { available: vi.fn(async () => true), send: vi.fn(async () => "uncertain" as const), reconcile: vi.fn(async () => "sent" as const) };
    const admit = vi.fn(async () => undefined);
    const options = { profiles: createCustomerProfileService({ repository: createPostgresCustomerProfiles(pools[0], { environment: "test" }), now }), directory, sender, admit, coupons: createCustomerCouponGateway({ repository: createEntityOrderingRepository(pools[0]), superadminEmails: [root.email], now }), now };
    const a = createCustomerEngagementService({ ...options, repository: createPostgresEngagementRepository(pools[0], { superadminEmails: [root.email] }) });
    const b = createCustomerEngagementService({ ...options, repository: createPostgresEngagementRepository(pools[1], { superadminEmails: [root.email] }) });
    await priorCompletion(pools[0], bob.id, "store-a");
    await choose(a, bob, "store-a", { email: { expected: false, value: true } });
    const input = { requestId: "create-stable", title: "Offerta scelta dal gestore", body: "Contenuto scelto dal gestore", customerIds: [bob.id], couponId: null, scheduledAt: null };
    const first = await a.saveCampaign(root, "store-a", input);
    expect((await b.saveCampaign(root, "store-a", input)).id).toBe(first.id);
    await expect(b.saveCampaign(root, "store-a", { ...input, title: "Contenuto diverso" })).rejects.toMatchObject({ code: "revision_conflict" });
    await a.send(root, "store-a", first.id, first.revision, "send-stable");
    await b.send(root, "store-a", first.id, first.revision, "send-stable"); expect(admit).toHaveBeenCalledTimes(1);
    await b.dispatch("store-a", first.id);
    expect((await a.preview(root, "store-a", first.id))[0]).toMatchObject({ status: "uncertain", channel: "email" });
    await a.reconcile(root, "store-a", first.id);
    expect((await b.preview(root, "store-a", first.id))[0]).toMatchObject({ status: "sent" });
    await b.dispatch("store-a", first.id); expect(sender.send).toHaveBeenCalledTimes(1);
    expect(sender.reconcile).toHaveBeenCalledTimes(1);
  });
  it("ricontrolla consenso e ruolo durante la correzione e mantiene la prova dopo la revoca", async () => {
    const alice = { id: "101", name: "Alice", email: "alice@example.test" };
    const staff = { id: "105", name: "Staff", email: "profile-staff@example.test" };
    const base = createPostgresEngagementRepository(pools[0], { superadminEmails: [root.email] });
    const other = engagement(createPostgresEngagementRepository(pools[1], { superadminEmails: [root.email] }));
    const birthday = { consent: true as const, dayMonth: "29/02" };
    const change = { revision: 2, expected: "29/02", value: "01/03" };
    await choose(other, alice, "store-a", { birthday: { expected: null, value: birthday } });
    await commerce.service.invite(root, "store-a", staff.email);
    const paused = pausedRepository(base, kind => kind === "preferences");
    const pending = engagement(paused.repository).correctBirthDate(staff, "store-a", alice.id, change);
    await paused.entered;
    await createEntityOrderingRepository(pools[1]).transact(state => { state.memberships = state.memberships.filter(item => item.storeId !== "store-a" || item.email !== staff.email); }, { kind: "store", operation: "invite", storeId: "store-a", actorId: root.id, actorEmail: root.email });
    paused.resume(); await expect(pending).rejects.toMatchObject({ code: "forbidden" });
    expect(await other.correctBirthDate(root, "store-a", alice.id, change)).toMatchObject({ birthDate: "01/03" });
    const revoked = pausedRepository(base, kind => kind === "preferences");
    const attempted = engagement(revoked.repository).correctBirthDate(root, "store-a", alice.id, { revision: 3, expected: "01/03", value: "02/03" });
    await revoked.entered;
    await choose(other, alice, "store-a", { birthday: { expected: { ...birthday, dayMonth: "01/03" }, value: null } });
    revoked.resume(); await expect(attempted).rejects.toMatchObject({ code: "forbidden" });
    const proof = await base.read("preferences", JSON.stringify(["store-a", alice.id]), {});
    expect(proof).toMatchObject({ preferences: { birthday: null }, history: [
      { actorId: alice.id, version: 1, changes: { email: true } }, { actorId: alice.id, changes: { birthday: true } },
      { actorId: root.id, changes: { birthday: true } }, { actorId: alice.id, changes: { birthday: false } }
    ] });
    expect(JSON.stringify(proof)).not.toContain("29/02");
  });
  it("revoca concorrente ferma bozza, conferma invio, compleanno e riconciliazione prima del commit", async () => {
    const staff: IndividualActor = { id: "guard-staff", email: "campaign-guard@example.test", name: "Staff" };
    const base = createPostgresEngagementRepository(pools[0], { superadminEmails: [root.email] }); const normal = engagement(base);
    const draft = await normal.saveCampaign(root, "store-a", { requestId: "guard-draft", title: "Campagna da confermare", body: "Contenuto scelto dal gestore", customerIds: null, couponId: null, scheduledAt: null });
    const commands: ((service: CustomerEngagementService) => Promise<unknown>)[] = [
      service => service.saveCampaign(staff, "store-a", { requestId: "revoked-create", title: "Bozza da non salvare", body: "Contenuto scelto dal gestore", customerIds: null, couponId: null, scheduledAt: null }),
      service => service.send(staff, "store-a", draft.id, draft.revision, "revoked-send"),
      async service => service.saveBirthday(staff, "store-a", { ...(await normal.birthday(root, "store-a")), title: "Configurazione da non salvare" }),
      service => service.reconcile(staff, "store-a", draft.id)
    ];
    for (const command of commands) {
      await commerce.service.invite(root, "store-a", staff.email);
      const paused = pausedRepository(base, (_kind, guard) => guard?.operator?.id === staff.id); const service = engagement(paused.repository);
      const pending = command(service); await paused.entered;
      await createEntityOrderingRepository(pools[1]).transact(state => { state.memberships = state.memberships.filter(item => item.storeId !== "store-a" || item.email !== staff.email); }, { kind: "store", operation: "invite", storeId: "store-a", actorId: root.id, actorEmail: root.email });
      paused.resume(); await expect(pending).rejects.toMatchObject({ code: "forbidden" });
    }
    expect((await normal.campaigns(root, "store-a")).some(campaign => campaign.title === "Bozza da non salvare")).toBe(false);
    expect((await normal.campaigns(root, "store-a")).find(campaign => campaign.id === draft.id)?.status).toBe("draft");
    expect((await normal.birthday(root, "store-a")).title).not.toBe("Configurazione da non salvare");
  });
  it("revoca del canale prima del claim impedisce l'invio senza usare la vecchia lettura", async () => {
    const bob: IndividualActor = { id: "102", name: "Bob", email: "bob@example.test" };
    const base = createPostgresEngagementRepository(pools[0], { superadminEmails: [root.email] }); const normal = engagement(base);
    await choose(normal, bob, "store-a", { email: { expected: false, value: true } });
    const draft = await normal.saveCampaign(root, "store-a", { requestId: "revoke-consent", title: "Campagna consenso", body: "Contenuto scelto dal gestore", customerIds: [bob.id], couponId: null, scheduledAt: null });
    await normal.send(root, "store-a", draft.id, draft.revision, "consent-send");
    const paused = pausedRepository(base, (_kind, guard) => guard?.customerId === bob.id && guard.channel === "email");
    const sender: CustomerCampaignSender = { available: async () => true, send: vi.fn(async () => "sent" as const), reconcile: async () => "uncertain" };
    const worker = engagement(paused.repository, sender); const pending = worker.dispatch("store-a", draft.id); await paused.entered;
    await choose(engagement(createPostgresEngagementRepository(pools[1], { superadminEmails: [root.email] })), bob, "store-a", { email: { expected: true, value: false } });
    paused.resume(); await pending;
    expect(sender.send).not.toHaveBeenCalled(); expect((await normal.preview(root, "store-a", draft.id))[0]?.status).toBe("skipped");
  });
  it("revoca dopo claim non blocca il provider e conserva l'esito dell'invio già ammesso", async () => {
    const bob: IndividualActor = { id: "102", name: "Bob", email: "bob@example.test" };
    const base = createPostgresEngagementRepository(pools[0], { superadminEmails: [root.email] }); const normal = engagement(base);
    await choose(normal, bob, "store-a", { email: { expected: false, value: true } });
    const draft = await normal.saveCampaign(root, "store-a", { requestId: "admitted-consent", title: "Campagna ammessa", body: "Contenuto scelto dal gestore", customerIds: [bob.id], couponId: null, scheduledAt: null });
    await normal.send(root, "store-a", draft.id, draft.revision, "admitted-send");
    let enter = () => {}; let resume = () => {}; const entered = new Promise<void>(resolve => { enter = resolve; }); const gate = new Promise<void>(resolve => { resume = resolve; });
    const sender: CustomerCampaignSender = { available: async () => true, send: vi.fn(async () => { enter(); await gate; return "sent" as const; }), reconcile: async () => "uncertain" };
    const pending = engagement(base, sender).dispatch("store-a", draft.id); await entered;
    await choose(engagement(createPostgresEngagementRepository(pools[1], { superadminEmails: [root.email] })), bob, "store-a", { email: { expected: true, value: false } });
    resume(); await pending;
    expect(sender.send).toHaveBeenCalledTimes(1); expect((await normal.preview(root, "store-a", draft.id))[0]?.status).toBe("sent");
  });
});
