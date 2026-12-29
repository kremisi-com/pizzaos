// @vitest-environment node
import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { Pool } from "pg";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { migrateDatabase } from "../database-schema";
import { maintain } from "../retention";
import { createPostgresEngagementRepository } from "../customer-engagement/repository";
import { registerCustomerPrivacy } from "./index";

const database = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
const url = new URL(database);
if (!["localhost","127.0.0.1","[::1]"].includes(url.hostname) || url.pathname !== "/pizzaos_individual_test") throw new Error();
const path = "/v1/pilot/customer-privacy";
const queue = "/v1/pilot/restaurant-onboarding/platform/privacy";
const customer = { id: "1", name: "Cliente", email: "one@example.com" };
const root = { id: "3", name: "Admin", email: "admin@example.com" };
const superadmins = [root.email];
let app: ReturnType<typeof Fastify>;
let db: Pool;
let schema: string;
const admit = vi.fn(async () => ({ runId: "simulated" }));
const read = () => app.inject({ url: path + "?expectedCustomerId=1" });
const post = (payload: object) => app.inject({ method: "POST", url: path, payload });
const erase = (storeId: string | null) => ({ kind: "erase", expectedCustomerId: "1", storeId, requestId: randomUUID(),
  confirmScope: storeId ? "store" : "account", forfeitPointsAndCoupons: true });
const run = (apply = true) => maintain(db, { superadmins, apply });
async function record(namespace: string, id: string, store: string, owner: string | null, value: object) {
  await db.query(`INSERT INTO ordering_entity_records(namespace,id,version,document,store_id,customer_id)
    VALUES($1,$2,1,$3,$4,$5)`, ["ordering-" + namespace,id,{ value, sourcePath: [namespace,id], children: {} },store,owner]);
}
beforeEach(async () => {
  admit.mockClear();
  schema = "privacy_" + randomUUID().replaceAll("-", "");
  db = new Pool({ connectionString: database, options: "-c search_path=" + schema });
  await db.query("CREATE SCHEMA " + schema);
  await migrateDatabase(db);
  await db.query(`UPDATE ordering_storage_control SET mode='entities',rollback_open=true;
    INSERT INTO users(email) VALUES('one@example.com'),('other@example.com'),('admin@example.com');
    INSERT INTO sessions("userId",expires,"sessionToken") VALUES(1,now()+interval '1 day','private-session');
    INSERT INTO customer_profiles(customer_id,birth_date,birthday_stores) VALUES('1','29/02','{a,b}');
    INSERT INTO customer_ordering_contacts(customer_id,phone) VALUES('1','111'),('2','222')`);
  for (const id of ["a","b"]) await record("stores", id, id, null, { id });
  app = Fastify();
  registerCustomerPrivacy(app, { pool: db, superadmins, admission: { admit },
    authenticate: async req => req.headers.actor === "guest" ? null : req.headers.actor === "root" ? root : customer });
});
afterEach(async () => {
  await app.close();
  try { await db.query("DROP SCHEMA " + schema + " CASCADE"); }
  finally { await db.end(); }
});

it("revoca tutte le finalità nella sola sede richiesta anche durante un blocco di conservazione", async () => {
  const choices = { email: true, push: true, profiling: true, birthday: { consent: true, dayMonth: "29/02" }, answered: true };
  await db.query("UPDATE customer_retention SET held=true WHERE user_id=1");
  for (const storeId of ["a", "b"]) {
    await db.query("INSERT INTO customer_engagement_documents(kind,id,document) VALUES('preferences',$1,$2)",
      [JSON.stringify([storeId, "1"]), { storeId, customerId: "1", version: 1, history: [], preferences: choices }]);
  }
  const input = erase("a");
  expect((await post(input)).statusCode).toBe(200);
  await post(input);
  await run();
  const rows = await db.query("SELECT document FROM customer_engagement_documents WHERE kind='preferences' ORDER BY id");
  expect(rows.rows[0].document).toMatchObject({
    preferences: { email: false, push: false, profiling: false, birthday: null },
    history: [{ actorId: "1", version: 1, changes: { email: false, push: false, profiling: false, birthday: false } }]
  });
  expect(rows.rows[1].document).toMatchObject({ preferences: choices, history: [] });
});

