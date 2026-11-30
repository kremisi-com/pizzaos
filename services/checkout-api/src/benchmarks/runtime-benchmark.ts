import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { Pool } from "pg";
import type { OrderingPayments } from "../ordering-contract";
import { createPostgresOrderingRepository } from "../postgres-repository";
import { createOperationalEmailServices } from "../operational-emails";
import { createGroupOrderingService } from "../group/group-service";
import { createDeliveryService } from "../delivery/delivery-service";
import { createRuntimeJobHooks } from "../jobs/admission";
import { withOrderPush } from "../order-push";
import { deriveRealtimeProjection, digest } from "../realtime/projection";
import { projectRealtimeChanges } from "../realtime/repository";
import { ACCEPTANCE_DATE, createAcceptanceSessions, createAcceptanceSnapshot } from "./acceptance-fixture";

type Samples = Record<string, number[]>;
function summary(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return { count: sorted.length, minMs: sorted[0] ?? 0, p50Ms: sorted[Math.ceil(sorted.length * .5) - 1] ?? 0,
    p95Ms: sorted[Math.ceil(sorted.length * .95) - 1] ?? 0, maxMs: sorted.at(-1) ?? 0 };
}
async function measure<T>(samples: Samples, label: string, operation: () => T | Promise<T>): Promise<T> {
  const start = performance.now();
  try { return await operation(); }
  finally { (samples[label] ??= []).push(performance.now() - start); }
}
function requireLocalDatabase(value: string): string {
  const url = new URL(value);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
    || url.pathname !== "/pizzaos_individual_test" || !["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("Benchmark consentito solo sul database locale pizzaos_individual_test.");
  }
  return url.toString();
}
const denied = async (): Promise<never> => { throw new Error("Il benchmark vieta qualsiasi chiamata a provider."); };
const payments: OrderingPayments = { create: denied, read: denied, cancel: denied, refund: denied, readRefund: denied };

