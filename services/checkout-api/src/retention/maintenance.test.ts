// @vitest-environment node
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { migrateDatabase } from "../database-schema";
import { readOperationalEmailConfiguration } from "../operational-emails";
import { maintain } from "./index";

const database = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
const url = new URL(database);
if (!["localhost","127.0.0.1","[::1]"].includes(url.hostname) || url.pathname !== "/pizzaos_individual_test") throw new Error();
let db: Pool;
let schema: string;
beforeEach(async () => {
  schema = "retention_" + randomUUID().replaceAll("-", "");
  db = new Pool({ connectionString: database, options: "-c search_path=" + schema });
  await db.query("CREATE SCHEMA " + schema);
  await migrateDatabase(db);
  await db.query("UPDATE ordering_storage_control SET mode='entities',rollback_open=true");
});
afterEach(async () => {
  try { await db.query("DROP SCHEMA " + schema + " CASCADE"); }
  finally { await db.end(); }
});
const options = { apply: true, superadmins: ["root@example.com"] };
const run = (apply = true) => maintain(db, { ...options, apply });
async function record(namespace: string, id: string, value: unknown, order?: string, group?: string) {
  await db.query(`INSERT INTO ordering_entity_records(namespace,id,version,document,store_id,order_id,group_id)
    VALUES($1,$2,1,$3,'a',$4,$5)`, ["ordering-" + namespace, id, { value, children: {}, sourcePath: [namespace, id] }, order, group]);
}
async function read(id: string) {
  return (await db.query("SELECT document->'value' v FROM ordering_entity_records WHERE id=$1", [id])).rows[0]?.v;
}

it("purges legacy and expired points across copies without removing text, live deliveries or new points", async () => {
  const point = { text: "via A", latitude: 45, longitude: 9 };
  const expired = { ...point, coordinatesAt: Date.now() - 14 * 86400000 };
  const recent = { ...point, coordinatesAt: Date.now() - 86400000 };
  await db.query(`INSERT INTO ordering_entity_order_index(id,store_id,customer_id,status,payment,group_id)
    VALUES ('o','a','1','completed','paid','g'),('active','a','2','out_for_delivery','cash_due',NULL);
    INSERT INTO ordering_entity_group_index(id,store_id,status,order_id) VALUES('g','a','submitted','o')`);
  await record("orders","o",{ cart: { address: point }, contact: { phone: "123" } }, "o");
  await record("groups","g",{ frozen: { input: { address: expired } }, fulfillment: { address: expired } }, "o", "g");
  await record("orders","active",{ cart: { address: expired } }, "active");
  await record("groups","new",{ fulfillment: { address: recent } });
  expect(await run(false)).toMatchObject({ coordinates: 2 });
  expect((await read("o")).cart.address).toEqual(point);
  expect(await run()).toMatchObject({ coordinates: 2 });
  expect(await read("o")).toEqual({ cart: { address: { text: "via A" } }, contact: { phone: "123" } });
  expect((await read("g")).frozen.inputDigest).toHaveLength(64);
  expect(JSON.stringify(await read("g"))).not.toMatch(/latitude|longitude|coordinatesAt/);
  expect((await read("active")).cart.address).toEqual(expired);
  expect((await read("new")).fulfillment.address).toEqual(recent);
  expect(await run()).toMatchObject({ coordinates: 0 });
  await db.query("UPDATE ordering_entity_order_index SET status='completed' WHERE id='active'");
  expect(await run()).toMatchObject({ coordinates: 1 });
});

