// @vitest-environment node
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import Stripe from "stripe";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { databaseSchemaSql } from "../database-schema/schema";
import { operator, outsider, root } from "../promotions/promotions.test-fixture";
import { createStoreStripeService } from "./service";

const database = process.env.PIZZAOS_TEST_DATABASE_URL;
if (database) {
  const { hostname, pathname } = new URL(database);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(hostname) || pathname !== "/pizzaos_individual_test") {
    throw new Error("Il test richiede il database locale pizzaos_individual_test.");
  }
}

const schema = `store_stripe_${randomUUID().replaceAll("-", "")}`;
const platform = "acct_Platform";
const merchant = "acct_Merchant";
const origin = "http://127.0.0.1:3002";
const storeA = "stripe-a";
const storeB = "stripe-b";
const storeC = "stripe-c";

function stripeFixture() {
  const created = new Map<string, { id: string; metadata: Record<string, string> }>();
  const links: URLSearchParams[] = [];
  let ready = false;
  let loseNextResponse = false;
  const account = (id: string, metadata: Record<string, string> = {}) => ({
    object: "account", id, controller: { fees: { payer: "account" }, stripe_dashboard: { type: "full" } },
    charges_enabled: ready || id === merchant, payouts_enabled: ready || id === merchant,
    capabilities: { card_payments: ready || id === merchant ? "active" : "inactive" },
    details_submitted: ready || id === merchant, metadata
  });
  const stripe = new Stripe("sk_test_fixture", { maxNetworkRetries: 0, httpClient: Stripe.createFetchHttpClient(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input);
    const params = new URLSearchParams(typeof init?.body === "string" ? init.body : "");
    if (url.pathname === "/v1/account") return Response.json(account(platform));
    if (url.pathname === "/v1/accounts" && init?.method === "POST") {
      const key = new Headers(init.headers).get("idempotency-key");
      if (!key) throw new Error("Creazione conto senza idempotenza.");
      expect(params.get("controller[fees][payer]")).toBe("account");
      expect(params.get("controller[stripe_dashboard][type]")).toBe("full");
      const value = created.get(key) ?? { id: `acct_Test${created.size + 1}`, metadata: {
        pizzaosStoreId: params.get("metadata[pizzaosStoreId]") ?? "",
        pizzaosStripeCreation: params.get("metadata[pizzaosStripeCreation]") ?? ""
      } };
      created.set(key, value);
      if (loseNextResponse) {
        loseNextResponse = false;
        return Response.json({ error: { type: "api_error", message: "Risposta simulata persa" } }, { status: 500 });
      }
      return Response.json(account(value.id, value.metadata));
    }
    if (url.pathname === "/v1/accounts") return Response.json({ object: "list", has_more: false, data:
      [...created.values()].map(item => account(item.id, item.metadata)) });
    if (url.pathname.startsWith("/v1/accounts/")) return Response.json(account(url.pathname.split("/").at(-1) ?? ""));
    if (url.pathname === "/v1/account_links") {
      links.push(params);
      return Response.json({ object: "account_link", url: `https://connect.stripe.com/setup/test/${links.length}` });
    }
    throw new Error("Richiesta Stripe inattesa.");
  }) });
  return { stripe, created, links, markReady: () => { ready = true; }, markRestricted: () => { ready = false; },
    loseNextResponse: () => { loseNextResponse = true; } };
}

