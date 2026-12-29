// @vitest-environment node
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { expect, it } from "vitest";
import { emptyOrderingState } from "../postgres-repository";
import { snapshot } from "../store-duplication";
import { transferDemo, type TransferCommit } from "./demo-transfer";
import { productionTransferAdapter } from "./transfer-transaction";

it("rolls back missing media and serializes transfer, receipt recovery and registration", async () => {
  const connectionString = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
  const url = new URL(connectionString);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.pathname !== "/pizzaos_individual_test") throw Error();
  const schema = "transfer_" + randomUUID().replaceAll("-", "");
  const pool = new Pool({ connectionString, options: "-c search_path=" + schema });
  try {
    await pool.query(`CREATE SCHEMA ${schema};
      CREATE TABLE pizzaos_restaurant_onboarding(store_id text PRIMARY KEY, owner_id text, details jsonb,
        trial_location text UNIQUE, provisioned boolean);
      CREATE TABLE receipts(demo text PRIMARY KEY, request text UNIQUE, document jsonb)`);
    const state = emptyOrderingState();
    state.stores.demo = { id: "demo", name: "Test", acceptingOrders: true, latitude: 0, longitude: 0,
      ingredients: [], deliveryBands: [], slots: [], products: [], logoImageId: "logo" };
    state.stores.other = { ...state.stores.demo, id: "other" };
    let missing = true;
    const adapter = productionTransferAdapter(pool, {
      async directory() { return []; },
      async lockContext(sql, actor, demoId, request) {
        const receipt = await sql.query<{ document: TransferCommit }>(
          "SELECT document FROM receipts WHERE demo=$1 OR request=$2", [demoId, request]);
        return { sourceTarget: "sandbox", destinationTarget: "production", t024Verified: true,
          authorizedActor: actor, demoId, commercialDemo: true, owner: { id: "owner", verified: true, email: "owner@example.test" },
          address: "Via Roma 1", ambiguous: false, source: snapshot(state, demoId), mediaRevision: "v1",
          receipt: receipt.rows[0]?.document };
      },
      async install(sql, copy, ownerId, location) {
        await sql.query("INSERT INTO pizzaos_restaurant_onboarding VALUES($1,$2,$3,$4,true)",
          [copy.target.id, ownerId, { restaurantName: copy.target.name }, location]);
        return { mediaIds: missing ? [] : copy.media.map(item => item.targetId) };
      },
      async revalidate() { /* All fixture data is local to this transaction. */ },
      async record(sql, receipt) {
        await sql.query("INSERT INTO receipts VALUES($1,$2,$3)", [receipt.demoId, receipt.requestId, receipt]);
      }
    });
    const send = (input: unknown) => transferDemo(adapter, "admin", "demo", input);
    const options = { menu: true, photos: true, branding: true, promotions: false, delivery: false, schedule: false };
    const prepare = async () => {
      const result = await send({ mode: "preview", options });
      if (result.status !== "preview") throw Error();
      return { mode: "apply", options, revision: result.revision, requestId: randomUUID(),
        ownershipVerified: true, promotionsVerified: false };
    };
    const command = await prepare();
    await expect(send(command)).rejects.toThrow();
    expect((await pool.query("SELECT * FROM pizzaos_restaurant_onboarding")).rowCount).toBe(0);
    expect(await send({ mode: "status", requestId: command.requestId })).toEqual({ status: "absent" });
    missing = false;
    const registration = await pool.connect();
    try {
      await registration.query("BEGIN");
      await registration.query("SELECT pg_advisory_xact_lock(hashtext('trial:viaroma1'))");
      const attempt = send(command);
      await registration.query(`INSERT INTO pizzaos_restaurant_onboarding
        VALUES('real','owner','{"restaurantName":"Real"}','viaroma1',false)`);
      await registration.query("COMMIT");
      await expect(attempt).rejects.toThrow();
      await expect(prepare()).rejects.toThrow();
    } finally { registration.release(true); }
    await pool.query("UPDATE pizzaos_restaurant_onboarding SET provisioned=true");
    const link = await prepare();
    const results = await Promise.all([send(link), send(link)]);
    expect(results[0]).toEqual({ status: "linked", storeId: "real", name: "Real" });
    expect(results[1]).toEqual(results[0]);
    expect((await pool.query("SELECT * FROM receipts")).rowCount).toBe(1);
    expect((await pool.query("SELECT * FROM pizzaos_restaurant_onboarding")).rowCount).toBe(1);
    const other = (input: unknown) => transferDemo(adapter, "admin", "other", input);
    await expect(other({ mode: "status", requestId: link.requestId })).rejects.toMatchObject({ statusCode: 409 });
    const another = await other({ mode: "preview", options });
    if (another.status !== "preview") throw Error();
    await expect(other({ ...link, revision: another.revision })).rejects.toMatchObject({ statusCode: 409 });
  } finally {
    try { await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); } finally { await pool.end(); }
  }
}, 30000);