/** Explicit local-only experiment. Owns and drops a unique schema; never alters public data. */
export async function runRuntimeBenchmark(databaseUrl: string, rounds = 3) {
  const connectionString = requireLocalDatabase(databaseUrl);
  if (!Number.isSafeInteger(rounds) || rounds < 1 || rounds > 100) throw new Error("Round non validi (1..100).");
  const schema = `benchmark_${randomUUID().replaceAll("-", "")}`;
  const admin = new Pool({ connectionString, max: 1 });
  const pool = new Pool({ connectionString, max: 25, options: `-c search_path=${schema},public`, application_name: "pizzaos-local-acceptance-benchmark" });
  const samples: Samples = {}; let admissions = 0; let created = false;
  try {
    await admin.query(`CREATE SCHEMA ${schema}`); created = true;
    await pool.query(await readFile(new URL("../schema.sql", import.meta.url), "utf8"));
    const snapshot = createAcceptanceSnapshot(); const sessions = createAcceptanceSessions();
    const serialized = JSON.stringify(snapshot);
    await pool.query("INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,$1)", [serialized]);
    const connection = await pool.connect();
    try { await connection.query("BEGIN"); await projectRealtimeChanges(connection, { before: {}, after: snapshot }); await connection.query("COMMIT"); }
    finally { connection.release(); }
    for (let iteration = 0; iteration < 10; iteration++) {
      await measure(samples, "snapshotStringifyCpu", () => JSON.stringify(snapshot));
      await measure(samples, "snapshotCloneCpu", () => structuredClone(snapshot));
      await measure(samples, "projectionHashCpu", () => deriveRealtimeProjection({ ...snapshot }));
    }
    for (let iteration = 0; iteration < 100; iteration++) await measure(samples, "hostSelect1", () => pool.query("SELECT 1"));
    for (let iteration = 0; iteration < 10; iteration++) {
      const execution = await pool.query<{ "QUERY PLAN": { "Planning Time": number; "Execution Time": number }[] }>("EXPLAIN (ANALYZE, FORMAT JSON) SELECT 1");
      (samples.select1ServerExecution ??= []).push(execution.rows[0]["QUERY PLAN"][0]["Execution Time"]);
    }
    // Byte probe is deliberately outside domain/auth state and uses no persisted payload.
    for (let iteration = 0; iteration < 10; iteration++) await measure(samples, "host250000ByteRoundTrip", () => pool.query("SELECT $1::text AS payload", ["x".repeat(250_000)]));
    const jobHooks = createRuntimeJobHooks({ admission: { admit: async () => { admissions++; throw new Error("Nessuna admission prevista nel dataset terminale."); } } });
    const make = () => {
      const repository = createPostgresOrderingRepository(pool, { observePhase: (phase, elapsed) => { (samples[`repository.${phase}`] ??= []).push(elapsed); }, beforeCommit: async (client, context) => {
        await measure(samples, "projectionSqlAndHash", () => projectRealtimeChanges(client, context));
        await measure(samples, "jobProjectionAndAdmission", () => jobHooks.beforeCommit(client, context));
      } });
      const operational = createOperationalEmailServices({ repository: withOrderPush(repository), payments, superadminEmails: [], now: () => new Date(ACCEPTANCE_DATE),
        email: { mode: "test", environment: "test", sender: { send: denied } } });
      const groups = createGroupOrderingService({ repository: operational.repository, ordering: operational.service, payments });
      const delivery = createDeliveryService({ repository: operational.repository, superadminEmails: [], progress: denied });
      return { ...operational, groups, delivery };
    };
    const clients = sessions.map(make);
    const readSession = async (client: ReturnType<typeof make>, session: typeof sessions[number]) => {
      if (session.role === "operator" && session.actor) {
        const storeId = session.scopes[0].id; const orders = await client.service.orders(session.actor, storeId);
        if (orders.length !== 500 || orders.some(order => order.storeId !== storeId)) throw new Error("Isolamento sede violato.");
      } else if (session.role === "customer" && session.actor) {
        const orders = await client.service.orders(session.actor);
        if (!orders.length || orders.some(order => order.customerId !== session.actor?.id)) throw new Error("Isolamento cliente violato.");
      } else if (session.role === "guest") {
        const group = await client.groups.read({ actor: null, capability: session.capability }, session.scopes[0].id);
        if (group.id !== session.scopes[0].id || group.role !== "participant") throw new Error("Isolamento ospite violato.");
      } else if (session.actor) {
        if ((await client.delivery.deliveries(session.actor)).length) throw new Error("Consegne estranee al rider.");
      }
    };
    // Twenty independent repository caches, sharing the real global snapshot lock.
    for (let round = 0; round < rounds; round++) {
      await Promise.all(sessions.map(async (session, index) => {
        const client = clients[index];
        await measure(samples, round === 0 ? "concurrentRead.cold" : "concurrentRead.warm", () => measure(samples, `concurrentRead.${session.role}`, () => readSession(client, session)));
      }));
    }
    for (let iteration = 0; iteration < 10; iteration++) {
      await measure(samples, "serialWarmCustomerRead", () => clients[4].service.orders(sessions[4].actor));
    }
    // Exercise real decorated domain writes and atomic revision updates without touching payments.
    for (let iteration = 0; iteration < 10; iteration++) {
      const operator = sessions[0].actor;
      if (!operator) throw new Error("Operatore fixture assente.");
      await measure(samples, "domainCommitWithProjection", () => clients[0].promotions.saveProgram(operator, "benchmark-store-a",
        { enabled: true, pointsPerEuro: 1, rewardPoints: 100, rewardCents: 500 + iteration, revision: iteration }));
    }
    // Fluid serves multiple authenticated requests through one execution runtime, not twenty independent caches.
    const shared = make();
    for (let round = 0; round < rounds; round++) await Promise.all(sessions.map(session =>
      measure(samples, round === 0 ? "sharedRuntime.coldRead" : "sharedRuntime.warmRead", () => readSession(shared, session))));
    const writeStarted = performance.now();
    await shared.promotions.saveProgram(sessions[0].actor, "benchmark-store-a", { enabled: true, pointsPerEuro: 1, rewardPoints: 100, rewardCents: 600, revision: 10 });
    await Promise.all(sessions.map(async session => {
      await measure(samples, "sharedRuntime.readAfterWrite", () => readSession(shared, session));
      (samples["sharedRuntime.writeThroughRead"] ??= []).push(performance.now() - writeStarted);
    }));
    for (const session of sessions) {
      const subjects = session.actor ? [`id:${session.actor.id}`, `email:${session.actor.email}`] : [];
      const rows = await pool.query<{ scope_kind: string; scope_id: string }>(`SELECT DISTINCT scope_kind,scope_id FROM realtime_grants
        WHERE (subject_kind='actor' AND subject_id=ANY($1::text[])) OR (subject_kind='guest' AND subject_id=$2)`, [subjects, session.capability ? digest(session.capability) : ""]);
      if (!rows.rows.length) throw new Error(`Grant assenti: ${session.role}`);
      const storeScope = session.scopes.find(scope => scope.kind === "store");
      if (rows.rows.some(row => row.scope_kind === "store" && row.scope_id !== storeScope?.id)) throw new Error("Grant sede estranea.");
      const customerId = session.actor?.id ?? digest(session.capability);
      if (rows.rows.some(row => row.scope_kind === "customer" && row.scope_id !== customerId)) throw new Error("Grant cliente estraneo.");
    }
    // Direct lock/commit protocol probes isolate round-trip time from domain serialization.
    const lockClient = await pool.connect();
    try {
      for (let iteration = 0; iteration < 10; iteration++) {
        await lockClient.query("BEGIN");
        await measure(samples, "uncontendedLockProtocol", () => lockClient.query("SELECT id FROM individual_ordering_state WHERE id=1 FOR UPDATE"));
        await measure(samples, "commitProtocol", () => lockClient.query("COMMIT"));
      }
    } finally { lockClient.release(); }
    await Promise.all(Array.from({ length: 20 }, async () => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await measure(samples, "contendedLockProtocol20", () => client.query("SELECT id FROM individual_ordering_state WHERE id=1 FOR UPDATE"));
        await client.query("COMMIT");
      } finally { client.release(); }
    }));
    const stats = await pool.query<{ bytes: number; text_bytes: number }>("SELECT pg_column_size(snapshot) AS bytes,octet_length(snapshot::text) AS text_bytes FROM individual_ordering_state WHERE id=1");
    return { timestamp: new Date().toISOString(), node: process.version, schema, dataset: { orders: 1000, groups: 100, emails: 5000, stores: 2, logicalSessions: 20, rounds },
      bytes: { jsonUtf8: Buffer.byteLength(serialized), storedCompressed: stats.rows[0].bytes, jsonbText: stats.rows[0].text_bytes },
      isolation: "20/20 domain reads and grant ownership checks passed", providerCalls: 0, admissions,
      timings: Object.fromEntries(Object.entries(samples).map(([label, values]) => [label, summary(values)])),
      limits: ["Local Windows/Docker only; no Vercel memory usage or online latency measured.", "20 logical identities with independent backend caches plus one shared runtime; not 20 browsers or Neon WebSockets.", "Terminal history; no active payment/refund/email job throughput measured.", "Projection callback timing includes hash and SQL; lock probe includes protocol RTT, not solely PostgreSQL lock wait.", "Workflow admission is fail-closed and not exercised; provider latency needs separate online evidence."] };
  } finally {
    await pool.end();
    if (created) await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
  }
}

