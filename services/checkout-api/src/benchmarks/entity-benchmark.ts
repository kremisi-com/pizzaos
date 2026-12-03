import { randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { Pool } from "pg";
import type { IndividualActor, IndividualCart, IndividualCheckoutResult } from "@pizzaos/domain";
import type { OrderingPayments } from "../ordering-contract";
import { activateOrderingEntityStorage, convertOrderingStorage, createEntityOrderingRepository, entityOrderingSchemaSql } from "../entity-ordering-repository";
import { bootstrapRuntimeState } from "../bootstrap-state";
import { createRuntimeJobHooks } from "../jobs/admission";
import type { DurableAdmission } from "../jobs/contract";
import { createOperationalEmailServices } from "../operational-emails";
import { withOrderPush } from "../order-push";
import { createGroupOrderingService } from "../group/group-service";
import { createDeliveryService } from "../delivery/delivery-service";
import { projectRealtimeChanges } from "../realtime/repository";
import { ACCEPTANCE_DATE } from "./acceptance-fixture";
import { createEntityBenchmarkFixture, type EntityBenchmarkIdentity } from "./entity-fixture";

export interface EntityBenchmarkProfile { id: string; stores: number; sessions: number; writesPerSecond: number; hotStoreWritesPerSecond: number; }
export const entityBenchmarkProfiles: readonly EntityBenchmarkProfile[] = [
  { id: "baseline", stores: 2, sessions: 20, writesPerSecond: 4, hotStoreWritesPerSecond: 2 },
  { id: "target100", stores: 100, sessions: 1000, writesPerSecond: 20, hotStoreWritesPerSecond: 5 }
];
export interface EntityBenchmarkOptions { profiles?: readonly EntityBenchmarkProfile[]; historyMultipliers?: readonly number[]; durationSeconds?: number; poolSize?: number; }
export interface EntityBenchmarkDistribution { count: number; minMs: number; p50Ms: number; p95Ms: number; maxMs: number; }
type RowCounts = Record<string, { batches: number; rows: number; maxBatchRows: number }>;
export interface EntityBenchmarkRun {
  profile: EntityBenchmarkProfile; historyMultiplier: number;
  history: { orders: number; groups: number; emails: number };
  identityCounts: { operator: number; rider: number; customer: number; guest: number };
  reads: { started: number; completed: number; failed: number };
  writes: { offered: number; started: number; completed: number; failed: number; elapsedMs: number; throughputPerSecond: number; maximumInFlight: number; completedOfferedLoad: boolean };
  timings: Readonly<Record<string, EntityBenchmarkDistribution>>;
  rows: Readonly<RowCounts>; targetNoteRows: Readonly<RowCounts>; errors: Readonly<Record<string, number>>;
}
export interface EntityBenchmarkReport {
  model: "entities"; certified: false; revision: string; dirty: boolean; node: string; postgres: string;
  configuration: { durationSeconds: number; poolSize: number };
  probes: { sameStore: { committedWhilePeerPaused: boolean }; differentStores: { committedWhilePeerPaused: boolean }; sameEntity: { blockedUntilRelease: boolean }; maximumConcurrentTransactions: number };
  runs: EntityBenchmarkRun[];
}
const denied = async (): Promise<never> => { throw new Error("Il benchmark vieta qualsiasi chiamata provider."); };
const payments: OrderingPayments = { create: denied, read: denied, cancel: denied, refund: denied, readRefund: denied };
const now = () => new Date(ACCEPTANCE_DATE);
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, Math.max(0, ms)));
function gate() { let release = () => {}; const promise = new Promise<void>(resolve => { release = resolve; }); return { promise, release }; }
async function bounded<T>(promise: Promise<T>, ms = 5000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Probe oltre il limite.")), ms); })]); }
  finally { if (timer) clearTimeout(timer); }
}
function distribution(values: number[]): EntityBenchmarkDistribution {
  const sorted = [...values].sort((a, b) => a - b); const at = (fraction: number) => sorted[Math.ceil(sorted.length * fraction) - 1] ?? 0;
  return { count: sorted.length, minMs: sorted[0] ?? 0, p50Ms: at(.5), p95Ms: at(.95), maxMs: sorted.at(-1) ?? 0 };
}
function validate(databaseUrl: string, options: EntityBenchmarkOptions) {
  const url = new URL(databaseUrl);
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.pathname !== "/pizzaos_individual_test") throw new Error("Database locale non valido.");
  const profiles = options.profiles ?? entityBenchmarkProfiles; const multipliers = options.historyMultipliers ?? [1, 5];
  const duration = options.durationSeconds ?? 10; const poolSize = options.poolSize ?? 25;
  const integer = (value: number, min: number, max: number) => Number.isSafeInteger(value) && value >= min && value <= max;
  if (!profiles.length || profiles.some(profile => !profile.id?.trim() || !integer(profile.stores, 2, 100) || !integer(profile.sessions, 20, 1000)
    || !integer(profile.writesPerSecond, 1, 100) || !integer(profile.hotStoreWritesPerSecond, 1, profile.writesPerSecond))) throw new Error("Profilo non valido.");
  if (!multipliers.length || multipliers.some(value => !integer(value, 1, 20)) || new Set(multipliers).size !== multipliers.length) throw new Error("Crescita non valida.");
  if (!Number.isFinite(duration) || duration < .1 || duration > 120 || !integer(poolSize, 2, 100)) throw new Error("Durata o pool non validi.");
  return { connectionString: url.toString(), profiles, multipliers, duration, poolSize };
}
function metrics() {
  const samples: Record<string, number[]> = {}; const rows: RowCounts = {}; const targetNoteRows: RowCounts = {}; let target = false;
  const stage = new AsyncLocalStorage<"initialBurst" | "duringWrites" | "checkout" | "targetNote">();
  const add = (name: string, value: number) => {
    (samples[name] ??= []).push(value);
    const partition = stage.getStore();
    if (partition && name.startsWith("repository.")) (samples[`${name}.${partition}`] ??= []).push(value);
  };
  const phases: Record<string, string> = { poolAcquire: "acquireConnection", acquireConnection: "acquireConnection", entityLockSql: "resourcesLockSql", entityReadSqlAndDecode: "readSqlAndDecode", entityWriteSqlAndDecode: "writeSqlAndDecode", entitySerializationCpu: "serializationCpu", entityCloneCpu: "cloneCpu", domainCallbackAndDecorators: "domain", commitSql: "commitSql" };
  return { samples, rows, targetNoteRows, add,
    target(value: boolean) { target = value; },
    phase(phase: string, elapsed: number) {
      const name = phases[phase]; if (name) add(`repository.${name}`, elapsed);
      if (["entityLockSql", "entityReadSqlAndDecode", "entityWriteSqlAndDecode"].includes(phase)) add("repository.sqlClient", elapsed);
    },
    batch(batch: { operation: "read" | "write"; entityKind: string; rows: number }) {
      const key = `${batch.operation}.${batch.entityKind}`;
      for (const counts of target ? [rows, targetNoteRows] : [rows]) {
        const total = counts[key] ??= { batches: 0, rows: 0, maxBatchRows: 0 };
        total.batches++; total.rows += batch.rows; total.maxBatchRows = Math.max(total.maxBatchRows, batch.rows);
      }
    },
    async measure<T>(name: string, action: () => T | Promise<T>): Promise<T> {
      const partition = name === "business.read.initialBurst" ? "initialBurst"
        : name === "business.read.duringWrites" ? "duringWrites"
          : name === "business.checkout" ? "checkout" : name === "business.note" ? "targetNote" : undefined;
      const start = performance.now();
      try { return await (partition ? stage.run(partition, action) : action()); }
      finally { add(name, performance.now() - start); }
    },
    summaries() {
      const required = ["business.checkout", "business.read", "business.note", "scheduler.lag", "repository.acquireConnection", "repository.resourcesLockSql", "repository.sqlClient", "repository.serializationCpu", "repository.cloneCpu", "repository.domain", "repository.admission", "repository.realtime", "repository.commitSql"];
      return Object.fromEntries([...new Set([...required, ...Object.keys(samples)])].map(key => [key, distribution(samples[key] ?? [])]));
    }
  };
}
type Metrics = ReturnType<typeof metrics>;
function runtime(pool: Pool, evidence: Metrics, admission: DurableAdmission, overlap: { active: number; maximum: number }) {
  const jobs = createRuntimeJobHooks({ admission, now });
  const repository = withOrderPush(createEntityOrderingRepository(pool, {
    observePhase: evidence.phase, observeEntityBatch: evidence.batch,
    async beforeCommit(connection, context) {
      overlap.active++; overlap.maximum = Math.max(overlap.maximum, overlap.active);
      try {
        await evidence.measure("repository.admission", () => jobs.beforeCommit(connection, context));
        await evidence.measure("repository.realtime", () => projectRealtimeChanges(connection, context));
      } finally { overlap.active--; }
    }
  }));
  const operational = createOperationalEmailServices({ repository, payments, now, superadminEmails: [], email: { environment: "test", mode: "test", sender: { send: denied } } });
  const groups = createGroupOrderingService({ repository: operational.repository, ordering: operational.service, payments, now });
  const delivery = createDeliveryService({ repository: operational.repository, superadminEmails: [], now, progress: denied });
  return { ...operational, groups, delivery };
}
type Runtime = ReturnType<typeof runtime>;
const syntheticActor = (suffix: string): IndividualActor => ({ id: `entity-probe-${suffix}`, email: `entity-probe-${suffix}@example.test`, name: "Persona sintetica" });
function cart(storeId: string, alternative = false): IndividualCart {
  return { storeId, mode: "pickup", slotId: alternative ? "slot-secondary" : "slot-primary", lines: [{ productId: alternative ? "product-alt" : "product", quantity: 1, optionIds: [], notes: "" }], notes: "" };
}
async function checkout(client: Runtime, actor: IndividualActor, value: IndividualCart): Promise<IndividualCheckoutResult> {
  const quote = await client.service.quote(value, actor);
  return client.service.checkout(actor, { cart: value, fingerprint: quote.fingerprint, phone: "+390000000000", method: "cash", idempotencyKey: randomUUID() });
}
async function readIdentity(client: Runtime, identity: EntityBenchmarkIdentity) {
  if (identity.role === "rider") {
    const session = await client.delivery.session(identity.actor);
    if (!session.storeIds.includes(identity.storeId)) throw new Error("Isolamento rider non valido.");
    await client.delivery.deliveries(identity.actor);
  } else if (identity.role === "guest") {
    await client.groups.context({ actor: null, capability: identity.capability }, identity.storeId);
  } else {
    const session = await client.service.session(identity.actor);
    if (identity.role === "operator" && !session.storeIds.includes(identity.storeId)) throw new Error("Isolamento operatore non valido.");
    await client.service.catalog(identity.storeId, identity.actor);
  }
}
async function probes(pools: Pool[], storeIds: string[], evidence: Metrics, overlap: { active: number; maximum: number }): Promise<EntityBenchmarkReport["probes"]> {
  async function independent(sameStore: boolean) {
    const entered = gate(); const release = gate(); let hold = true;
    const first = runtime(pools[0], evidence, { admit: async () => { if (hold) { hold = false; entered.release(); await release.promise; } return { runId: randomUUID() }; } }, overlap);
    const second = runtime(pools[1], evidence, { admit: async () => ({ runId: randomUUID() }) }, overlap);
    const suffix = sameStore ? "same" : "different";
    const firstActor = syntheticActor(`${suffix}-first`); const secondActor = syntheticActor(`${suffix}-second`);
    const firstCart = cart(storeIds[0]); const secondCart = cart(sameStore ? storeIds[0] : storeIds[1], true);
    // Warm shared resource registration before the deliberately suspended commit.
    await first.service.quote(firstCart, firstActor); await second.service.quote(secondCart, secondActor);
    const pending = checkout(first, firstActor, firstCart);
    let committedWhilePeerPaused = false;
    try { await bounded(entered.promise); const result = await bounded(checkout(second, secondActor, secondCart)); committedWhilePeerPaused = Boolean(result.order.submittedAt); }
    finally { release.release(); await pending; }
    return { committedWhilePeerPaused };
  }
  const sameStore = await independent(true); const differentStores = await independent(false);
  const admission: DurableAdmission = { admit: async () => ({ runId: randomUUID() }) };
  const first = runtime(pools[0], evidence, admission, overlap); const second = runtime(pools[1], evidence, admission, overlap);
  const actor = syntheticActor("same-entity"); const { order } = await checkout(first, actor, cart(storeIds[0]));
  const entered = gate(); const release = gate(); let secondEntered = false;
  const pending = first.repository.transact(async state => { entered.release(); await release.promise; state.orders[order.id].notes = "Prima nota sintetica"; }, { kind: "order", operation: "notes", orderId: order.id, actorId: actor.id, at: ACCEPTANCE_DATE });
  await bounded(entered.promise);
  const competing = second.repository.transact(state => { secondEntered = true; state.orders[order.id].notes = "Seconda nota sintetica"; }, { kind: "order", operation: "notes", orderId: order.id, actorId: actor.id, at: ACCEPTANCE_DATE });
  let blockedUntilRelease: boolean;
  try { await sleep(80); blockedUntilRelease = !secondEntered; }
  finally { release.release(); await Promise.all([pending, competing]); }
  const persisted = await first.repository.read?.(state => state.orders[order.id].notes, { kind: "order", operation: "read", orderId: order.id, at: ACCEPTANCE_DATE });
  return { sameStore, differentStores, sameEntity: { blockedUntilRelease: blockedUntilRelease && persisted === "Seconda nota sintetica" }, maximumConcurrentTransactions: overlap.maximum };
}

