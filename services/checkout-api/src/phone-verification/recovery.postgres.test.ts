// @vitest-environment node
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPhoneVerificationService, phoneVerificationSchemaSql } from "./index";

const database = process.env.PIZZAOS_TEST_DATABASE_URL;
const permitted = database && ["127.0.0.1", "localhost", "[::1]"].includes(new URL(database).hostname) && new URL(database).pathname === "/pizzaos_individual_test";
const actor = { id: "alice", name: "Alice", email: "alice@example.test" };
describe.skipIf(!permitted)("phone verification interrupted check recovery", () => {
  let admin: Pool; let pool: Pool; let schema: string;
  beforeEach(async () => {
    schema = `phone_recovery_${randomUUID().replaceAll("-", "")}`;
    admin = new Pool({ connectionString: database });
    await admin.query(`CREATE SCHEMA "${schema}"`);
    pool = new Pool({ connectionString: database, options: `-c search_path=${schema}` });
    await pool.query("CREATE TABLE customer_ordering_contacts(customer_id text PRIMARY KEY,phone text NOT NULL)");
    await pool.query(phoneVerificationSchemaSql);
  });
  afterEach(async () => { await pool?.end(); if (admin) { await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await admin.end(); } });

  it("keeps fresh checks exclusive, reconciles stale claims, and ignores a late rejected result after approval", async () => {
    let instant = new Date("2030-01-01T12:00:00Z");
    let entered = () => {}; let finish: (value: boolean) => void = () => {};
    const checking = new Promise<void>(resolve => { entered = resolve; });
    const pending = new Promise<boolean>(resolve => { finish = resolve; });
    const check = vi.fn<(id: string, code: string) => Promise<boolean>>().mockImplementationOnce(async () => { entered(); return pending; }).mockResolvedValue(true);
    const status = vi.fn(async () => "pending" as const);
    const provider = { start: async () => ({ id: "VEfixture" }), check, status };
    const integrations = { assertEnabled: async () => ({ monthlyBudgetCents: 100, messageCostCents: 10, maxDailyAttempts: 10 }) };
    const service = createPhoneVerificationService({ pool, provider, integrations, environment: "test", now: () => instant });
    const challenge = await service.start(actor, { requestId: randomUUID(), phone: "+393331234567", expectedPhone: "", channel: "sms" }, "network");
    const original = service.check(actor, challenge.id, "000000").catch(error => error);
    await checking;
    await expect(service.check(actor, challenge.id, "123456")).rejects.toMatchObject({ code: "service_unavailable" });
    expect(await service.get(actor, challenge.id)).toMatchObject({ status: "pending" });
    expect(status).not.toHaveBeenCalled();
    instant = new Date(instant.getTime() + 30_001);
    expect(await service.get(actor, challenge.id)).toMatchObject({ status: "pending" });
    expect(status).toHaveBeenCalledTimes(1);
    expect(await service.check(actor, challenge.id, "123456")).toMatchObject({ status: "approved" });
    finish(false);
    expect(await original).toMatchObject({ code: "invalid_input" });
    expect(await service.get(actor, challenge.id)).toMatchObject({ status: "approved" });
  });

  it("keeps an unprovable provider outcome uncertain even after local code expiry", async () => {
    let instant = new Date("2030-01-01T12:00:00Z");
    const provider = { start: async () => ({ id: "VEfixture" }), check: async () => { throw new Error("lost response"); }, status: async (): Promise<"pending"> => { throw new Error("resource no longer available"); } };
    const integrations = { assertEnabled: async () => ({ monthlyBudgetCents: 100, messageCostCents: 10, maxDailyAttempts: 10 }) };
    const service = createPhoneVerificationService({ pool, provider, integrations, environment: "test", now: () => instant });
    const challenge = await service.start(actor, { requestId: randomUUID(), phone: "+393331234567", expectedPhone: "", channel: "sms" }, "network");
    await expect(service.check(actor, challenge.id, "123456")).rejects.toMatchObject({ code: "service_unavailable" });
    instant = new Date(instant.getTime() + 600_001);
    expect(await service.get(actor, challenge.id)).toMatchObject({ status: "uncertain" });
  });
});