it("conserva il periodo del premio e gli invii incerti, senza bloccare la cancellazione per quelli conclusi", async () => {
  await db.query(`INSERT INTO customer_engagement_documents(kind,id,document) VALUES
    ('automation-delivery','past','{"storeId":"a","customerId":"1","status":"sent"}'),
    ('automation-delivery','future','{"storeId":"a","customerId":"1","status":"pending"}'),
    ('automation-delivery','expired','{"storeId":"a","customerId":"1","status":"pending","phase":"assigning","leaseUntil":"2020-01-01T10:00:00.000Z","key":null}'),
    ('automation-delivery','reserved','{"storeId":"a","customerId":"1","status":"pending","phase":"assigning","leaseUntil":"2099-01-01T10:00:00.000Z","key":null}'),
    ('automation-delivery','other','{"storeId":"b","customerId":"1","status":"sent"}'),
    ('automation-delivery','open','{"storeId":"a","customerId":"1","status":"uncertain"}'),
    ('customer-of-month-award','month','{"id":"month","storeId":"a","month":"2026-10","customerId":"1","status":"awarded","notification":"sent","points":25,"delivery":{"body":"testo"}}')`);
  const input = erase("a");
  await post(input);
  await run();
  expect((await post(input)).json().status).toBe("review");
  const remaining = await db.query("SELECT id,document FROM customer_engagement_documents ORDER BY id");
  expect(remaining.rows.map(row => row.id)).toEqual(["month", "open", "other", "reserved"]);
  await db.query("DELETE FROM customer_engagement_documents WHERE id='reserved'");
  expect(remaining.rows[0].document).toMatchObject({ month: "2026-10", customerId: null, delivery: null, points: null });
  await db.query("UPDATE customer_engagement_documents SET document=document || '{\"status\":\"skipped\"}'::jsonb WHERE id='open'");
  await run();
  expect((await post(input)).json().status).toBe("done");
});

it("binds access, confirmation and export to the authenticated customer", async () => {
  for (const [id, kind, actor, amountCents] of [["p1", "share", "1", 500], ["p2", "share", "2", 900], ["p3", "balance", "1", 300]] as const) {
    await record("group-payment", id, "a", null, { actor: { id: actor }, kind, amountCents, status: "paid" });
  }
  await record("participant","p","a",null,{ actorId:"2",lines:["other-private"] });
  await record("orderPush-subscriptions","s","a","1",{ active:true,sessionId:"private-session",subscription:{endpoint:"private-host"} });
  expect((await app.inject({ url:path, headers:{ actor:"guest" } })).statusCode).toBe(401);
  expect((await app.inject({ url:path+"?expectedCustomerId=2" })).statusCode).toBe(403);
  const result = await read();
  expect(result.headers["cache-control"]).toContain("no-store");
  expect(result.json().data.profilo.telefono).toBe("111");
  expect(result.json().data.anticipi).toMatchObject([{ importoCentesimi: 500 }]);
  expect(result.body).not.toMatch(/other-private|private-session|private-host|other@example/);
  expect((await post({ ...erase(null), expectedCustomerId:"2" })).statusCode).toBe(403);
  for (const change of [{ forfeitPointsAndCoupons:false },{ confirmScope:"store" },{ storeId:undefined },{ customerId:"2" }])
    expect((await post({ ...erase(null), ...change })).statusCode).toBe(400);
  expect((await read()).json().requests).toEqual([]);
});