it("limits notices to the exact test list and invalidates late confirmation after an email change", async () => {
  await db.query(`INSERT INTO users(email) VALUES('ok@example.com'),('no@example.com');
    UPDATE customer_retention SET active_at=now()-interval '25 months'`);
  const send = vi.fn(async () => { await db.query("UPDATE users SET email='new@example.com' WHERE id=1"); });
  const mail = { ...readOperationalEmailConfiguration({ PIZZAOS_ENVIRONMENT: "test", OPERATIONAL_EMAIL_MODE: "test",
    OPERATIONAL_EMAIL_FROM: "sender@example.com", OPERATIONAL_EMAIL_TEST_RECIPIENTS: "ok@example.com" }), sender: { send } };
  expect(await maintain(db, { ...options, mail: { ...mail, mode: "test_open" } })).toMatchObject({ configurationMissing: 2 });
  expect(await maintain(db, { ...options, mail: { ...mail, testRecipients: [] } })).toMatchObject({ configurationMissing: 2 });
  expect(send).not.toHaveBeenCalled();
  expect(await maintain(db, { ...options, mail })).toMatchObject({ confirmed: 0, configurationMissing: 1 });
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ to: "ok@example.com" }));
  expect((await db.query("SELECT FROM customer_retention WHERE warned_at IS NOT NULL OR warning_id IS NOT NULL")).rowCount).toBe(0);
});

it("erases the profile, birthday authorizations and their history on a confirmed deletion", async () => {
  await db.query(`INSERT INTO users(email) VALUES('remove@example.com');
    INSERT INTO customer_profiles(customer_id,birth_date,birthday_platform,birthday_stores) VALUES('1','29/02',true,'{a}');
    INSERT INTO customer_profile_audit(customer_id, actor_id, birth_date,created_at) VALUES ('1','1','29/02',now())`);
  const request = { userId: 1, email: "remove@example.com" };
  expect(await maintain(db,{ ...options, request })).toMatchObject({ accounts: 1 });
  expect((await db.query("SELECT FROM customer_profiles UNION ALL SELECT FROM customer_profile_audit")).rowCount).toBe(0);
  expect(await maintain(db,{ ...options, request })).toMatchObject({ accounts: 0 });
});

it("starts unknown activity today, protects operators and cancels warning on login", async () => {
  await db.query(`INSERT INTO users(email) VALUES('customer@example.com'),('root@example.com'),('rider@example.com'),('hold@example.com'),('new@example.com');
    UPDATE customer_retention SET active_at=now()-interval '25 months',held=user_id=4 WHERE user_id<>5;`);
  await record("delivery-riders", "r", { email: "Rider@example.com" });
  const send = vi.fn(async () => {});
  const mail = { mode: "live", environment: "production", from: "sender@example.com", sender: { send } } as const;
  expect(await maintain(db, { ...options, mail, apply: false })).toMatchObject({ warnings: 1, confirmed: 0 });
  expect(send).not.toHaveBeenCalled();
  expect(await maintain(db, { ...options, mail })).toMatchObject({ warnings: 1, confirmed: 1 });
  expect(await run()).toMatchObject({ accounts: 0, warnings: 0 });
  await db.query(`INSERT INTO sessions("userId",expires,"sessionToken") VALUES(1,now()+interval '1 day','session')`);
  expect((await db.query("SELECT warned_at,warning_id FROM customer_retention WHERE user_id=1")).rows[0]).toEqual({ warned_at: null, warning_id: null });
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining("Per assistenza scrivi a info@pizzaos.app.") }));
});

it("requires both deadlines, never replays an uncertain email and removes only eligible profiles", async () => {
  await db.query(`INSERT INTO users(email) VALUES('a@example.com'),('b@example.com'),('c@example.com');
    UPDATE customer_retention SET active_at=now()-interval '23 months 1 day';
    INSERT INTO customer_ordering_contacts VALUES('1','123'),('2','234')`);
  const send = vi.fn(async () => { throw new Error("uncertain"); });
  await expect(maintain(db, { ...options, mail: { mode: "live", environment: "production", from: "sender@example.com", sender: { send } } })).rejects.toThrow("uncertain");
  expect(await run()).toMatchObject({ uncertain: 3, accounts: 0 });
  await db.query(`UPDATE customer_retention SET warned_at=now()-interval '31 days' WHERE user_id<=2;
    UPDATE customer_retention SET active_at=now()-interval '24 months 1 day' WHERE user_id=1`);
  expect(await run()).toMatchObject({ accounts: 1 });
  expect((await db.query("SELECT customer_id FROM customer_ordering_contacts")).rows).toEqual([{ customer_id: "2" }]);
  expect(await run()).toMatchObject({ accounts: 0 });
});

