// @vitest-environment node
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { databaseSchemaSql } from "../database-schema/schema";
import { createRestaurantTipAccountResolver } from "./restaurant-account";

const database = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
const target = new URL(database);
if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") {
  throw new Error("Il test richiede il database locale pizzaos_individual_test.");
}

describe("conto Connect canonico delle mance", () => {
  const schema = `tip_restaurant_account_${randomUUID().replaceAll("-", "")}`;
  const admin = new Pool({ connectionString: database, connectionTimeoutMillis: 2_000 });
  const pool = new Pool({ connectionString: database, options: `-c search_path=${schema}`, max: 4, connectionTimeoutMillis: 2_000 });
  const accountFor = createRestaurantTipAccountResolver(pool, true);

  async function restaurant(changes: { provisioned?: boolean; ready?: boolean; account?: string | null } = {}) {
    const id = randomUUID();
    const storeId = `store-${id}`;
    const account = changes.account === undefined ? `acct_${id.replaceAll("-", "")}` : changes.account;
    await pool.query(`INSERT INTO pizzaos_restaurant_onboarding
      (id,owner_id,owner_email,details,store_id,provisioned,connect_ready,connect_account_id)
      VALUES($1,$2,$3,'{}',$4,$5,$6,$7)`,
    [id, `owner-${id}`, `${id}@example.test`, storeId, changes.provisioned ?? true, changes.ready ?? true, account]);
    return { storeId, account };
  }

  beforeAll(async () => {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    await pool.query(await databaseSchemaSql());
  });

  afterAll(async () => {
    try { await pool.end(); await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); }
    finally { await admin.end(); }
  });

  it("usa il collegamento onboarding della singola sede anche per lo storico dopo la scadenza del canone", async () => {
    const first = await restaurant();
    const second = await restaurant();
    await expect(accountFor(first.storeId)).resolves.toBe(first.account);
    await expect(accountFor(second.storeId)).resolves.toBe(second.account);
    await expect(accountFor("sede-estranea")).resolves.toBeNull();
  });

  it("non abilita nuovi incassi senza configurazione webhook o senza un conto operativo", async () => {
    const ready = await restaurant();
    await expect(createRestaurantTipAccountResolver(pool, false)(ready.storeId)).resolves.toBeNull();
    for (const changes of [{ provisioned: false }, { ready: false }, { account: null }]) {
      await expect(accountFor((await restaurant(changes)).storeId)).resolves.toBeNull();
    }
  });

  it("rilegge una restrizione del collegamento e il suo successivo ripristino", async () => {
    const { storeId, account } = await restaurant();
    await pool.query("UPDATE pizzaos_restaurant_onboarding SET connect_ready=false WHERE store_id=$1", [storeId]);
    await expect(accountFor(storeId)).resolves.toBeNull();
    await pool.query("UPDATE pizzaos_restaurant_onboarding SET connect_ready=true WHERE store_id=$1", [storeId]);
    await expect(accountFor(storeId)).resolves.toBe(account);
  });

  it("richiede una connessione transazionale per la riserva", async () => {
    await expect(accountFor("sede", undefined, true)).rejects.toThrow("transazione autorevole");
  });

  it("serializza la riserva con la revoca senza bloccare un'altra sede", async () => {
    const { storeId, account } = await restaurant();
    const other = await restaurant();
    const reservation = await pool.connect();
    const revocation = await pool.connect();
    try {
      await reservation.query("BEGIN");
      await expect(accountFor(storeId, reservation, true)).resolves.toBe(account);
      await revocation.query("BEGIN");
      await revocation.query("SET LOCAL lock_timeout='150ms'");
      await revocation.query("UPDATE pizzaos_restaurant_onboarding SET connect_ready=false WHERE store_id=$1", [other.storeId]);
      await revocation.query("COMMIT");
      await revocation.query("BEGIN");
      await revocation.query("SET LOCAL lock_timeout='150ms'");
      await expect(revocation.query("UPDATE pizzaos_restaurant_onboarding SET connect_ready=false WHERE store_id=$1", [storeId]))
        .rejects.toMatchObject({ code: "55P03" });
      await revocation.query("ROLLBACK");
      await reservation.query("COMMIT");
      await pool.query("UPDATE pizzaos_restaurant_onboarding SET connect_ready=false WHERE store_id=$1", [storeId]);
      await expect(accountFor(storeId)).resolves.toBeNull();
    } finally {
      await Promise.all([reservation.query("ROLLBACK"), revocation.query("ROLLBACK")]);
      reservation.release(); revocation.release();
    }
  });

  it("rifiuta la riserva se una revoca già in corso committa prima del lock", async () => {
    const { storeId } = await restaurant();
    const revocation = await pool.connect();
    const reservation = await pool.connect();
    try {
      await revocation.query("BEGIN");
      await revocation.query("UPDATE pizzaos_restaurant_onboarding SET connect_ready=false WHERE store_id=$1", [storeId]);
      await reservation.query("BEGIN");
      const read = accountFor(storeId, reservation, true);
      await revocation.query("COMMIT");
      await expect(read).resolves.toBeNull();
      await reservation.query("COMMIT");
    } finally {
      await Promise.all([revocation.query("ROLLBACK"), reservation.query("ROLLBACK")]);
      revocation.release(); reservation.release();
    }
  });
});
