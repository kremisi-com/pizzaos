// @vitest-environment node
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createPostgresOrderingRepository } from "../postgres-repository";
import { createOperationalEmailServices } from "../operational-emails";
import { createGroupOrderingService } from "../group/group-service";
import { withOrderPush } from "../order-push";
import type { OrderingPayments } from "../ordering-contract";
import { ACCEPTANCE_DATE, createAcceptanceSessions, createAcceptanceSnapshot } from "./acceptance-fixture";

const schema = `getter_contract_${randomUUID().replaceAll("-", "")}`;
let admin: Pool; let pool: Pool;
const beforeCommit = vi.fn(async () => {});
const noProvider = vi.fn(async (): Promise<never> => { throw new Error("Provider forbidden in getter regression."); });
const payments: OrderingPayments = { create: noProvider, read: noProvider, cancel: noProvider, refund: noProvider, readRefund: noProvider };
beforeAll(async () => {
  const connectionString = process.env.PIZZAOS_TEST_DATABASE_URL;
  if (!connectionString || new URL(connectionString).pathname !== "/pizzaos_individual_test") throw new Error("Dedicated PostgreSQL test database required.");
  admin = new Pool({ connectionString }); await admin.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ connectionString, options: `-c search_path=${schema},public` });
  await pool.query(await readFile(new URL("../schema.sql", import.meta.url), "utf8"));
});
beforeEach(async () => {
  const state = createAcceptanceSnapshot();
  state.orders = { "benchmark-order-0": state.orders["benchmark-order-0"] };
  state.groups = { "benchmark-group-0": state.groups["benchmark-group-0"] };
  state.operationalEmails.messages = state.operationalEmails.messages.slice(0, 5);
  await pool.query("INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET snapshot=EXCLUDED.snapshot", [JSON.stringify(state)]);
  beforeCommit.mockClear(); noProvider.mockClear();
});
afterAll(async () => { await pool?.end(); if (admin) { await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await admin.end(); } });
function setup() {
  const repository = createPostgresOrderingRepository(pool, { beforeCommit });
  const operational = createOperationalEmailServices({ repository: withOrderPush(repository), payments, superadminEmails: [],
    activateOrderCalendar: true, now: () => new Date(ACCEPTANCE_DATE), email: { mode: "test", environment: "test", sender: { send: noProvider } } });
  return { ...operational, groups: createGroupOrderingService({ repository: operational.repository, ordering: operational.service, payments }) };
}
async function version() { return (await pool.query<{ snapshot_version: string }>("SELECT snapshot_version FROM individual_ordering_state WHERE id=1")).rows[0].snapshot_version; }

it("pure authenticated getters preserve the exact committed version and never enter write hooks or providers", async () => {
  const api = setup(); const sessions = createAcceptanceSessions(); const initial = await version();
  await api.service.session(sessions[0].actor);
  expect(await api.service.orders(sessions[4].actor)).toHaveLength(1);
  await api.service.events(sessions[4].actor, 0);
  await api.service.menu?.workspace(sessions[0].actor, "benchmark-store-a");
  await api.service.menu?.preferences(sessions[4].actor);
  expect((await api.emails.list(sessions[0].actor, "benchmark-store-a")).messages).toHaveLength(5);
  await api.delivery.session(sessions[2].actor);
  await api.delivery.deliveries(sessions[2].actor);
  await api.analytics.report(sessions[0].actor, { storeId: "benchmark-store-a", period: "today" });
  await api.groups.read({ actor: null, capability: sessions[16].capability }, "benchmark-group-0");
  expect(await version()).toBe(initial); expect(beforeCommit).not.toHaveBeenCalled(); expect(noProvider).not.toHaveBeenCalled();
});

it("the first catalog read still commits the required calendar migration and later reads are pure", async () => {
  const api = setup(); const initial = await version();
  await api.service.catalog("benchmark-store-a");
  const migrated = await version(); expect(migrated).not.toBe(initial); expect(beforeCommit).toHaveBeenCalledTimes(1);
  const saved = await pool.query<{ schedule: object }>("SELECT snapshot->'stores'->'benchmark-store-a'->'orderSchedule' AS schedule FROM individual_ordering_state WHERE id=1");
  expect(saved.rows[0].schedule).toBeTruthy();
  await api.service.catalog("benchmark-store-a");
  expect(await version()).toBe(migrated); expect(beforeCommit).toHaveBeenCalledTimes(1);
});

it("a guest logging in still binds identity under the write transaction, then subsequent group reads are pure", async () => {
  const api = setup(); const sessions = createAcceptanceSessions(); const initial = await version();
  const access = { actor: sessions[1].actor, capability: sessions[16].capability };
  expect((await api.groups.read(access, "benchmark-group-0")).role).toBe("participant");
  const bound = await version(); expect(bound).not.toBe(initial); expect(beforeCommit).toHaveBeenCalledTimes(1);
  const saved = await pool.query<{ actor: string }>("SELECT snapshot->'groups'->'benchmark-group-0'->'participants'->1->>'actorId' AS actor FROM individual_ordering_state WHERE id=1");
  expect(saved.rows[0].actor).toBe(access.actor?.id);
  await api.groups.read(access, "benchmark-group-0");
  expect(await version()).toBe(bound); expect(beforeCommit).toHaveBeenCalledTimes(1); expect(noProvider).not.toHaveBeenCalled();
});

it("the writer cache matches committed JSON semantics and does not expose a subsequently aborted draft", async () => {
  const repository = createPostgresOrderingRepository(pool, { beforeCommit });
  await repository.transact(state => {
    Reflect.set(state, "historicalExtension", { omitted: undefined, date: new Date(ACCEPTANCE_DATE), zero: -0, unsupportedNumber: Number.NaN });
  });
  const committed = await pool.query<{ value: unknown }>("SELECT snapshot->'historicalExtension' AS value FROM individual_ordering_state WHERE id=1");
  expect(await repository.read?.(state => Reflect.get(state, "historicalExtension"))).toEqual(committed.rows[0].value);
  const before = await version();
  await expect(repository.transact(state => { state.cursor = 100_000; throw new Error("Abort cached mutation"); })).rejects.toThrow("Abort cached mutation");
  expect(await version()).toBe(before);
  expect(await repository.read?.(state => state.cursor)).toBe(1000);
});