/** Local diagnostic, never a production capacity certificate. */
export async function runEntityBenchmark(databaseUrl: string, options: EntityBenchmarkOptions = {}): Promise<EntityBenchmarkReport> {
  const config = validate(databaseUrl, options);
  const revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const dirty = Boolean(execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim());
  const admin = new Pool({ connectionString: config.connectionString, max: 1 });
  let connectionFailed = false;
  // Capture idle failures without printing PostgreSQL connection details.
  admin.on("error", () => { connectionFailed = true; });
  const report: EntityBenchmarkReport = { model: "entities", certified: false, revision, dirty, node: process.version, postgres: "", configuration: { durationSeconds: config.duration, poolSize: config.poolSize }, probes: { sameStore: { committedWhilePeerPaused: false }, differentStores: { committedWhilePeerPaused: false }, sameEntity: { blockedUntilRelease: false }, maximumConcurrentTransactions: 0 }, runs: [] };
  try {
    report.postgres = (await admin.query<{ version: string }>("SELECT current_setting('server_version') AS version")).rows[0].version;
    if (!report.postgres.startsWith("18.")) throw new Error("PostgreSQL18 richiesto.");
    for (const profile of config.profiles) for (const historyMultiplier of config.multipliers) {
      const schema = `entity_benchmark_${randomUUID().replaceAll("-", "")}`;
      const pools = [0, 1].map(index => new Pool({ connectionString: config.connectionString, max: index === 0 ? Math.ceil(config.poolSize / 2) : Math.floor(config.poolSize / 2), options: `-c search_path=${schema}`, application_name: "pizzaos-local-entity-benchmark" }));
      for (const pool of pools) pool.on("error", () => { connectionFailed = true; });
      let created = false;
      try {
        await admin.query(`CREATE SCHEMA "${schema}"`); created = true;
        await pools[0].query(await readFile(new URL("../schema.sql", import.meta.url), "utf8"));
        await pools[0].query(entityOrderingSchemaSql);
        const fixture = createEntityBenchmarkFixture(profile.stores, profile.sessions, historyMultiplier);
        await pools[0].query("INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,$1)", [JSON.stringify(fixture.snapshot)]);
        const conversion = await convertOrderingStorage(pools[0], { apply: false, environment: "test" });
        if (!conversion.matches) throw new Error("Confronto conversione non riuscito.");
        await convertOrderingStorage(pools[0], { apply: true, environment: "test", expectedSourceHash: conversion.sourceHash });
        await activateOrderingEntityStorage(pools[0], { environment: "test", expectedSourceHash: conversion.sourceHash, writersStopped: true });
        const admission: DurableAdmission = { admit: async () => ({ runId: randomUUID() }) };
        await bootstrapRuntimeState(pools[0], { apply: true, environment: "test", admission, now: now() });
        const persisted = (await pools[0].query<{ orders: number; groups: number; emails: number }>(`SELECT
          count(*) FILTER(WHERE namespace='ordering-orders')::int AS orders,
          count(*) FILTER(WHERE namespace='ordering-groups')::int AS groups,
          count(*) FILTER(WHERE namespace='ordering-operationalEmails-messages')::int AS emails FROM ordering_entity_records`)).rows[0];
        if (persisted.orders !== 1000 * historyMultiplier || persisted.groups !== 100 * historyMultiplier || persisted.emails !== 5000 * historyMultiplier) throw new Error("Conteggi conversione non validi.");
        const overlap = { active: 0, maximum: 0 };
        if (report.runs.length === 0) report.probes = await probes(pools, fixture.storeIds, metrics(), overlap);
        const evidence = metrics(); const clients = pools.map(pool => runtime(pool, evidence, admission, overlap));
        const errors: Record<string, number> = {}; const reads = { started: 0, completed: 0, failed: 0 };
        const fail = (error: unknown) => { const allowed = ["service_unavailable", "invalid_input", "price_changed", "inventory_changed", "slot_full", "forbidden", "payment_unresolved", "revision_conflict"];
          const code = error !== null && typeof error === "object" && "code" in error && typeof error.code === "string" && allowed.includes(error.code) ? error.code : "benchmark_operation_failed";
          errors[code] = (errors[code] ?? 0) + 1; };
        const read = async (identity: EntityBenchmarkIdentity, index: number, stage: "initialBurst" | "duringWrites") => { reads.started++; try {
          await evidence.measure("business.read", () => evidence.measure(`business.read.${stage}`, () => readIdentity(clients[index % 2], identity)));
          reads.completed++;
        } catch (error) { reads.failed++; fail(error); } };
        await Promise.all(fixture.identities.map((identity, index) => read(identity, index, "initialBurst")));
        const targetActor = syntheticActor(`note-${profile.id}-${historyMultiplier}`);
        const target = await checkout(clients[0], targetActor, cart(fixture.storeIds[0]));
        evidence.target(true);
        try { await evidence.measure("business.note", () => clients[0].service.notes(targetActor, target.order.id, "Nota sintetica del benchmark")); }
        finally { evidence.target(false); }
        const writes = { offered: Math.max(1, Math.ceil(config.duration * profile.writesPerSecond)), started: 0, completed: 0, failed: 0, elapsedMs: 0, throughputPerSecond: 0, maximumInFlight: 0, completedOfferedLoad: false };
        const work: Promise<void>[] = []; let inFlight = 0; let coldIndex = 0; let hotAccumulator = profile.writesPerSecond - profile.hotStoreWritesPerSecond;
        const started = performance.now();
        for (let index = 0; index < writes.offered; index++) {
          const deadline = started + index * 1000 / profile.writesPerSecond;
          if (deadline > performance.now()) await sleep(deadline - performance.now());
          evidence.add("scheduler.lag", Math.max(0, performance.now() - deadline));
          hotAccumulator += profile.hotStoreWritesPerSecond; const hot = hotAccumulator >= profile.writesPerSecond;
          if (hot) hotAccumulator -= profile.writesPerSecond;
          const storeId = hot ? fixture.storeIds[0] : fixture.storeIds[1 + coldIndex++ % (profile.stores - 1)];
          const customers = fixture.identities.filter(identity => identity.role === "customer");
          const localCustomers = customers.filter(identity => identity.storeId === storeId);
          const actor = (localCustomers.length ? localCustomers : customers)[index % (localCustomers.length || customers.length)].actor;
          const client = clients[index % 2]; writes.started++; inFlight++; writes.maximumInFlight = Math.max(writes.maximumInFlight, inFlight);
          work.push((async () => { try { await evidence.measure("business.checkout", () => checkout(client, actor, cart(storeId, index % 2 === 1))); writes.completed++; } catch (error) { writes.failed++; fail(error); } finally { inFlight--; } })());
          work.push(read(fixture.identities[index % fixture.identities.length], index, "duringWrites"));
        }
        await Promise.all(work);
        if (connectionFailed) throw new Error("Connessione locale interrotta.");
        writes.elapsedMs = performance.now() - started;
        writes.throughputPerSecond = writes.completed * 1000 / writes.elapsedMs;
        writes.completedOfferedLoad = writes.started === writes.offered && writes.completed === writes.offered && writes.failed === 0;
        report.runs.push({ profile: { ...profile }, historyMultiplier, history: persisted, identityCounts: fixture.counts, reads, writes, timings: evidence.summaries(), rows: evidence.rows, targetNoteRows: evidence.targetNoteRows, errors });
      } finally {
        await Promise.all(pools.map(pool => pool.end()));
        if (created && /^entity_benchmark_[a-f0-9]{32}$/.test(schema)) await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      }
    }
    return report;
  } finally { await admin.end(); }
}