it("isolates seats and owners, revokes only personal coupons and points and preserves shared consent", async () => {
  await db.query(`INSERT INTO ordering_entity_wallet_totals VALUES('a','1',50,0),('b','1',22,0),('a','2',55,0);
    INSERT INTO customer_engagement_documents(kind,id,document) VALUES('preferences','a','{"customerId":"1","storeId":"a","preferences":{"email":true}}'),
      ('preferences','b','{"customerId":"1","storeId":"b","preferences":{"email":true}}')`);
  await db.query(`INSERT INTO customer_profile_audit(customer_id,actor_id,birthday_grants,created_at)
      VALUES('1','1','{"stores":["a","b"]}',now());
    INSERT INTO customer_engagement_documents(kind,id,document) VALUES('campaign','sent',
      '{"storeId":"a","campaign":{"customerIds":["1","2"]},"deliveries":[{"customerId":"1","status":"sent"},{"customerId":"2","status":"sent"}]}')`);
  await db.query(`INSERT INTO customer_engagement_documents(kind,id,document) VALUES
    ('review-customer','closed','{"storeId":"a","customerId":"1","pending":null,"history":[{"status":"sent"}]}'),
    ('campaign','draft','{"storeId":"a","campaign":{"revision":3,"status":"draft","customerIds":["1","2"]},"deliveries":[]}')`);
  await record("coupon","shared","a",null,{ id:"shared",customerIds:["1","2"],active:true,revision:0 });
  await record("coupon","mine","a",null,{ id:"mine",customerIds:["1"],active:true,revision:0 });
  await record("storeOffers","a","a",null,{ monthlyAwards:{ mine:{ customerId:"1" }, other:{ customerId:"2" } } });
  await record("offerActivations","activation","a",null,{ principals:["actor:1"] });
  const input = erase("a");
  const results = await Promise.all([post(input),post(input)]);
  expect(results.map(r => r.json().id)).toEqual([input.requestId,input.requestId]);
  expect((await post({ ...input, storeId:"b" })).statusCode).toBe(409);
  const repository = createPostgresEngagementRepository(db);
  await expect(repository.transact("preferences", '["a","1"]', {customerId:"1",storeId:"a"}, () => {}))
    .rejects.toMatchObject({code:"forbidden"});
  const second = erase("a");
  expect((await post(second)).json().id).toBe(input.requestId);
  expect((await read()).json().requests).toMatchObject([{ id: input.requestId, aliases: [second.requestId] }]);
  await run(false);
  expect((await read()).json().data.punti).toHaveLength(2);
  await run();
  expect((await post(second)).json().status).toBe("done");
  expect((await db.query("SELECT FROM ordering_entity_records WHERE id='activation'")).rowCount).toBe(0);
  expect((await db.query("SELECT document#>'{value,monthlyAwards}' awards FROM ordering_entity_records WHERE namespace='ordering-storeOffers'")).rows[0].awards).toEqual({other:{customerId:"2"}});
  const data = (await read()).json();
  expect(data.requests).toMatchObject([{status:"done"}]);
  expect((await db.query("SELECT birthday_grants FROM customer_profile_audit")).rows[0].birthday_grants.stores).toEqual(["b"]);
  expect((await db.query("SELECT document FROM customer_engagement_documents WHERE kind='campaign' AND id='sent'")).rows[0].document)
    .toMatchObject({campaign:{customerIds:["2"]},deliveries:[{customerId:"2"}]});
  expect((await db.query("SELECT FROM customer_engagement_documents WHERE id='closed'")).rowCount).toBe(0);
  expect((await db.query("SELECT document#>'{campaign,customerIds}' ids FROM customer_engagement_documents WHERE id='draft'")).rows[0].ids).toEqual(["2"]);
  expect((await db.query("SELECT document#>'{campaign,revision}' revision FROM customer_engagement_documents WHERE id='draft'")).rows[0].revision).toBe(4);
  expect(data.data.profilo.sediCompleanno).toEqual(["b"]);
  expect(data.data.comunicazioni).toEqual([{sede:"b",preferenze:{email:true}}]);
  expect(data.data.punti).toMatchObject([{sede:"b",saldo:"22"}]);
  expect((await db.query("SELECT balance_points FROM ordering_entity_wallet_totals WHERE customer_id='2'")).rows[0].balance_points).toBe("55");
  expect((await db.query("SELECT document->'value' AS coupon FROM ordering_entity_records WHERE namespace='ordering-coupon' ORDER BY id")).rows)
    .toMatchObject([{coupon:{active:false,customerIds:[]}},{coupon:{active:true,customerIds:["2"]}}]);
});