it("separates order contacts, group copies, economic history and later refunds", async () => {
  await db.query(`INSERT INTO ordering_entity_order_index(id,store_id,customer_id,status,payment,group_id) VALUES('o','a','1','completed','paid','g');
    INSERT INTO ordering_entity_group_index(id,store_id,status,order_id) VALUES('g','a','submitted','o');
    INSERT INTO ordering_entity_note_retention VALUES('a','o',now()-interval '91 days',now());
    INSERT INTO order_note_holds VALUES('a','o',now());
    INSERT INTO ordering_entity_retention_clock VALUES('payment','o','paid',now());
    INSERT INTO customer_ordering_contacts VALUES('1','123')`);
  await record("orders","o",{ contact: { phone: "123", name: "test", email: "e" }, cart: { address: { text: "street" } },
    customerId: "1", quote: { totalCents: 500 }, providerIntentId: "pi" }, "o");
  await record("groups","g",{ frozen: { input: { phone: "456" }, cart: { address: "copy" } }, fulfillment: { address: "another" } }, "o","g");
  expect(await run()).toMatchObject({ contacts: 0 });
  await db.query("DELETE FROM order_note_holds");
  expect(await run(false)).toMatchObject({ contacts: 1 });
  expect((await read("o")).contact.phone).toBe("123");
  expect(await run()).toMatchObject({ contacts: 1, histories: 0, payments: 0 });
  expect(await read("o")).toMatchObject({ contact: { phone: "", name: "test" }, cart: {} });
  expect((await read("o")).cart.address).toBeUndefined();
  expect((await read("g")).frozen.inputDigest).toHaveLength(64);
  expect(JSON.stringify(await read("g"))).not.toMatch(/copy|another|456/);
  await db.query("UPDATE ordering_entity_note_retention SET closed_at=now()-interval '25 months'");
  expect(await run()).toMatchObject({ contacts: 0, histories: 1, payments: 0 });
  expect(await read("o")).toMatchObject({ contact: { email: "", name: "" }, providerIntentId: "pi" });
  await db.query("UPDATE ordering_entity_retention_clock SET observed_at=now()-interval '25 months' WHERE kind='payment'");
  await record("group-payment","share",{ status: "refunded", providerId: "keep" }, "o", "g");
  await db.query("INSERT INTO ordering_entity_retention_clock VALUES('shares','g','refunded',now()-interval '25 months')");
  expect(await run()).toMatchObject({ payments: 0 });
  expect((await read("share")).providerId).toBe("keep");
  await db.query("UPDATE ordering_entity_records SET document=jsonb_set(document,'{value,orderId}',to_jsonb('o'::text)) WHERE id='share'");
  expect(await run()).toMatchObject({ histories: 0, payments: 1 });
  expect(await read("o")).toMatchObject({ providerIntentId: null, quote: { totalCents: 500 } });
  expect((await db.query("SELECT phone FROM customer_ordering_contacts")).rows[0].phone).toBe("123");
});

it("expires abandoned groups only after observed inactivity, preserving payments and newer revisions", async () => {
  for (const id of ["old","new","paid"]) {
    await record("groups",id,{ revision: 1, status: "open", fulfillment: { address: "private" } },undefined,id);
    await db.query("INSERT INTO ordering_entity_group_index(id,store_id,status) VALUES($1,'a','open')",[id]);
  }
  await record("group-payment","share",{ status: "paid" },undefined,"paid");
  expect(await run()).toMatchObject({ groups: 0 });
  await db.query("UPDATE ordering_entity_retention_clock SET observed_at=now()-interval '8 days' WHERE id<>'new'");
  expect(await run()).toMatchObject({ groups: 1 });
  expect((await read("old")).fulfillment).toBeUndefined();
  expect((await read("paid")).status).toBe("open");
  expect(await run()).toMatchObject({ groups: 0 });
});