async function main() {
  if (process.argv.slice(2).length !== 1 || process.argv[2] !== "--run" || process.env.PIZZAOS_ENVIRONMENT !== "test" || !process.env.PIZZAOS_TEST_DATABASE_URL) throw new Error("Avvio esplicito test richiesto.");
  const selected = process.env.PIZZAOS_ENTITY_BENCHMARK_PROFILE ?? "all";
  if (!["baseline", "target100", "all"].includes(selected)) throw new Error("Profilo non valido.");
  const result = await runEntityBenchmark(process.env.PIZZAOS_TEST_DATABASE_URL, {
    profiles: selected === "all" ? entityBenchmarkProfiles : entityBenchmarkProfiles.filter(profile => profile.id === selected),
    durationSeconds: process.env.PIZZAOS_ENTITY_BENCHMARK_DURATION_SECONDS === undefined ? undefined : Number(process.env.PIZZAOS_ENTITY_BENCHMARK_DURATION_SECONDS),
    historyMultipliers: process.env.PIZZAOS_ENTITY_BENCHMARK_HISTORY_MULTIPLIERS?.split(",").map(Number),
    poolSize: process.env.PIZZAOS_ENTITY_BENCHMARK_POOL_SIZE === undefined ? undefined : Number(process.env.PIZZAOS_ENTITY_BENCHMARK_POOL_SIZE)
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(() => {
  process.stderr.write("Benchmark non completato. Verifica ambiente locale, opzioni e database test.\n"); process.exitCode = 1;
});
