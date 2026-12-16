// @vitest-environment node
import Fastify from "fastify";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPlatformIntegrations, platformIntegrationSchemaSql, registerPlatformIntegrationRoutes } from "../platform-integrations/index.js";
import { createPhoneVerificationService, phoneVerificationSchemaSql } from "./index.js";
import { createPostgresCustomerContacts } from "../customer-contact.js";
import { createCustomerProfileService, createPostgresCustomerProfiles } from "../customer-profile";
import { databaseSchemaSql } from "../database-schema/schema.js";

const databaseUrl = process.env.CHECKOUT_ACCEPTANCE_DATABASE_URL ?? process.env.PIZZAOS_TEST_DATABASE_URL;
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
  const send = vi.fn(async (_phone: string, code: string): Promise<{ id: string }> => {
    whatsappCode = code;
    return { id: randomUUID() };
  });
  const network = "127.0.0.1";
  const meta = () => input({ channel: "whatsapp" });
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
    whatsappCode = "";
    send.mockClear();
    service = createPhoneVerificationService({ pool, integrations, provider, whatsapp: { send }, otpSecret: "local-test-secret-with-at-least-32-bytes", environment: "test", now: () => now });
  });

  async function storeFixture(environment: "production" | "test" = "production") {
    await pool.query(`CREATE TABLE ordering_entity_records(namespace text, id text PRIMARY KEY, document jsonb);
      INSERT INTO ordering_entity_records SELECT 'ordering-stores', id, jsonb_build_object('value',jsonb_build_object('name',id))
      FROM (VALUES ('a'),('b')) stores(id)`);
    const registry = createPlatformIntegrations({ pool, environment, storePolicies: true, superadminEmails: [admin.email],
      definitions: ["twilio_sms", "meta_whatsapp"].map(id => ({ id, label: id, requirements: [], sandboxRequirements: [], defaults })) });
    const cards = (await registry.get(admin)).integrations;
    const key = (store: string, channel = "twilio_sms") => cards.find(item => item.store?.id === store && item.phoneProvider === channel)!.id;
    const enable = (id: string, mode: "testing" | "live") => registry.save(admin, id, {
      mode: { expected: "disabled", value: mode }, testRecipients: { expected: [], value: id === key("a", "meta_whatsapp") ? [candidate, secondCandidate] : [candidate] },
      monthlyBudgetCents: { expected: 0, value: 10 }, messageCostCents: { expected: 0, value: 10 },
      maxDailyAttempts: { expected: 0, value: 10 }
    });
    const sandbox = { start: vi.fn(async () => ({ id: randomUUID() })), check: vi.fn(async () => true) };
    const sandboxSend = vi.fn(async () => ({ id: randomUUID() }));
    service = createPhoneVerificationService({ pool, environment, integrations: registry, provider, whatsapp: { send },
      otpSecret: "production-secret-with-at-least-32-bytes", now: () => now,
      sandbox: { provider: sandbox, whatsapp: { send: sandboxSend }, otpSecret: "sandbox-secret-with-at-least-32-bytes" } });
    return { registry, key, enable, sandbox, sandboxSend };
  }

  it("supports long store IDs through the public HTTP contract", async () => {
    const { registry } = await storeFixture();
    const storeId = "a".repeat(90);
    await pool.query("UPDATE ordering_entity_records SET id=$1 WHERE id='a'", [storeId]);
    const app = Fastify();
    registerPlatformIntegrationRoutes(app, { integrations: registry, authenticate: async () => admin });
    try {
      const id = (await registry.get(admin)).integrations.find(item => item.store?.id === storeId)!.id;
      const response = await app.inject({ method: "PATCH", url: "/v1/pilot/platform/integrations?id=" + encodeURIComponent(id),
        payload: { messageCostCents: { expected: 0, value: 2 } } });
      expect(response.statusCode).toBe(200);
      expect((await registry.getSettings(id)).messageCostCents).toBe(2);
    } finally { await app.close(); }
  });

  it("isolates store credentials, recipients, retries and budgets from the profile", async () => {
    const { registry, key, enable, sandbox } = await storeFixture();
    await expect(enable(key("a"), "live")).resolves.toBeDefined();
    await expect(service.start(actor, input({ storeId: "b" }), network)).rejects.toMatchObject({ code: "service_unavailable" });
    await enable(key("b"), "testing");
    await expect(service.start(actor, input({ storeId: "b", phone: secondCandidate }), network)).rejects.toMatchObject({ code: "service_unavailable" });
    const command = input({ storeId: "a" });
    const challenge = await service.start(actor, command, network);
    expect(await service.start(actor, command, network)).toEqual(challenge);
    await expect(service.start(actor, { ...command, storeId: "b" }, network)).rejects.toMatchObject({ code: "revision_conflict" });
    advance(61_000);
    await expect(service.start(actor, input({ storeId: "a" }), network)).rejects.toThrow(/Budget/);
    const trial = await service.start(actor, input({ storeId: "b" }), network);
    await registry.save(admin, key("b"), { mode: { expected: "testing", value: "live" } });
    await expect(service.check(actor, trial.id, "123456")).rejects.toThrow(/Modalità/);
    expect(provider.check).not.toHaveBeenCalled();
    expect(provider.start).toHaveBeenCalledTimes(1);
    expect(sandbox.start).toHaveBeenCalledTimes(1);
    advance(61_000);
    await service.start(actor, input(), network);
    expect(sandbox.start).toHaveBeenCalledTimes(2);
    expect((await registry.getSettings("twilio_sms")).mode).toBe("testing");
  });

  it("uses only the sandbox WhatsApp sender and reserves the final credit atomically", async () => {
    const { key, enable, sandboxSend } = await storeFixture();
    await enable(key("a", "meta_whatsapp"), "testing");
    const results = await Promise.allSettled([actor, other].map((customer, i) => service.start(customer,
      input({ storeId: "a", channel: "whatsapp", phone: i ? secondCandidate : candidate }), "127.0.0." + (i + 1))));
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(results.find(result => result.status === "rejected")?.reason.message).toMatch(/Budget/);
    expect(sandboxSend).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
  });

  it("rejects live in test, unknown stores, unauthorized and stale writes", async () => {
    const { registry, key, enable } = await storeFixture("test");
    await expect(enable(key("a"), "live")).rejects.toMatchObject({ code: "invalid_input" });
    await expect(service.start(actor, input({ storeId: "absent" }), network)).rejects.toMatchObject({ code: "invalid_input" });
    await expect(registry.save(actor, key("a"), {})).rejects.toMatchObject({ code: "forbidden" });
    await enable(key("a"), "testing");
    const change = (value: number) => registry.save(admin, key("a"), { messageCostCents: { expected: 10, value } });
    const results = await Promise.allSettled([change(2), change(3)]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect((await registry.getSettings(key("b"))).mode).toBe("disabled");
    expect(provider.start).not.toHaveBeenCalled();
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

  it("isolates replay, read and proof consumption by environment", async () => {
    const request = meta();
    const first = await service.start(actor, request, network);
    await service.check(actor, first.id, whatsappCode);
    const production = createPhoneVerificationService({ pool, provider, integrations, environment: "production", now: () => now });
    await expect(production.get(actor, first.id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(production.start(actor, request, network)).rejects.toMatchObject({ code: "forbidden" });
    const contacts = createPostgresCustomerContacts(pool, { environment: "production", now: () => now });
    await expect(contacts.save(actor.id, { phone: candidate }, baseline, first.id)).rejects.toMatchObject({ code: "forbidden" });
    expect(await contacts.get(actor.id)).toMatchObject({ phone: baseline });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])("enforces the last WhatsApp attempt, correct=%s", async correct => {
    const first = await service.start(actor, meta(), network);
    expect(whatsappCode).toMatch(/^\d{6}$/);
    const wrong = whatsappCode === "000000" ? "000001" : "000000";
    for (let i = 0; i < 4; i++) await expect(service.check(actor, first.id, wrong)).rejects.toMatchObject({ code: "invalid_input" });
    if (correct) {
      expect(await service.check(actor, first.id, whatsappCode)).toMatchObject({ status: "approved" });
    } else {
      const results = await Promise.allSettled([wrong, wrong].map(code => service.check(actor, first.id, code)));
      expect(results.map(r => r.status)).toEqual(["rejected", "rejected"]);
      await expect(service.check(actor, first.id, whatsappCode)).rejects.toMatchObject({ code: "invalid_input" });
    }
    const row = await pool.query("SELECT otp_digest,check_attempts,status FROM phone_verifications WHERE id=$1", [first.id]);
    expect(row.rows[0]).toEqual({ otp_digest: null, check_attempts: 5, status: correct ? "approved" : "failed" });
  });

  it.each(["pending", "uncertain", "approved"])("expires %s WhatsApp at exactly ten minutes", async status => {
    if (status === "uncertain") send.mockRejectedValueOnce(new Error("timeout"));
    const first = await service.start(actor, meta(), network);
    if (status === "approved") await service.check(actor, first.id, whatsappCode);
    advance(600_000);
    expect(await service.get(actor, first.id)).toMatchObject({ status: "expired" });
    await expect(service.check(actor, first.id, whatsappCode)).rejects.toMatchObject({ code: "invalid_input" });
    const contacts = createPostgresCustomerContacts(pool, { environment: "test", now: () => now });
    await expect(contacts.save(actor.id, { phone: candidate }, baseline, first.id)).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("accepts a delivered OTP after lost Meta response, charges once and isolates budgets", async () => {
    await integrations.save(admin, "meta_whatsapp", { monthlyBudgetCents: { expected: 100, value: 10 } });
    send.mockImplementationOnce(async (_, code) => { whatsappCode = code; throw new Error("timeout"); });
    const request = meta();
    const [first, replay] = await Promise.all([service.start(actor, request, network), service.start(actor, request, network)]);
    expect(replay).toEqual(first);
    expect(first.status).toBe("uncertain");
    expect(await service.check(actor, first.id, whatsappCode)).toMatchObject({ status: "approved" });
    await expect(service.start(actor, { ...request, channel: "sms" }, network)).rejects.toMatchObject({ code: "revision_conflict" });
    advance(59_999);
    await expect(service.start(actor, input(), network)).rejects.toMatchObject({ code: "service_unavailable" });
    advance(1);
    await expect(service.start(actor, meta(), network)).rejects.toMatchObject({ code: "service_unavailable" });
    expect(await service.get(actor, first.id)).toMatchObject({ status: "approved" });
    const second = await service.start(actor, input({ phone: secondCandidate }), network);
    expect(second.status).toBe("pending");
    expect(send).toHaveBeenCalledTimes(1);
    expect(provider.start).toHaveBeenCalledTimes(1);
    expect(await service.get(actor, first.id)).toMatchObject({ status: "superseded" });
    const contacts = createPostgresCustomerContacts(pool, { environment: "test", now: () => now });
    await expect(contacts.save(actor.id, { phone: candidate }, baseline, first.id)).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("serializes simultaneous sends from two sessions across channels", async () => {
    const otherSession = createPhoneVerificationService({ pool, integrations, provider, environment: "test", now: () => now });
    const result = await Promise.allSettled([service.start(actor, meta(), network), otherSession.start(actor, input({ phone: secondCandidate }), "127.0.0.2")]);
    expect(result.filter(item => item.status === "fulfilled")).toHaveLength(1);
    expect(send.mock.calls.length + provider.start.mock.calls.length).toBe(1);
  });

  it.each(["changed", "expired", "superseded"])("rechecks a %s challenge after late Twilio status recovery", async reason => {
    let finish!: (value: "approved") => void;
    const status = vi.fn(() => new Promise<"approved">(resolve => { finish = resolve; }));
    const session = createPhoneVerificationService({ pool, provider: { ...provider, status }, integrations, environment: "test", now: () => now });
    const first = await session.start(actor, input(), network);
    provider.check.mockRejectedValueOnce(new Error("lost"));
    await expect(session.check(actor, first.id, "123456")).rejects.toMatchObject({ code: "service_unavailable" });
    const production = createPhoneVerificationService({ pool, provider: { ...provider, status }, integrations, environment: "production" });
    await expect(production.get(actor, first.id)).rejects.toMatchObject({ code: "forbidden" });
    expect(status).not.toHaveBeenCalled();
    const recovery = session.get(actor, first.id);
    await vi.waitFor(() => expect(status).toHaveBeenCalled());
    if (reason === "changed") await pool.query("UPDATE customer_ordering_contacts SET phone=$1 WHERE customer_id=$2", [secondCandidate, actor.id]);
    if (reason === "expired") advance(600_000);
    if (reason === "superseded") {
      advance(60_000);
      await service.start(actor, meta(), network);
    }
    finish("approved");
    const expected = reason === "changed" ? "failed" : reason;
    expect(await recovery).toMatchObject({ status: expected });
    expect((await pool.query("SELECT status FROM phone_verifications WHERE id=$1", [first.id])).rows[0]).toEqual({ status: expected });
    expect(provider.start).toHaveBeenCalledTimes(1);
  });

  it("rejects a late Twilio approval after switching to WhatsApp", async () => {
    const first = await service.start(actor, input(), network);
    let release!: (ok: boolean) => void;
    provider.check.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const checking = service.check(actor, first.id, "123456");
    await vi.waitFor(() => expect(provider.check).toHaveBeenCalled());
    advance(60_000);
    const second = await service.start(actor, meta(), network);
    release(true);
    expect(await checking).toMatchObject({ status: "superseded" });
    expect(await service.get(actor, second.id)).toMatchObject({ status: "pending" });
  });

  it("never revives a late Meta send or its OTP after an SMS request", async () => {
    let release!: (result: { id: string }) => void;
    send.mockImplementationOnce(async (_, code) => { whatsappCode = code; return new Promise(resolve => { release = resolve; }); });
    const sending = service.start(actor, meta(), network);
    await vi.waitFor(() => expect(send).toHaveBeenCalled());
    advance(60_000);
    await service.start(actor, input(), network);
    release({ id: randomUUID() });
    const first = await sending;
    expect(first.status).toBe("superseded");
    await expect(service.check(actor, first.id, whatsappCode)).rejects.toMatchObject({ code: "invalid_input" });
    expect(provider.check).not.toHaveBeenCalled();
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

  it("requires the Meta allowlist and rechecks suspension before OTP approval", async () => {
    await expect(service.start(actor, input({ phone: "+393339999999", channel: "whatsapp" }), network)).rejects.toMatchObject({ code: "service_unavailable" });
    expect(send).not.toHaveBeenCalled();
    const first = await service.start(actor, meta(), network);
    await integrations.save(admin, "meta_whatsapp", { mode: { expected: "testing", value: "disabled" } });
    await expect(service.check(actor, first.id, whatsappCode)).rejects.toMatchObject({ code: "service_unavailable" });
    expect(await service.get(actor, first.id)).toMatchObject({ status: "pending" });
    expect(send).toHaveBeenCalledTimes(1);
    expect(provider.start).not.toHaveBeenCalled();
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

  it.each(["account", "number", "ip"].flatMap(scope => ["sms", "whatsapp"].map(channel => ({ scope, channel }))))(
    "enforces the persistent daily $scope limit after $channel cooldown", async ({ scope, channel }) => {
      await integrations.save(admin, "twilio_sms", { maxDailyAttempts: { expected: 10, value: 1 } });
      await service.start(actor, input({ channel }), network);
      advance(60_001);
      const nextActor = scope === "account" ? actor : other;
      const nextPhone = scope === "number" ? candidate : secondCandidate;
      const nextIp = scope === "ip" ? "127.0.0.1" : "127.0.0.2";
      await expect(service.start(nextActor, input({ phone: nextPhone }), nextIp)).rejects.toMatchObject({ code: "service_unavailable" });
      expect(provider.start).toHaveBeenCalledTimes(channel === "sms" ? 1 : 0);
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
    const contacts = createPostgresCustomerContacts(pool, { environment: "test" });
    expect(await contacts.get(actor.id)).toMatchObject({ phone: baseline, verificationStatus: "legacy" });
    await expect(contacts.save(actor.id, { phone: candidate })).rejects.toMatchObject({ code: "invalid_input" });
    expect(await contacts.get(actor.id)).toMatchObject({ phone: baseline, verificationStatus: "legacy" });
    expect(await contacts.save(actor.id, { phone: baseline }, baseline)).toMatchObject({ phone: baseline, verificationStatus: "legacy" });
  });

  it("saves an approved candidate as verified without imposing phone uniqueness", async () => {
    now = new Date();
    const contacts = createPostgresCustomerContacts(pool, { environment: "test" });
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
    const contacts = createPostgresCustomerContacts(pool, { environment: "test" });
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
    const contacts = createPostgresCustomerContacts(pool, { environment: "test" });
    const challenge = await service.start(actor, input(), "127.0.0.1");
    await service.check(actor, challenge.id, "123456");
    await expect(contacts.save(actor.id, { phone: candidate }, secondCandidate, challenge.id)).rejects.toMatchObject({ code: "revision_conflict" });
    expect(await contacts.get(actor.id)).toMatchObject({ phone: baseline, verificationStatus: "legacy" });
    expect(await contacts.save(actor.id, { phone: candidate }, baseline, challenge.id)).toMatchObject({ phone: candidate, verificationStatus: "verified" });
  });

  it("atomically rejects one of two approved competing contact changes", async () => {
    now = new Date();
    const contacts = createPostgresCustomerContacts(pool, { environment: "test" });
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

  it("rolls back the entire profile for a foreign proof and allows its rightful environment to commit", async () => {
    await pool.query(await databaseSchemaSql());
    const user = await pool.query<{ id: string }>("INSERT INTO users(name,email) VALUES ($1,$2) RETURNING id::text", [actor.name, actor.email]);
    const customer = { ...actor, id: user.rows[0]!.id };
    const profiles = (environment: "test" | "production") => createCustomerProfileService({
      repository: createPostgresCustomerProfiles(pool, { environment, now: () => now }),
    });
    const proof = await service.start(customer, input({ expectedPhone: "", channel: "whatsapp" }), network);
    await service.check(customer, proof.id, whatsappCode);
    const patch = { name: { expected: actor.name, value: "Cliente aggiornato" }, phone: { expected: "", value: candidate }, phoneVerificationId: proof.id };
    await expect(profiles("production").save(customer, patch)).rejects.toMatchObject({ code: "forbidden" });
    expect(await profiles("test").get(customer)).toMatchObject({ name: actor.name, phone: "" });
    expect(await profiles("test").save(customer, patch)).toMatchObject({ name: patch.name.value, phone: candidate, phoneVerificationStatus: "verified" });
  });

  it("retains verification channels in the confirmed response to a non-phone profile edit", async () => {
    await pool.query(await databaseSchemaSql());
    const user = await pool.query<{ id: string }>("INSERT INTO users(name,email) VALUES ($1,$2) RETURNING id::text", [actor.name, actor.email]);
    const profileActor = { ...actor, id: user.rows[0]!.id };
    const profiles = createCustomerProfileService({ repository: createPostgresCustomerProfiles(pool, { environment: "test", phoneVerificationChannels: async () => ["sms", "whatsapp"] }) });
    expect(await profiles.get(profileActor)).toMatchObject({ phoneVerificationChannels: ["sms", "whatsapp"] });
    expect(await profiles.save(profileActor, { name: { expected: actor.name, value: "Cliente aggiornato" } })).toMatchObject({ name: "Cliente aggiornato", phoneVerificationChannels: ["sms", "whatsapp"] });
    expect(await profiles.get(profileActor)).toMatchObject({ name: "Cliente aggiornato", phoneVerificationChannels: ["sms", "whatsapp"] });
  });
});