it("respects canonical locks and rolls back an earlier purge on invalid records", async () => {
  await record("operationalEmails-messages","email",{ status: "sent", id: "email", text: "private", recipient: "recipient", sentAt: "2020-01-01" });
  await record("coupon","coupon",{ public: false, customerIds: ["1"], endsAt: "invalid" });
  await expect(run()).rejects.toThrow();
  expect((await read("email")).text).toBe("private");
  await db.query("DELETE FROM ordering_entity_records WHERE id='coupon'");
  const writer = await db.connect();
  try {
    await writer.query("BEGIN");
    await writer.query("SELECT FROM ordering_storage_control FOR SHARE");
    const concurrent = run();
    await writer.query("UPDATE ordering_storage_control SET writes_paused=true");
    await writer.query("COMMIT");
    await expect(concurrent).rejects.toThrow("Storage unavailable");
    expect((await read("email")).text).toBe("private");
  } finally { writer.release(); }
  await db.query("UPDATE ordering_storage_control SET writes_paused=false");
  expect(await run()).toMatchObject({ emailReceipts: 1 });
  expect(await read("email")).toMatchObject({ recipient: "", text: "", status: "sent" });
  expect(await run()).toMatchObject({ emailReceipts: 0 });
});

it("protects a submitted participant, campaigns and a hold committed by another session", async () => {
  await db.query(`INSERT INTO users(email) VALUES('member@example.com'),('recipient@example.com'),('draft@example.com');
    INSERT INTO customer_engagement_documents VALUES('campaign','c','{"deliveries":[{"customerId":"2","status":"uncertain"}]}',now());
    INSERT INTO customer_engagement_documents VALUES('campaign','d','{"campaign":{"customerIds":["3"]},"deliveries":[]}',now());
    INSERT INTO ordering_entity_order_index(id,store_id,customer_id,status,payment,group_id) VALUES('held','a','7','completed','paid','group');
    INSERT INTO ordering_entity_note_retention VALUES('a','held',now()-interval '91 days',now())`);
  await record("orders","held",{ contact: { phone: "keep" } },"held");
  await record("participant","member",{ actorId: "1" },undefined,"group");
  const owner = await db.connect();
  try {
    await owner.query("BEGIN");
    await owner.query("UPDATE customer_retention SET held=true WHERE user_id=1");
    const concurrent = run();
    await owner.query("COMMIT");
    expect(await concurrent).toMatchObject({ contacts: 0 });
  } finally { owner.release(); }
  expect(await maintain(db, { ...options, request: { userId: 2, email: "recipient@example.com" } })).toMatchObject({ accounts: 0, protectedAccounts: 1 });
  expect(await maintain(db, { ...options, request: { userId: 3, email: "draft@example.com" } })).toMatchObject({ accounts: 0, protectedAccounts: 1 });
  expect((await read("held")).contact.phone).toBe("keep");
});

it("protects unsent messages and unconfirmed verification, retires only expired personal coupons", async () => {
  await db.query(`INSERT INTO phone_verifications(id,customer_id,request_id,phone,expected_phone,channel,status,environment,ip_hash,reserved_cents,created_at,expires_at,resend_at)
    SELECT status,'1',status,'x','x','sms',status,'test','hash',0,now()-interval '91 days',now()-interval '90 days',now()
    FROM unnest(ARRAY['approved','uncertain']) status`);
  await record("coupon","old",{ public: false, customerIds: ["1"], active: true, endsAt: "2020-01-01", revision: 1 });
  await record("coupon","new",{ public: false, customerIds: ["1"], active: true, endsAt: "2099-01-01", revision: 1 });
  await record("operationalEmails-messages","pending",{ status: "pending", text: "keep" });
  await record("operationalEmails-messages","recent",{ status: "sent", text: "erase", recipient: "keep", sentAt: new Date(Date.now()-31*86400000).toISOString() });
  expect(await run()).toMatchObject({ phones: 1, coupons: 1, emailBodies: 1, emailReceipts: 0 });
  expect((await read("pending")).text).toBe("keep");
  expect(await read("recent")).toMatchObject({ text: "", recipient: "keep" });
  expect((await read("new")).active).toBe(true);
  expect(await read("old")).toMatchObject({ active: false, customerIds: [] });
  expect((await db.query("SELECT status FROM phone_verifications")).rows).toEqual([{ status: "uncertain" }]);
});