it("protects reservations and holds then removes the account and its sessions without a browser", async () => {
  await db.query(`UPDATE customer_retention SET held=true WHERE user_id=1;
    INSERT INTO ordering_entity_wallet_totals VALUES('a','1',150,100);
    INSERT INTO ordering_entity_order_index(id,store_id,customer_id,status,payment) VALUES('o','a','1','pending_payment','processing')`);
  expect((await post(erase(null))).statusCode).toBe(200);
  await run();
  expect((await read()).json().requests[0].status).toBe("review");
  expect((await read()).json().data.profilo.compleanno).toBe("29/02");
  await db.query("UPDATE customer_retention SET held=false");
  await run();
  expect((await read()).json().requests[0].status).toBe("waiting");
  expect((await read()).json().data.punti[0].riservati).toBe("100");
  await db.query("UPDATE ordering_entity_wallet_totals SET held_points=0; DELETE FROM ordering_entity_order_index");
  await run();
  await run();
  expect((await read()).statusCode).toBe(401);
  expect((await db.query("SELECT FROM sessions")).rowCount).toBe(0);
  await expect(createPostgresEngagementRepository(db).transact("preferences", '["a","1"]',
    { customerId:"1",storeId:"a" }, () => {})).rejects.toMatchObject({code:"forbidden"});
  expect((await db.query("SELECT customer_id FROM customer_ordering_contacts")).rows).toEqual([{customer_id:"2"}]);
});

it.each([{withdrawal:{id:"receipt"}},{previousContracts:[{receipt:{id:"receipt"}}]}])("preserves withdrawal evidence during erasure %j", async evidence => {
  await record("customerMemberships","m","a","1",{customerId:"1",storeId:"a", status:"expired",plan:{recurring:false},...evidence});
  expect((await post(erase("a"))).statusCode).toBe(200);
  await run();
  expect((await read()).json().requests[0].status).toBe("review");
  expect((await db.query("SELECT document FROM ordering_entity_records WHERE id='m'")).rows[0].document.value).toMatchObject(evidence);
});

it("rolls back failed admission, schedules one cancellation and keeps paid uses until exhaustion", async () => {
  const member = { id:"m", customerId:"1", storeId:"a", status:"active", plan:{recurring:true,orderLimit:2},
    startsAt:"2026-01-01", endsAt:"2099-01-01", cancelAtPeriodEnd:false, reference:"provider-private",uses:{} };
  await record("customerMemberships","m","a","1",member);
  const input = erase(null);
  admit.mockRejectedValueOnce(new Error("unavailable"));
  expect((await post(input)).statusCode).toBe(503);
  expect((await read()).json().requests).toEqual([]);
  expect((await post(input)).statusCode).toBe(200);
  await post(input);
  expect(admit).toHaveBeenCalledTimes(2);
  expect((await db.query("SELECT kind,entity_id,related_id FROM runtime_jobs")).rows).toEqual([{kind:"customer-membership",entity_id:"1",related_id:"a"}]);
  expect((await read()).body).not.toContain("provider-private");
  await run();
  expect((await read()).json().requests[0].status).toBe("review");
  for (const count of [1,2]) {
    const uses = Object.fromEntries(Array.from({ length:count },(_,i)=>[String(i),{ period:member.startsAt,status:"spent" }]));
    await db.query("UPDATE ordering_entity_records SET document=$1 WHERE id='m'", [{ value:{ ...member,cancelAtPeriodEnd:true,uses } }]);
    await run();
    if (count===1) expect((await read()).json().requests[0].status).toBe("waiting");
  }
  expect((await read()).statusCode).toBe(401);
});

it("reserves the exception queue to superadmins and cannot dismiss a hold", async () => {
  const input = {kind:"assistance",expectedCustomerId:"1",storeId:null,requestId:randomUUID()};
  await post(input);
  await post(input);
  expect((await app.inject({url:queue})).statusCode).toBe(403);
  const headers = {actor:"root"};
  const close = (id:string) => app.inject({url:queue,method:"POST",headers,payload:{ id,expected:"review" }});
  expect((await app.inject({url:queue,headers})).json()).toMatchObject([{id:input.requestId,email:customer.email}]);
  expect((await close(input.requestId)).json()).toEqual([]);
  await db.query("UPDATE customer_retention SET held=true");
  const deletion = erase(null);
  await post(deletion);
  await run();
  expect((await close(deletion.requestId)).statusCode).toBe(409);
  expect((await app.inject({url:queue,headers})).json()).toMatchObject([{reason:"hold"}]);
});