/** Optional comparison: same container, PostgreSQL protocol over its Unix socket, 100 round trips. */
export function dockerSocketProbe(container: string) {
  if (!/^codex-pizzaos-[a-z0-9-]+$/.test(container)) throw new Error("Container benchmark non valido.");
  const output = execFileSync("docker", ["exec", "-i", container, "psql", "-Xq", "-U", "postgres", "-d", "pizzaos_individual_test"],
    { input: "\\timing on\n" + "SELECT 1;\n".repeat(100), encoding: "utf8", timeout: 60_000 });
  const times = [...output.matchAll(/Time: ([\d.]+) ms/g)].map(match => Number(match[1]));
  return { measuredQueries: times.length, timings: summary(times), totalReportedMs: times.reduce((sum, value) => sum + value, 0) };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv.includes("--run") || process.env.PIZZAOS_ENVIRONMENT !== "test") throw new Error("Opt-in richiesto: PIZZAOS_ENVIRONMENT=test e --run.");
  const databaseUrl = process.env.PIZZAOS_TEST_DATABASE_URL;
  if (!databaseUrl) throw new Error("PIZZAOS_TEST_DATABASE_URL locale richiesto.");
  const report = await runRuntimeBenchmark(databaseUrl, Number(process.env.PIZZAOS_BENCHMARK_ROUNDS ?? 3));
  const docker = process.env.PIZZAOS_BENCHMARK_DOCKER_CONTAINER;
  console.log(JSON.stringify({ ...report, ...(docker ? { dockerSocket: dockerSocketProbe(docker) } : {}) }, null, 2));
}
