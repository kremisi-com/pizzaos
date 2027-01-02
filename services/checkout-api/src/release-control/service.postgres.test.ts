// @vitest-environment node
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { migrateDatabase } from "../database-schema";
import { releases } from "./service";
import { buildOrderingApp } from "../http-app";
import { createOrderingService } from "../ordering-service";
import { createEntityOrderingRepository } from "../entity-ordering-repository";

const connectionString =
  process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
const url = new URL(connectionString);
if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.pathname !== "/pizzaos_individual_test")
  throw Error();
const schema = "releases_" + randomUUID().replaceAll("-", "");
const pool = new Pool({ connectionString, options: "-c search_path=" + schema });
const sha = "a".repeat(40),
  next = "b".repeat(40);
const keys = { production: "p".repeat(64), sandbox: "s".repeat(64), monitor: "m".repeat(64) };
const auth = "Bearer " + keys.sandbox,
  monitor = "Bearer " + keys.monitor;
const input = {
  requestId: randomUUID(),
  target: "sandbox",
  operation: "publish",
  confirmProduction: false,
  sourceRun: "71",
  expectedSha: sha
};
const call = {
  requestId: input.requestId,
  target: "sandbox",
  operation: "publish",
  sourceRun: "71",
  expectedSha: sha,
  runId: "79",
  attempt: "1",
  sourceAttempt: "1"
};
const deployment = { id: "dpl_abc", sha: next };
const deployments = {
  api: deployment,
  client: { id: "dpl_client", sha: next },
  admin: { id: "dpl_admin", sha: next },
  landing: { id: "dpl_landing", sha: next }
};
const manifest = {
  run: "71",
  version: 42,
  sourceAttempt: 1,
  sha: next,
  date: new Date().toISOString(),
  title: "test",
  components: ["API"],
  profile: sha,
  schema: sha,
  deployments
};
const dispatch = vi.fn(async (): Promise<string | undefined> => "79");
const status = vi.fn(async () => ({ id: "79", done: false, steps: [] }));
const probe = vi.fn(async () => ({ release: sha, copy: true, access: true, downstream: { release: sha, copy: true } }));
const control = releases({ pool, keys, pilot: next, actions: { dispatch, status }, probe });
beforeAll(async () => {
  await pool.query("CREATE SCHEMA " + schema);
  await migrateDatabase(pool);
});
afterAll(async () => {
  try {
    await pool.query("DROP SCHEMA " + schema + " CASCADE");
  } finally {
    await pool.end();
  }
});
beforeEach(async () => {
  vi.clearAllMocks();
  await pool.query("DELETE FROM ordering_entity_records WHERE namespace LIKE 'release-%'");
  await control.internal("version", monitor, manifest);
});
describe("Rilasci manuali", () => {
  it.each([true, false])("verifica il numero di componenti della Produzione pubblica %s", async (publicProduction) => {
    const service = releases({ pool, keys, pilot: next, actions: { dispatch, status }, probe, publicProduction });
    const target = "production";
    const token = "Bearer " + keys.production;
    const cmd = { ...call, target };
    await service.start("actor", { ...input, target, confirmProduction: true });
    await service.internal("claim", token, cmd);
    probe.mockResolvedValueOnce({ release: next, copy: true, access: true, downstream: { release: sha, copy: true } });
    await service.internal("probe", token, cmd);
    const submit = (values: Partial<typeof deployments>) =>
      service.internal("result", token, { ...cmd, outcome: "success", deployments: values });
    const receiver = { api: deployment };
    await expect(submit(publicProduction ? receiver : deployments)).rejects.toThrow();
    await expect(submit(publicProduction ? deployments : receiver)).resolves.toEqual({ ok: true });
  });
  it("serializza la destinazione e consente ambienti indipendenti", async () => {
    const result = await Promise.allSettled([
      control.start("actor", input),
      control.start("actor", { ...input, requestId: randomUUID() })
    ]);
    expect(result.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(dispatch).toHaveBeenCalledTimes(1);
    await expect(
      control.start("actor", { ...input, target: "production", requestId: randomUUID() })
    ).rejects.toMatchObject({ code: "invalid_input" });
    await control.start("actor", { ...input, target: "production", confirmProduction: true, requestId: randomUUID() });
    expect(dispatch).toHaveBeenCalledTimes(2);
  });
  it("rilegge dopo risposta persa, senza un secondo invio", async () => {
    dispatch.mockRejectedValueOnce(new Error());
    expect((await control.start("actor", input)).status).toBe("uncertain");
    await control.read();
    expect((await control.start("actor", input)).runId).toBe("79");
    await expect(control.start("other", input)).rejects.toThrow();
    await expect(control.start("actor", { ...input, operation: "verify" })).rejects.toThrow();
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
  it("rifiuta versioni inattese, ripristini inesistenti e risultati non riconciliati", async () => {
    await expect(control.start("actor", { ...input, operation: "restore" })).rejects.toThrow();
    await expect(control.start("actor", { ...input, expectedSha: next })).rejects.toThrow();
    await control.start("actor", input);
    for (const override of [{ runId: "12" }, { sourceAttempt: "2" }, { attempt: "2" }, { expectedSha: next }]) {
      await expect(control.internal("claim", auth, { ...call, ...override })).rejects.toThrow();
    }
    await expect(control.internal("claim", "Bearer " + keys.production, call)).rejects.toThrow();
    const claims = await Promise.allSettled([
      control.internal("claim", auth, call),
      control.internal("claim", auth, call)
    ]);
    expect(claims.filter((item) => item.status === "fulfilled")).toHaveLength(1);
    await expect(control.internal("probe", auth, call)).rejects.toThrow();
    probe.mockResolvedValueOnce({ release: next, copy: true, access: true, downstream: { release: sha, copy: true } });
    await control.internal("probe", auth, call);
    await expect(control.internal("result", auth, { ...call, outcome: "success", deployments: {} })).rejects.toThrow();
    for (let i = 0; i < 2; i++) await control.internal("result", auth, { ...call, outcome: "success", deployments });
    await expect(control.internal("claim", auth, call)).rejects.toThrow();
    await expect(control.internal("result", auth, { ...call, outcome: "failed", deployments })).rejects.toThrow();
    expect((await control.read()).entries[0].status).toBe("success");
  });
  it("ammette solo verifica fino alla riconciliazione di una promozione incerta", async () => {
    await control.start("actor", input);
    await control.internal("claim", auth, call);
    await control.internal("result", auth, { ...call, outcome: "uncertain", deployments: {} });
    const nextRequest = { ...input, requestId: randomUUID() };
    await expect(control.start("actor", nextRequest)).rejects.toThrow();
    await control.start("actor", { ...nextRequest, operation: "verify" });
    const check = { ...call, operation: "verify", requestId: nextRequest.requestId };
    await control.internal("claim", auth, check);
    const previous = Object.fromEntries(Object.keys(deployments).map((k) => [k, { id: "dpl_" + k, sha }]));
    await expect(
      control.internal("result", auth, { ...check, outcome: "success", deployments: previous })
    ).rejects.toThrow();
    await control.internal("probe", auth, check);
    await expect(
      control.internal("result", auth, {
        ...check,
        outcome: "success",
        deployments: { ...previous, api: previous.client }
      })
    ).rejects.toThrow();
    await control.internal("result", auth, { ...check, outcome: "success", deployments: previous });
    expect((await control.read()).entries.some((row) => row.status === "resolved")).toBe(true);
    await control.start("actor", { ...input, requestId: randomUUID() });
  });
  it("limita le callback al canale dedicato e nega accesso agli anonimi", async () => {
    const unexpected = async (): Promise<never> => {
      throw Error();
    };
    const service = createOrderingService({
      repository: createEntityOrderingRepository(pool),
      superadminEmails: ["admin@example.test"],
      payments: { create: unexpected, read: unexpected, cancel: unexpected, refund: unexpected, readRefund: unexpected }
    });
    const app = buildOrderingApp({
      service,
      releaseControl: control,
      authenticate: async () => null,
      authorizeProxy: () => true
    });
    try {
      const origin = "https://admin.pizzaos.app";
      const r = await app.inject({
        method: "POST",
        url: "/v1/pilot/platform/releases",
        headers: { origin, "x-pizzaos-origin": origin },
        payload: input
      });
      expect(r.statusCode).toBe(403);
      expect(dispatch).not.toHaveBeenCalled();
      expect(
        (await app.inject({ method: "POST", url: "/v1/internal/releases/version", payload: manifest })).statusCode
      ).toBe(403);
    } finally {
      await app.close();
    }
  });
  it("registra gli incidenti, omette ripetizioni e ignora osservazioni tardive", async () => {
    const record = { deployments: { sandbox: deployments, production: { api: deployment } }, warnings: ["Problema"] };
    for (const offset of [9000, 7000, 8000, 1000])
      await control.internal("monitor", monitor, {
        ...record,
        date: new Date(Date.now() - offset).toISOString(),
        warnings: offset === 1000 ? [] : record.warnings
      });
    expect((await control.read()).incidents.map((item) => item.warnings)).toEqual([[], ["Problema"]]);
  });
});
