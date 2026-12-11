// @vitest-environment node
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPlatformIntegrations, platformIntegrationSchemaSql } from "./index.js";
import { guardOrderingPayments } from "./providers.js";

const databaseUrl = process.env.CHECKOUT_ACCEPTANCE_DATABASE_URL;
const admin = { id: "acceptance-admin", name: "Amministratore", email: "admin@example.test" };
const customer = { id: "acceptance-customer", name: "Cliente", email: "customer@example.test" };
const defaults = { mode: "disabled" as const, testRecipients: [], monthlyBudgetCents: 0, messageCostCents: 0, maxDailyAttempts: 0 };
const definitions = [
  { id: "phone", label: "Telefono", requirements: [], defaults },
  { id: "stripe", label: "Pagamenti", requirements: [], defaults },
  { id: "operational_email", label: "Email operative", requirements: ["SMTP_HOST"], defaults },
  { id: "marketing_email", label: "Email marketing", requirements: [], defaults },
];

describe.skipIf(!databaseUrl)("platform integrations public contract (isolated PostgreSQL)", () => {
  let pool: Pool;
  let control: Pool;
  let schema: string;
  let service: ReturnType<typeof createPlatformIntegrations>;

  beforeEach(async () => {
    const url = new URL(databaseUrl!);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw new Error("Acceptance tests require local PostgreSQL");
    schema = `acceptance_integrations_${randomUUID().replaceAll("-", "")}`;
    control = new Pool({ connectionString: databaseUrl });
    await control.query(`CREATE SCHEMA "${schema}"`);
    pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}` });
    await pool.query(platformIntegrationSchemaSql);
    service = createPlatformIntegrations({ pool, environment: "test", superadminEmails: [admin.email], definitions });
  });

  afterEach(async () => {
    await pool?.end();
    if (control) {
      await control.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await control.end();
    }
  });

  it("restricts both reads and writes to superadmins", async () => {
    await expect(service.get(customer)).rejects.toMatchObject({ code: "forbidden" });
    await expect(service.save(customer, "stripe", { mode: { expected: "disabled", value: "testing" } })).rejects.toMatchObject({ code: "forbidden" });
    expect((await service.get(admin)).integrations.find(item => item.id === "stripe")?.settings.mode).toBe("disabled");
  });

  it("reports immutable environment and missing requirement names without enabling anything", async () => {
    const first = await service.get(admin);
    expect(first.environment).toBe("test");
    expect(first.integrations.map(item => item.id)).toEqual(definitions.map(item => item.id));
    expect(first.integrations.find(item => item.id === "operational_email")).toMatchObject({ requirements: ["SMTP_HOST"], ready: false });
    expect(await service.get(admin)).toEqual(first);
    await expect(service.save(admin, "operational_email", { mode: { expected: "disabled", value: "testing" } })).rejects.toMatchObject({ code: "invalid_input" });
    await expect(service.save(admin, "stripe", { mode: { expected: "disabled", value: "live" } })).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("preserves independently updated fields under concurrent commands", async () => {
    await Promise.all([
      service.save(admin, "stripe", { mode: { expected: "disabled", value: "testing" } }),
      service.save(admin, "stripe", { testRecipients: { expected: [], value: ["allowed@example.test"] } }),
    ]);
    const result = await service.get(admin);
    expect(result.integrations.find(item => item.id === "stripe")?.settings).toEqual({ ...defaults, mode: "testing", testRecipients: ["allowed@example.test"] });
  });

  it("rejects one of two competing same-field writes atomically", async () => {
    const results = await Promise.allSettled([
      service.save(admin, "stripe", { testRecipients: { expected: [], value: ["one@example.test"] } }),
      service.save(admin, "stripe", { testRecipients: { expected: [], value: ["two@example.test"] } }),
    ]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    const failed = results.find(result => result.status === "rejected");
    expect(failed?.status === "rejected" ? failed.reason : null).toMatchObject({ code: "revision_conflict" });
  });

  it("does not partially apply a multi-field command with a stale precondition", async () => {
    await service.save(admin, "stripe", { testRecipients: { expected: [], value: ["new@example.test"] } });
    await expect(service.save(admin, "stripe", {
      mode: { expected: "disabled", value: "testing" },
      testRecipients: { expected: [], value: ["stale@example.test"] },
    })).rejects.toMatchObject({ code: "revision_conflict" });
    expect((await service.get(admin)).integrations.find(item => item.id === "stripe")?.settings).toMatchObject({ mode: "disabled", testRecipients: ["new@example.test"] });
  });

  it("reconciles an unobserved write through GET and accepts an identical replay", async () => {
    const patch = { mode: { expected: "disabled" as const, value: "testing" as const } };
    await service.save(admin, "stripe", patch); // Deliberately discard the response.
    const recovered = await service.get(admin);
    expect(recovered.integrations.find(item => item.id === "stripe")?.settings.mode).toBe("testing");
    expect(await service.save(admin, "stripe", patch)).toEqual(recovered);
  });

  it("guards effects against disabled mode and testing recipients", async () => {
    await expect(service.assertEnabled("marketing_email", "allowed@example.test")).rejects.toMatchObject({ code: "service_unavailable" });
    await service.save(admin, "marketing_email", {
      mode: { expected: "disabled", value: "testing" },
      testRecipients: { expected: [], value: ["allowed@example.test"] },
    });
    await expect(service.assertEnabled("marketing_email", "allowed@example.test")).resolves.toBeDefined();
    await expect(service.assertEnabled("marketing_email", "other@example.test")).rejects.toMatchObject({ code: "service_unavailable" });
  });

  it.each(["operational_email", "marketing_email"])("rejects malformed %s recipients atomically and preserves valid address preconditions", async id => {
    // Both adapters are configured so missing provider requirements cannot mask recipient validation.
    const configured = createPlatformIntegrations({ pool, environment: "test", superadminEmails: [admin.email], definitions: definitions.map(item => ({ ...item, requirements: [] })) });
    const before = await configured.get(admin);
    await expect(configured.save(admin, id, {
      mode: { expected: "disabled", value: "testing" },
      testRecipients: { expected: [], value: ["valid@example.test", "not-an-email"] },
    })).rejects.toMatchObject({ code: "invalid_input" });
    expect(await configured.get(admin)).toEqual(before);

    const valid = ["Allowed+tag@Example.test", "second@example.test"];
    await configured.save(admin, id, { testRecipients: { expected: [], value: valid } });
    expect((await configured.get(admin)).integrations.find(item => item.id === id)?.settings).toMatchObject({ mode: "disabled", testRecipients: valid });
    await expect(configured.save(admin, id, { testRecipients: { expected: valid, value: ["replacement@example.test"] } })).resolves.toBeDefined();
  });

  it("rejects non-E164 phone recipients atomically even while disabled", async () => {
    const before = await service.get(admin);
    await expect(service.save(admin, "phone", {
      testRecipients: { expected: [], value: ["+393332222222", "3331111111"] },
      monthlyBudgetCents: { expected: 0, value: 100 },
    })).rejects.toMatchObject({ code: "invalid_input" });
    expect(await service.get(admin)).toEqual(before);
    const valid = ["+393332222222"];
    await service.save(admin, "phone", { testRecipients: { expected: [], value: valid } });
    expect((await service.get(admin)).integrations.find(item => item.id === "phone")?.settings).toMatchObject({ mode: "disabled", testRecipients: valid });
    await expect(service.save(admin, "phone", { testRecipients: { expected: valid, value: ["+447700900123"] } })).resolves.toBeDefined();
  });

  it("forbids testing mode in production", async () => {
    const production = createPlatformIntegrations({ pool, environment: "production", superadminEmails: [admin.email], definitions });
    await expect(production.save(admin, "stripe", { mode: { expected: "disabled", value: "testing" } })).rejects.toMatchObject({ code: "invalid_input" });
    expect((await production.get(admin)).environment).toBe("production");
  });

  it("retains durable admission for an uncertain creation after suspension", async () => {
    await service.save(admin, "stripe", { mode: { expected: "disabled", value: "testing" } });
    await service.admit("stripe", "existing-payment-key");
    await service.save(admin, "stripe", { mode: { expected: "testing", value: "disabled" } });
    const restarted = createPlatformIntegrations({ pool, environment: "test", superadminEmails: [admin.email], definitions });
    await expect(restarted.admit("stripe", "existing-payment-key")).resolves.toBeUndefined();
    await expect(restarted.admit("stripe", "new-payment-key")).rejects.toMatchObject({ code: "service_unavailable" });
  });

  it("guards new payment creation but preserves recovery and refunds after suspension", async () => {
    const payment = { id: "payment-one", status: "processing" as const };
    const refund = { id: "refund-one", status: "succeeded" as const };
    const provider = {
      create: vi.fn().mockResolvedValue(payment),
      read: vi.fn().mockResolvedValue(payment),
      cancel: vi.fn().mockResolvedValue({ ...payment, status: "cancelled" }),
      refund: vi.fn().mockResolvedValue(refund),
      readRefund: vi.fn().mockResolvedValue(refund),
    };
    const guarded = guardOrderingPayments(provider, service);
    const input = { orderId: "order-one", totalCents: 1500, key: "existing-payment-key" };
    await expect(guarded.create(input)).rejects.toMatchObject({ code: "service_unavailable" });
    expect(provider.create).not.toHaveBeenCalled();
    await service.save(admin, "stripe", { mode: { expected: "disabled", value: "testing" } });
    await expect(guarded.create(input)).resolves.toEqual(payment);
    await service.save(admin, "stripe", { mode: { expected: "testing", value: "disabled" } });
    await expect(guarded.create(input)).resolves.toEqual(payment);
    await expect(guarded.create({ ...input, key: "new-payment-key" })).rejects.toMatchObject({ code: "service_unavailable" });
    expect(provider.create).toHaveBeenCalledTimes(2);
    await expect(guarded.read(payment.id)).resolves.toEqual(payment);
    await expect(guarded.cancel(payment.id)).resolves.toMatchObject({ status: "cancelled" });
    await expect(guarded.refund({ intentId: payment.id, key: "refund-key", amountCents: 500 })).resolves.toEqual(refund);
    await expect(guarded.readRefund(refund.id)).resolves.toEqual(refund);
    expect(provider.refund).toHaveBeenCalledWith({ intentId: payment.id, key: "refund-key", amountCents: 500 });
  });
});