describe.skipIf(!database)("onboarding Stripe per sede", () => {
  let pool: Pool;
  let owner: Pool;

  beforeAll(async () => {
    owner = new Pool({ connectionString: database });
    await owner.query(`CREATE SCHEMA "${schema}"`);
    pool = new Pool({ connectionString: database, options: `-c search_path=${schema}` });
    await pool.query(await databaseSchemaSql());
    await pool.query("UPDATE ordering_storage_control SET mode='entities' WHERE id=1");
    for (const [store, staff] of [[storeA, operator], [storeB, outsider], [storeC, outsider]] as const) {
      await pool.query("INSERT INTO ordering_entity_records(namespace,id,version,document) VALUES ('ordering-stores',$1,1,'{}')", [store]);
      await pool.query(`INSERT INTO ordering_entity_records(namespace,id,version,document,store_id)
        VALUES ('ordering-memberships',$1,1,$2,$3)`, [`${store}-membership`, { value: { email: staff.email } }, store]);
    }
  });

  afterAll(async () => {
    await pool?.end();
    if (owner) {
      await owner.query(`DROP SCHEMA "${schema}" CASCADE`);
      await owner.end();
    }
  });

  it("riprende una creazione con esito incerto e rinnova il link per lo stesso conto", async () => {
    const fake = stripeFixture();
    let time = Date.now();
    const settings = { pool, stripe: fake.stripe, environment: "test" as const, superadminEmails: [root.email], now: () => new Date(time) };
    const service = createStoreStripeService(settings);
    await expect(service.read(outsider, storeA)).rejects.toMatchObject({ code: "forbidden" });
    await expect(service.setEnabled(operator, storeA, { enabled: true, expectedRevision: 0 })).rejects.toMatchObject({ code: "forbidden" });
    await expect(service.setEnabled(root, storeA, { enabled: true, expectedRevision: 0 })).resolves.toMatchObject({ enabled: true, revision: 1 });
    fake.loseNextResponse();
    await expect(service.startOnboarding(operator, storeA, { requestId: "first" }, origin)).rejects.toMatchObject({ code: "service_unavailable" });
    expect(fake.created.size).toBe(1);
    time += 25 * 60 * 60 * 1000;
    const restarted = createStoreStripeService(settings);
    const results = await Promise.all([
      restarted.startOnboarding(operator, storeA, { requestId: "fresh1" }, origin),
      restarted.startOnboarding(operator, storeA, { requestId: "fresh2" }, origin)
    ]);
    expect(results.every(result => result.redirectUrl.startsWith("https://connect.stripe.com/"))).toBe(true);
    expect(fake.created.size).toBe(1);
    expect(fake.links.map(link => link.get("account"))).toEqual(["acct_Test1", "acct_Test1"]);
    expect(fake.links[0].get("refresh_url")).toBe(`${origin}/operazioni/integrazioni?sede=${storeA}&stripe=refresh`);
    expect(fake.links[0].get("return_url")).toBe(`${origin}/operazioni/integrazioni?sede=${storeA}&stripe=return`);
    await expect(restarted.activeAccount(storeA)).resolves.toBeNull();
    fake.markReady();
    await restarted.accountUpdated("acct_Test1");
    await expect(restarted.activeAccount(storeA)).resolves.toBe("acct_Test1");
    fake.markRestricted();
    await restarted.accountUpdated("acct_Test1");
    await expect(restarted.activeAccount(storeA)).resolves.toBeNull();
  });

  it("adotta con conferma un conto esercente e impedisce l’adozione del conto piattaforma", async () => {
    const fake = stripeFixture();
    const service = createStoreStripeService({ pool, stripe: fake.stripe, environment: "test", superadminEmails: [root.email],
      existingAccounts: new Map([[storeB, merchant], [storeC, platform]]) });
    fake.markReady();
    await expect(service.adoptExisting(root, storeC, { expectedRevision: 0, confirm: true })).rejects.toMatchObject({ code: "invalid_transition" });
    await expect(service.adoptExisting(root, storeB, { expectedRevision: 0, confirm: false })).resolves.toMatchObject({ accountId: merchant });
    await expect(service.activeAccount(storeB)).resolves.toBeNull();
    const { status } = await service.adoptExisting(root, storeB, { expectedRevision: 0, confirm: true });
    await expect(service.activeAccount(storeB)).resolves.toBe(merchant);
    await service.setEnabled(root, storeB, { enabled: false, expectedRevision: status.revision });
    await service.accountUpdated(merchant);
    await expect(service.activeAccount(storeB)).resolves.toBeNull();
    await expect(service.read(outsider, storeB)).resolves.toMatchObject({ enabled: false, readiness: "ready" });
  });
});
