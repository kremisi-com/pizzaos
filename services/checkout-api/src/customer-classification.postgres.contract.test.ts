// @vitest-environment node
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { IndividualActor } from "@pizzaos/domain";
import { activateOrderingEntityStorage, convertOrderingStorage, createEntityOrderingRepository, entityOrderingSchemaSql } from "./entity-ordering-repository";
import { createCustomerDirectory, createPostgresEngagementRepository, engagementSchemaSql } from "./customer-engagement";
import { createOrderingService } from "./ordering-service";
import { root, store, TestPayments } from "./promotions/promotions.test-fixture";
import { projectEntityRealtimeChanges } from "./realtime/entity-repository";

const database = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
const target = new URL(database);
if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") {
  throw new Error("Test consentiti solo sul database locale pizzaos_individual_test.");
}
const schema = `classification_${randomUUID().replaceAll("-", "")}`;
const admin = new Pool({ connectionString: database, connectionTimeoutMillis: 2000 });
const pools = [0, 1].map(() => new Pool({ connectionString: database, options: `-c search_path=${schema}`, connectionTimeoutMillis: 2000 }));
const [first, second] = pools.map(pool => createOrderingService({
  repository: createEntityOrderingRepository(pool, { beforeCommit: projectEntityRealtimeChanges }),
  payments: new TestPayments(), superadminEmails: [root.email], now: () => new Date("2030-01-01T12:00:00Z")
}));

beforeAll(async () => {
  await admin.query(`CREATE SCHEMA "${schema}"`);
  await pools[0].query(await readFile(new URL("./schema.sql", import.meta.url), "utf8"));
  await pools[0].query(engagementSchemaSql);
  await pools[0].query(entityOrderingSchemaSql);
  await pools[0].query("INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,$1)", [
    { stores: {}, memberships: [], orders: {}, idempotency: {}, events: [], cursor: 0 }
  ]);
  const conversion = await convertOrderingStorage(pools[0], { apply: false, environment: "test" });
  await convertOrderingStorage(pools[0], { apply: true, environment: "test", expectedSourceHash: conversion.sourceHash });
  await activateOrderingEntityStorage(pools[0], { environment: "test", expectedSourceHash: conversion.sourceHash, writersStopped: true });
  await first.saveStore(root, store());
  await first.saveStore(root, store("store-b"));
}, 45000);

afterAll(async () => {
  await Promise.all(pools.map(pool => pool.end()));
  try { await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); } finally { await admin.end(); }
}, 10000);

it("conserva tag e regole per sede in transazioni concorrenti e aggiorna la directory", async () => {
  const alice: IndividualActor = { id: "103", name: "Alice", email: "classification@example.test" };
  await pools[0].query("INSERT INTO users(id,name,email) VALUES($1,$2,$3)", [alice.id, alice.name, alice.email]);
  const preferences = createPostgresEngagementRepository(pools[0]);
  const key = JSON.stringify(["store-a", alice.id]);
  const initial = { storeId: "store-a", customerId: alice.id, version: 1, preferences: { email: false, push: false } };
  await preferences.transact("preferences", key, initial, row => { row.preferences.email = true; });
  const a = first.customerClassification!;
  const b = second.customerClassification!;
  await a.saveTag(root, "store-a", "abituali", { expected: null, value: "Clienti abituali" });
  await Promise.all([
    a.saveClassification(root, "store-a", alice.id, { blacklist: { expected: false, value: true } }),
    b.saveClassification(root, "store-a", alice.id, { goldenlist: { expected: false, value: true }, tags: { abituali: { expected: false, value: true } } })
  ]);
  expect((await b.classification(root, "store-a")).customers[alice.id]).toEqual({ blacklist: true, goldenlist: true, tagIds: ["abituali"] });
  expect((await b.classification(root, "store-b")).customers[alice.id]).toBeUndefined();
  expect((await second.customerCatalog!("store-a", alice)).cashAllowed).toBe(false);
  const revision = () => pools[1].query<{ revision: string }>(
    "SELECT revision FROM realtime_revisions WHERE scope_kind='customer' AND scope_id=$1 AND topic='access'", [alice.id]
  ).then(result => Number(result.rows[0]?.revision));
  await preferences.transact("preferences", key, initial, row => { row.preferences.email = false; });
  const directory = createCustomerDirectory(pools[1], second);
  expect((await directory.customers("store-a")).map(actor => actor.id)).toContain(alice.id);
  const before = await revision();
  await b.saveClassification(root, "store-a", alice.id, { blacklist: { expected: true, value: false }, goldenlist: { expected: true, value: false } });
  expect((await second.customerCatalog!("store-a", alice)).cashAllowed).toBeUndefined();
  expect(await revision()).toBeGreaterThan(before);
}, 30000);
