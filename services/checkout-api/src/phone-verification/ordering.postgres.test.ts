// @vitest-environment node
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { IndividualOrder } from "@pizzaos/domain";
import type { OrderingState } from "../ordering-contract";
import { phoneVerificationSchemaSql } from "./schema";
import { createPhoneVerificationService } from "./index";
import { createPostgresCustomerContacts } from "../customer-contact";
import { assertNewCheckoutContacts } from "./ordering";

const database = process.env.PIZZAOS_TEST_DATABASE_URL;
const permitted = database && ["127.0.0.1", "localhost", "[::1]"].includes(new URL(database).hostname) && new URL(database).pathname === "/pizzaos_individual_test";
const state = (): OrderingState => ({ stores: {}, memberships: [], orders: {}, idempotency: {}, events: [], cursor: 0 });
function order(phone = "+393331111111"): IndividualOrder {
  return { id: "order", customerId: "alice", storeId: "store", method: "cash", status: "awaiting_acceptance", payment: "cash_due",
    contact: { name: "Alice", email: "alice@example.test", phone }, createdAt: new Date().toISOString(), submittedAt: new Date().toISOString(),
    cart: { storeId: "store", lines: [], mode: "pickup", slotId: null, notes: "" },
    quote: { fingerprint: "quote", subtotalCents: 0, deliveryCents: 0, totalCents: 0, slotId: "slot", slotStartsAt: new Date().toISOString(), lines: [] },
    notes: "", acceptanceDeadline: null, reservationExpiresAt: null, reservationReleased: true, unavailableProductIds: [], providerIntentId: null, refundId: null, refundAttempt: 0, revision: 1 };
}
describe.skipIf(!permitted)("phone ownership in the authoritative order commit", () => {
  let admin: Pool; let pool: Pool; let schema: string;
  beforeEach(async () => {
    schema = `phone_order_${randomUUID().replaceAll("-", "")}`;
    admin = new Pool({ connectionString: database });
    await admin.query(`CREATE SCHEMA "${schema}"`);
    pool = new Pool({ connectionString: database, options: `-c search_path=${schema}` });
    await pool.query("CREATE TABLE customer_ordering_contacts(customer_id text PRIMARY KEY,phone text NOT NULL)");
    await pool.query("INSERT INTO customer_ordering_contacts VALUES('alice','+393331111111')");
    await pool.query(phoneVerificationSchemaSql);
  });
  afterEach(async () => { await pool?.end(); if (admin) { await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await admin.end(); } });

  it.each(["sms", "whatsapp"] as const)("admits checkout only after saving the verified %s phone", async channel => {
    await pool.query("CREATE TABLE realtime_revisions(scope_kind text,scope_id text,topic text,value_hash text,revision bigint DEFAULT 1,PRIMARY KEY(scope_kind,scope_id,topic))");
    const actor = { id: "alice", name: "Alice", email: "alice@example.test" };
    const phone = "+393332222222";
    const expectedPhone = "+393331111111";
    let received = "";
    const service = createPhoneVerificationService({
      pool, environment: "test", otpSecret: "x".repeat(32),
      integrations: { assertEnabled: async () => ({ maxDailyAttempts: 2, monthlyBudgetCents: 20, messageCostCents: 10 }) },
      whatsapp: { send: async (_, code) => { received = code; return { id: "meta" }; } },
      provider: { start: async () => { received = "012345"; return { id: "sms" }; }, check: async (id, code) => id === "sms" && code === received },
    });
    const verification = await service.start(actor, { phone, expectedPhone, channel, requestId: randomUUID() }, "network");
    const contacts = createPostgresCustomerContacts(pool, { environment: "test" });
    const save = () => contacts.save(actor.id, { phone }, expectedPhone, verification.id);
    await expect(save()).rejects.toMatchObject({ code: "invalid_input" });
    expect(await service.check(actor, verification.id, received)).toMatchObject({ status: "approved" });
    const connection = await pool.connect();
    const guard = () => assertNewCheckoutContacts(connection, { before: state(), after: { ...state(), orders: { order: order(phone) } }, now: new Date() });
    try {
      await expect(guard()).rejects.toMatchObject({ code: "invalid_input" });
      await save(); // Discard response and recover from the authoritative contact.
      expect(await contacts.get(actor.id)).toMatchObject({ phone, verificationStatus: "verified" });
      await expect(save()).resolves.toMatchObject({ phone });
      expect((await pool.query("SELECT revision FROM realtime_revisions")).rows).toEqual([{ revision: "1" }]);
      await expect(guard()).resolves.toBeUndefined();
      await expect(service.check(actor, verification.id, received)).rejects.toMatchObject({ code: "invalid_input" });
    } finally { connection.release(); }
  });

  it("allows a preexisting legacy account contact but rejects an arbitrary new checkout phone", async () => {
    const connection = await pool.connect();
    try {
      await connection.query("BEGIN");
      await expect(assertNewCheckoutContacts(connection, { before: state(), after: { ...state(), orders: { order: order() } }, now: new Date() })).resolves.toBeUndefined();
      await expect(assertNewCheckoutContacts(connection, { before: state(), after: { ...state(), orders: { order: order("+393339999999") } }, now: new Date() })).rejects.toMatchObject({ code: "invalid_input" });
      await connection.query("ROLLBACK");
    } finally { connection.release(); }
  });

  it("does not block recovery of an existing economic attempt after the contact changed", async () => {
    const original = order("+393339999999");
    const connection = await pool.connect();
    try {
      await expect(assertNewCheckoutContacts(connection, { before: { ...state(), orders: { order: original } }, after: { ...state(), orders: { order: { ...original, revision: 2 } } }, now: new Date() })).resolves.toBeUndefined();
    } finally { connection.release(); }
  });

  it("qualifies newly frozen group checkout atomically and preserves frozen recovery", async () => {
    const group = { frozen: { actor: { id: "alice" }, input: { phone: "+393339999999" } } };
    const before: OrderingState & { groups: Record<string, typeof group> } = { ...state(), groups: {} };
    const after = { ...state(), groups: { group } };
    const connection = await pool.connect();
    try {
      await connection.query("BEGIN");
      await expect(assertNewCheckoutContacts(connection, { before, after, now: new Date() })).rejects.toMatchObject({ code: "invalid_input" });
      await connection.query("ROLLBACK");
      const original = { ...order("+393339999999"), settlement: { groupId: "group", prepaidCents: 0, remainingCents: 0, paidCents: 0, cashDueCents: 0, refundedCents: 0, refundPendingCents: 0, refundFailedCents: 0 } };
      await expect(assertNewCheckoutContacts(connection, { before: after, after: { ...after, orders: { order: original } }, now: new Date() })).resolves.toBeUndefined();
    } finally { connection.release(); }
  });

  it("holds the account lock until commit, preventing a concurrent contact change during creation", async () => {
    const first = await pool.connect(); const second = await pool.connect();
    try {
      await first.query("BEGIN");
      await assertNewCheckoutContacts(first, { before: state(), after: { ...state(), orders: { order: order() } }, now: new Date() });
      await second.query("BEGIN");
      const locked = await second.query<{ acquired: boolean }>("SELECT pg_try_advisory_xact_lock(hashtextextended('customer-profile:alice',0)) AS acquired");
      expect(locked.rows[0]?.acquired).toBe(false);
      await first.query("COMMIT");
      const released = await second.query<{ acquired: boolean }>("SELECT pg_try_advisory_xact_lock(hashtextextended('customer-profile:alice',0)) AS acquired");
      expect(released.rows[0]?.acquired).toBe(true);
      await second.query("ROLLBACK");
    } finally { first.release(); second.release(); }
  });

  it("backfills historical contacts once and does not qualify future unverified inserts on repeated migration", async () => {
    await pool.query("CREATE TABLE ordering_entity_records(id text,namespace text,customer_id text,document jsonb)");
    await pool.query("DELETE FROM phone_verification_migrations");
    await pool.query("INSERT INTO ordering_entity_records VALUES('older','ordering-orders','bob',$1),('newer','ordering-orders','bob',$2)", [JSON.stringify({ value: { contact: { phone: "3331111111" }, createdAt: "2026-01-01" } }), JSON.stringify({ value: { contact: { phone: "3332222222" }, createdAt: "2026-02-01" } })]);
    await pool.query(phoneVerificationSchemaSql);
    expect((await pool.query("SELECT phone,verification_status FROM customer_ordering_contacts WHERE customer_id='bob'")).rows[0]).toEqual({ phone: "3332222222", verification_status: "legacy" });
    await pool.query("INSERT INTO customer_ordering_contacts(customer_id,phone) VALUES('new','3339999999')");
    await pool.query(phoneVerificationSchemaSql);
    expect((await pool.query("SELECT verification_status FROM customer_ordering_contacts WHERE customer_id='new'")).rows[0]?.verification_status).toBe("missing");
  });
});
