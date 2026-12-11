// @vitest-environment node
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPlatformIntegrations, platformIntegrationSchemaSql } from "../platform-integrations/index.js";
import { createPhoneVerificationService, phoneVerificationSchemaSql } from "./index.js";
import { createPostgresCustomerContacts } from "../customer-contact.js";
import { createCustomerProfileService, createPostgresCustomerProfiles } from "../customer-profile";
import { databaseSchemaSql } from "../database-schema/schema.js";

const databaseUrl = process.env.CHECKOUT_ACCEPTANCE_DATABASE_URL;
const admin = { id: "acceptance-admin", name: "Amministratore", email: "admin@example.test" };
const actor = { id: "acceptance-customer", name: "Cliente", email: "customer@example.test" };
const other = { id: "acceptance-other", name: "Altro cliente", email: "other@example.test" };
const baseline = "+393331111111";
const candidate = "+393332222222";
const secondCandidate = "+393333333333";
const defaults = { mode: "disabled" as const, testRecipients: [], monthlyBudgetCents: 0, messageCostCents: 0, maxDailyAttempts: 0 };

describe.skipIf(!databaseUrl)("phone verification public contract (isolated PostgreSQL)", () => {
  let pool: Pool;
  let control: Pool;
  let schema: string;
  let now: Date;
  let integrations: ReturnType<typeof createPlatformIntegrations>;
  let service: ReturnType<typeof createPhoneVerificationService>;
  let whatsappCode: string;
  let provider: { start: ReturnType<typeof vi.fn<(phone: string, channel: "sms" | "whatsapp") => Promise<{ id: string }>>>; check: ReturnType<typeof vi.fn<(id: string, code: string) => Promise<boolean>>> };

  const input = (overrides = {}) => ({ requestId: randomUUID(), phone: candidate, expectedPhone: baseline, channel: "sms" as const, ...overrides });
  const advance = (milliseconds: number) => { now = new Date(now.getTime() + milliseconds); };

  beforeEach(async () => {
    const url = new URL(databaseUrl!);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw new Error("Acceptance tests require local PostgreSQL");
    schema = `acceptance_phone_${randomUUID().replaceAll("-", "")}`;
    control = new Pool({ connectionString: databaseUrl });
    await control.query(`CREATE SCHEMA "${schema}"`);
    pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}` });
    await pool.query("CREATE TABLE customer_ordering_contacts(customer_id text PRIMARY KEY, phone text)");
    await pool.query("CREATE TABLE realtime_revisions(scope_kind text,scope_id text,topic text,value_hash text,revision bigint NOT NULL DEFAULT 1,PRIMARY KEY(scope_kind,scope_id,topic))");
    await pool.query("INSERT INTO customer_ordering_contacts(customer_id, phone) VALUES ($1,$2),($3,$2)", [actor.id, baseline, other.id]);
    await pool.query(platformIntegrationSchemaSql);
    await pool.query(phoneVerificationSchemaSql);
    integrations = createPlatformIntegrations({ pool, environment: "test", superadminEmails: [admin.email], definitions: ["twilio_sms", "meta_whatsapp"].map(id => ({ id, label: "Telefono", requirements: [], defaults })) });
    for (const id of ["twilio_sms", "meta_whatsapp"]) await integrations.save(admin, id, {
      mode: { expected: "disabled", value: "testing" },
      testRecipients: { expected: [], value: [candidate, secondCandidate] },
      monthlyBudgetCents: { expected: 0, value: 100 },
      messageCostCents: { expected: 0, value: 10 },
      maxDailyAttempts: { expected: 0, value: 10 },
    });
    now = new Date("2026-12-11T12:00:00.000Z");
    provider = {
      start: vi.fn<(phone: string, channel: "sms" | "whatsapp") => Promise<{ id: string }>>().mockImplementation(async () => ({ id: randomUUID() })),
      check: vi.fn(async (_id: string, code: string) => code === "123456"),
    };
    service = createPhoneVerificationService({ pool, integrations, provider, whatsapp: { send: async (_phone, code) => { whatsappCode = code; return { id: randomUUID() }; } }, otpSecret: "local-test-secret-with-at-least-32-bytes", environment: "test", now: () => now });
  });

  afterEach(async () => {
    await pool?.end();
    if (control) {
      await control.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await control.end();
    }
  });

  it.each(["sms", "whatsapp"] as const)("normalizes Italian numbers and approves %s without saving contact", async channel => {
    const challenge = await service.start(actor, input({ phone: "333 222 2222", channel }), "127.0.0.1");
    expect(challenge).toMatchObject({ phone: candidate, expectedPhone: baseline, channel, status: "pending" });
    if (channel === "sms") expect(provider.start).toHaveBeenCalledWith(candidate, channel);
    else expect(provider.start).not.toHaveBeenCalled();
    expect(new Date(challenge.expiresAt).getTime() - now.getTime()).toBe(600_000);
    expect(new Date(challenge.resendAt).getTime() - now.getTime()).toBe(60_000);
    expect(await service.check(actor, challenge.id, channel === "whatsapp" ? whatsappCode : "123456")).toMatchObject({ id: challenge.id, status: "approved" });
    expect(await service.get(actor, challenge.id)).toMatchObject({ status: "approved" });
    const contact = await pool.query<{ phone: string }>("SELECT phone FROM customer_ordering_contacts WHERE customer_id=$1", [actor.id]);
    expect(contact.rows[0]?.phone).toBe(baseline);
  });

  it("rejects a wrong code while allowing a later correct code", async () => {
    const challenge = await service.start(actor, input(), "127.0.0.1");
    await expect(service.check(actor, challenge.id, "000000")).rejects.toMatchObject({ code: "invalid_input" });
    expect(await service.get(actor, challenge.id)).toMatchObject({ status: "pending" });
    expect(await service.check(actor, challenge.id, "123456")).toMatchObject({ status: "approved" });
  });

  it("preserves an explicit international country code", async () => {
    const international = "+447700900123";
    await integrations.save(admin, "twilio_sms", { testRecipients: { expected: [candidate, secondCandidate], value: [international] } });
    expect(await service.start(actor, input({ phone: "+44 7700 900123" }), "127.0.0.1")).toMatchObject({ phone: international });
    expect(provider.start).toHaveBeenCalledWith(international, "sms");
  });

  it("does not reveal or approve another account's challenge", async () => {
    const challenge = await service.start(actor, input(), "127.0.0.1");
    await expect(service.get(other, challenge.id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(service.check(other, challenge.id, "123456")).rejects.toMatchObject({ code: "forbidden" });
    expect(provider.check).not.toHaveBeenCalled();
  });

  it("checks the contact baseline before sending", async () => {
    await expect(service.start(actor, input({ expectedPhone: "+393339999999" }), "127.0.0.1")).rejects.toMatchObject({ code: "revision_conflict" });
    expect(provider.start).not.toHaveBeenCalled();
  });

  it("rejects approval if the saved contact changed after the send", async () => {
    const challenge = await service.start(actor, input(), "127.0.0.1");
    await pool.query("UPDATE customer_ordering_contacts SET phone=$1 WHERE customer_id=$2", [secondCandidate, actor.id]);
    await expect(service.check(actor, challenge.id, "123456")).rejects.toMatchObject({ code: "revision_conflict" });
    expect(await service.get(actor, challenge.id)).not.toMatchObject({ status: "approved" });
  });

  it("deduplicates requestId including after a discarded response", async () => {
    const request = input();
    const initial = await service.start(actor, request, "127.0.0.1");
    expect(await service.start(actor, request, "127.0.0.1")).toEqual(initial);
    expect(provider.start).toHaveBeenCalledTimes(1);
  });

  it("enforces persisted cooldown across service instances", async () => {
    await service.start(actor, input(), "127.0.0.1");
    const restarted = createPhoneVerificationService({ pool, integrations, provider, environment: "test", now: () => now });
    await expect(restarted.start(actor, input(), "127.0.0.1")).rejects.toMatchObject({ code: "service_unavailable" });
    expect(provider.start).toHaveBeenCalledTimes(1);
    advance(60_001);
    await restarted.start(actor, input(), "127.0.0.1");
    expect(provider.start).toHaveBeenCalledTimes(2);
  });

  it("blocks disabled mode and recipients outside the testing allowlist before provider effects", async () => {
    await expect(service.start(actor, input({ phone: "+393339999999" }), "127.0.0.1")).rejects.toMatchObject({ code: "service_unavailable" });
    await integrations.save(admin, "twilio_sms", { mode: { expected: "testing", value: "disabled" } });
    await expect(service.start(actor, input(), "127.0.0.1")).rejects.toMatchObject({ code: "service_unavailable" });
    expect(provider.start).not.toHaveBeenCalled();
  });

  it("rechecks revocation before checking with the provider", async () => {
    const challenge = await service.start(actor, input(), "127.0.0.1");
    await integrations.save(admin, "twilio_sms", { mode: { expected: "testing", value: "disabled" } });
    await expect(service.check(actor, challenge.id, "123456")).rejects.toMatchObject({ code: "service_unavailable" });
    expect(provider.check).not.toHaveBeenCalled();
  });

  it.each(["account", "number", "ip"])("enforces the persistent daily %s limit after cooldown", async scope => {
    await integrations.save(admin, "twilio_sms", { maxDailyAttempts: { expected: 10, value: 1 } });
    await service.start(actor, input(), "127.0.0.1");
    advance(60_001);
    const nextActor = scope === "account" ? actor : other;
    const nextPhone = scope === "number" ? candidate : secondCandidate;
    const nextIp = scope === "ip" ? "127.0.0.1" : "127.0.0.2";
    await expect(service.start(nextActor, input({ phone: nextPhone }), nextIp)).rejects.toMatchObject({ code: "service_unavailable" });
    expect(provider.start).toHaveBeenCalledTimes(1);
  });

  it.each(["number", "ip"])("atomically shares the daily %s limit between accounts", async scope => {
    await integrations.save(admin, "twilio_sms", { maxDailyAttempts: { expected: 10, value: 1 } });
    const outcomes = await Promise.allSettled([
      service.start(actor, input(), "127.0.0.1"),
      service.start(other, input({ phone: scope === "number" ? candidate : secondCandidate }), scope === "ip" ? "127.0.0.1" : "127.0.0.2"),
    ]);
    expect(outcomes.filter(item => item.status === "fulfilled")).toHaveLength(1);
    expect(provider.start).toHaveBeenCalledTimes(1);
  });

  it("keeps uncertain sends readable and never resends an identical request automatically", async () => {
    provider.start.mockRejectedValueOnce(new Error("Provider connection lost after possible delivery"));
    const request = input();
    await service.start(actor, request, "127.0.0.1").catch(() => undefined);
    const recovered = await service.start(actor, request, "127.0.0.1");
    expect(recovered.status).toBe("uncertain");
    expect(await service.get(actor, recovered.id)).toMatchObject({ status: "uncertain" });
    expect(provider.start).toHaveBeenCalledTimes(1);
    expect(provider.check).not.toHaveBeenCalled();
  });

  it("reserves budget before sends and retains reservations after uncertain responses", async () => {
    await integrations.save(admin, "twilio_sms", { monthlyBudgetCents: { expected: 100, value: 10 } });
    provider.start.mockRejectedValueOnce(new Error("Uncertain delivery"));
    await service.start(actor, input(), "127.0.0.1").catch(() => undefined);
    advance(60_001);
    await expect(service.start(actor, input(), "127.0.0.1")).rejects.toMatchObject({ code: "service_unavailable" });
    expect(provider.start).toHaveBeenCalledTimes(1);
  });

  it("cannot overspend one remaining reservation through concurrent accounts", async () => {
    await integrations.save(admin, "twilio_sms", { monthlyBudgetCents: { expected: 100, value: 10 } });
    const outcomes = await Promise.allSettled([
      service.start(actor, input(), "127.0.0.1"),
      service.start(other, input({ phone: secondCandidate }), "127.0.0.2"),
    ]);
    expect(outcomes.filter(item => item.status === "fulfilled")).toHaveLength(1);
    expect(provider.start).toHaveBeenCalledTimes(1);
  });

  it("caps checks at five and rejects expired codes without provider calls", async () => {
    const challenge = await service.start(actor, input(), "127.0.0.1");
    for (let attempt = 0; attempt < 5; attempt++) await service.check(actor, challenge.id, "000000").catch(() => undefined);
    await expect(service.check(actor, challenge.id, "123456")).rejects.toBeDefined();
    expect(provider.check).toHaveBeenCalledTimes(5);
    advance(60_001);
    const expired = await service.start(actor, input(), "127.0.0.1");
    advance(600_001);
    await expect(service.check(actor, expired.id, "123456")).rejects.toBeDefined();
    expect(provider.check).toHaveBeenCalledTimes(5);
  });

  it("keeps preexisting phones legacy and rejects new phones on the old save signature", async () => {
    const contacts = createPostgresCustomerContacts(pool);
    expect(await contacts.get(actor.id)).toMatchObject({ phone: baseline, verificationStatus: "legacy" });
    await expect(contacts.save(actor.id, { phone: candidate })).rejects.toMatchObject({ code: "invalid_input" });
    expect(await contacts.get(actor.id)).toMatchObject({ phone: baseline, verificationStatus: "legacy" });
    expect(await contacts.save(actor.id, { phone: baseline }, baseline)).toMatchObject({ phone: baseline, verificationStatus: "legacy" });
  });

  it("saves an approved candidate as verified without imposing phone uniqueness", async () => {
    now = new Date();
    const contacts = createPostgresCustomerContacts(pool);
    const first = await service.start(actor, input(), "127.0.0.1");
    await service.check(actor, first.id, "123456");
    expect(await contacts.save(actor.id, { phone: "333 222 2222" }, baseline, first.id)).toMatchObject({ phone: candidate, verificationStatus: "verified" });
    advance(60_001);
    const second = await service.start(other, input(), "127.0.0.2");
    await service.check(other, second.id, "123456");
    expect(await contacts.save(other.id, { phone: candidate }, baseline, second.id)).toMatchObject({ phone: candidate, verificationStatus: "verified" });
    expect(await contacts.get(actor.id)).toMatchObject({ phone: candidate, verificationStatus: "verified" });
  });

  it("rejects transferred and mismatching proofs without consuming the rightful proof", async () => {
    now = new Date();
    const contacts = createPostgresCustomerContacts(pool);
    const challenge = await service.start(actor, input(), "127.0.0.1");
    await service.check(actor, challenge.id, "123456");
    await expect(contacts.save(other.id, { phone: candidate }, baseline, challenge.id)).rejects.toBeDefined();
    await expect(contacts.save(actor.id, { phone: secondCandidate }, baseline, challenge.id)).rejects.toBeDefined();
    expect(await contacts.get(actor.id)).toMatchObject({ phone: baseline, verificationStatus: "legacy" });
    expect(await contacts.get(other.id)).toMatchObject({ phone: baseline, verificationStatus: "legacy" });
    expect(await contacts.save(actor.id, { phone: candidate }, baseline, challenge.id)).toMatchObject({ phone: candidate, verificationStatus: "verified" });
  });

  it("does not consume an approved proof when its contact precondition conflicts", async () => {
    now = new Date();
    const contacts = createPostgresCustomerContacts(pool);
    const challenge = await service.start(actor, input(), "127.0.0.1");
    await service.check(actor, challenge.id, "123456");
    await expect(contacts.save(actor.id, { phone: candidate }, secondCandidate, challenge.id)).rejects.toMatchObject({ code: "revision_conflict" });
    expect(await contacts.get(actor.id)).toMatchObject({ phone: baseline, verificationStatus: "legacy" });
    expect(await contacts.save(actor.id, { phone: candidate }, baseline, challenge.id)).toMatchObject({ phone: candidate, verificationStatus: "verified" });
  });

  it("atomically rejects one of two approved competing contact changes", async () => {
    now = new Date();
    const contacts = createPostgresCustomerContacts(pool);
    const first = await service.start(actor, input(), "127.0.0.1");
    await service.check(actor, first.id, "123456");
    advance(60_001);
    const second = await service.start(actor, input({ phone: secondCandidate }), "127.0.0.1");
    await service.check(actor, second.id, "123456");
    const outcomes = await Promise.allSettled([
      contacts.save(actor.id, { phone: candidate }, baseline, first.id),
      contacts.save(actor.id, { phone: secondCandidate }, baseline, second.id),
    ]);
    expect(outcomes.filter(item => item.status === "fulfilled")).toHaveLength(1);
    const failed = outcomes.find(item => item.status === "rejected");
    expect(failed?.status === "rejected" ? failed.reason : null).toMatchObject({ code: "invalid_input" });
    expect(await contacts.get(actor.id)).toMatchObject({ phone: secondCandidate, verificationStatus: "verified" });
  });

  it("retains verification channels in the confirmed response to a non-phone profile edit", async () => {
    await pool.query(await databaseSchemaSql());
    const user = await pool.query<{ id: string }>("INSERT INTO users(name,email) VALUES ($1,$2) RETURNING id::text", [actor.name, actor.email]);
    const profileActor = { ...actor, id: user.rows[0]!.id };
    const profiles = createCustomerProfileService({ repository: createPostgresCustomerProfiles(pool, { phoneVerificationChannels: async () => ["sms", "whatsapp"] }) });
    expect(await profiles.get(profileActor)).toMatchObject({ phoneVerificationChannels: ["sms", "whatsapp"] });
    expect(await profiles.save(profileActor, { name: { expected: actor.name, value: "Cliente aggiornato" } })).toMatchObject({ name: "Cliente aggiornato", phoneVerificationChannels: ["sms", "whatsapp"] });
    expect(await profiles.get(profileActor)).toMatchObject({ name: "Cliente aggiornato", phoneVerificationChannels: ["sms", "whatsapp"] });
  });
});
