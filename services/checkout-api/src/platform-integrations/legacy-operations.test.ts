// @vitest-environment node
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPlatformIntegrations, platformIntegrationSchemaSql } from "./index";
import { platformLegacyOperationSchemaSql } from "./legacy-operations";

const database = process.env.PIZZAOS_TEST_DATABASE_URL;
const permitted = database && ["127.0.0.1", "localhost", "[::1]"].includes(new URL(database).hostname) && new URL(database).pathname === "/pizzaos_individual_test";
describe.skipIf(!permitted)("pre-admission Stripe operation migration", () => {
  let admin: Pool; let pool: Pool; let schema: string;
  beforeEach(async () => {
    schema = `integration_legacy_${randomUUID().replaceAll("-", "")}`;
    admin = new Pool({ connectionString: database });
    await admin.query(`CREATE SCHEMA "${schema}"`);
    pool = new Pool({ connectionString: database, options: `-c search_path=${schema}` });
    await pool.query(platformIntegrationSchemaSql);
    await pool.query("CREATE TABLE ordering_entity_records(id text,namespace text,document jsonb)");
    await pool.query("CREATE TABLE delivery_tips(id uuid,stripe_account text,phase text)");
    await pool.query("CREATE TABLE pizzaos_restaurant_onboarding(id text,paid_initial boolean,customer_id text,checkout_id text)");
  });
  afterEach(async () => { await pool?.end(); if (admin) { await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await admin.end(); } });
  async function entity(namespace: string, value: Record<string, unknown>) {
    await pool.query("INSERT INTO ordering_entity_records VALUES($1,$2,$3)", [randomUUID(), namespace, { value }]);
  }
  it("inventories exact pending order, addition, share, membership, tip and Grow keys", async () => {
    await entity("ordering-orders", { id: "order", method: "card", status: "pending_payment", stripeAccount: "acct_original" });
    await entity("ordering-orders", { id: "finished", method: "card", status: "completed" });
    await entity("ordering-orders", { id: "cash", method: "cash", status: "awaiting_acceptance" });
    await entity("ordering-addition", { id: "addition", method: "card", payment: "processing" });
    await entity("ordering-group-payment", { key: "group-share:original", method: "card", kind: "share", status: "requires_action", stripeAccount: "acct_original" });
    await entity("ordering-customerMemberships", { customerId: "customer", storeId: "store", purchaseRequestId: "purchase", status: "pending" });
    const tip = randomUUID();
    await pool.query("INSERT INTO delivery_tips VALUES($1,'acct_original','pending')", [tip]);
    await pool.query("INSERT INTO pizzaos_restaurant_onboarding VALUES('grow',false,'cus_original',NULL),('not-started',false,NULL,NULL)");
    await pool.query(platformLegacyOperationSchemaSql);
    const keys = (await pool.query<{ operation_key: string }>("SELECT operation_key FROM pizzaos_platform_integration_legacy_operations ORDER BY operation_key")).rows.map(row => row.operation_key);
    expect(keys).toEqual(["grow-checkout:grow:first", "membership:customer:store:purchase", "order:acct_original:group-share:original", "order:acct_original:payment:order", "order:platform:addition:addition", `tip:acct_original:${tip}`]);
  });
  it("keeps recovery possible while disabled but never qualifies attempts created after the migration", async () => {
    await entity("ordering-orders", { id: "original", method: "card", status: "pending_payment" });
    await pool.query(platformLegacyOperationSchemaSql);
    await entity("ordering-orders", { id: "new", method: "card", status: "pending_payment" });
    await pool.query(platformLegacyOperationSchemaSql);
    const integrations = createPlatformIntegrations({ pool, environment: "test", superadminEmails: [], definitions: [{ id: "stripe", label: "Stripe", requirements: [], defaults: { mode: "disabled", testRecipients: [], monthlyBudgetCents: 0, messageCostCents: 0, maxDailyAttempts: 0 } }] });
    await expect(integrations.admit("stripe", "order:platform:payment:original")).resolves.toBeUndefined();
    await expect(integrations.admit("stripe", "order:platform:payment:new")).rejects.toMatchObject({ code: "service_unavailable" });
    expect((await pool.query("SELECT environment FROM pizzaos_platform_integration_operations WHERE operation_key='order:platform:payment:original'")).rows[0]?.environment).toBe("test");
  });
});
