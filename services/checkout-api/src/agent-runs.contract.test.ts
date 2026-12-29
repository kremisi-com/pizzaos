// @vitest-environment node
import { createHash, randomUUID } from "node:crypto";
import Fastify from "fastify";
import { Pool } from "pg";
import { expect, it } from "vitest";
import { databaseSchemaSql } from "./database-schema/schema";
import { buildOrderingApp } from "./http-app";
import { fixture } from "./promotions/promotions.test-fixture";
import { agentPath, agentPublicRoutes, registerAgentMcp } from "./mcp/agents";
import { execution } from "./restaurant-onboarding/execution";
import { pcPower } from "./restaurant-onboarding/pc-power";
import { sentryState } from "./restaurant-onboarding/sentry";
import { agentRun } from "./restaurant-onboarding/agent-runs";
import { readAgentReports } from "./restaurant-onboarding/agent-reports";

it("isola il mandato, accorpa gli avvii e conserva rapporti e conferme", async () => {
  const database = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
  const target = new URL(database);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") throw Error("Solo locale");
  const schema = "runs_" + randomUUID().replaceAll("-", "");
  const pool = new Pool({ connectionString: database, options: "-c search_path=" + schema });
  const reader = { id: "reader", email: "reader@example.test", name: "Reader" };
  const key = "a".repeat(64);
  const { service } = await fixture();
  const api = buildOrderingApp({ service, authenticate: async () => null,
    authorizeProxy: () => false, mcpPublicRoutes: new Set(agentPublicRoutes) });
  registerAgentMcp(api, pool, [reader.email], "https://example.test", true, "pilot");
  const call = (name: string, args: object, secret = key) => api.inject({
    method: "POST", url: agentPath, headers: { authorization: "Bearer " + secret },
    payload: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }
  });
  async function invoke(name: string, args: object) {
    const response = await call(name, args);
    const result = response.json().result;
    expect(result.isError, response.body).toBeFalsy();
    return JSON.parse(result.content[0].text);
  }
  try {
    await pool.query("CREATE SCHEMA " + schema);
    await pool.query(await databaseSchemaSql());
    await pool.query("INSERT INTO pizzaos_agent_reader(user_id,email) VALUES ($1,$2)", [reader.id, reader.email]);
    await pool.query("INSERT INTO pizzaos_agent_publisher(user_id,email,digest) VALUES ($1,$2,$3)",
      [reader.id, reader.email, createHash("sha256").update(key).digest("hex")]);
    await expect(pcPower(pool, { ...reader, id: "another" })).rejects.toMatchObject({ code: "forbidden" });
    const { plan: powerPlan, night } = await pcPower(pool, reader);
    expect(powerPlan).toEqual({ enabled: true, wake: "08:00", start: "23:00", idle: 30, interval: 15, cutoff: 60, warning: 60 });
    const contact = { reason: "warning", observedAt: new Date().toISOString(), revision: 1 };
    const preview = Fastify();
    registerAgentMcp(preview, pool, [reader.email], "https://example.test", true);
    try {
      const tools = await preview.inject({ method: "POST", url: agentPath, headers: { authorization: "Bearer " + key },
        payload: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} } });
      expect(tools.json().result.tools.map((tool: { name: string }) => tool.name)).not.toContain("agents_power");
      expect(tools.json().result.tools.map((tool: { name: string }) => tool.name)).not.toContain("agents_execution");
    } finally { await preview.close(); }
    expect((await call("agents_power", { ...contact, enabled: false })).json().result.isError).toBe(true);
    expect((await invoke("agents_power", contact)).contact).toEqual(contact);
    expect((await call("agents_power", contact)).json().result.isError).toBe(true);
    await Promise.all([pcPower(pool, reader, { expected: powerPlan, patch: { idle: 35 } }),
      pcPower(pool, reader, { expected: powerPlan, patch: { start: "22:30" } }),
      pcPower(pool, reader, { night, expected: false, hold: true })]);
    const afterPower = await pcPower(pool, reader);
    expect(afterPower).toMatchObject({ contact, revision: 4, hold: true, plan: { idle: 35, start: "22:30" } });
    await expect(pcPower(pool, reader, { expected: powerPlan, patch: { idle: 25, enabled: false } }))
      .rejects.toMatchObject({ code: "revision_conflict" });
    await expect(pcPower(pool, reader, { expected: afterPower.plan, patch: { wake: "23:00" } }))
      .rejects.toMatchObject({ code: "invalid_input" });
    await expect(pcPower(pool, reader, { expected: true, hold: false, night: "2000-01-01" }))
      .rejects.toMatchObject({ code: "revision_conflict" });
    expect((await invoke("agents_power", { ...contact, observedAt: new Date().toISOString() })))
      .toMatchObject({ revision: 4, hold: true, plan: { enabled: true } });
    const report = { issue: "PIZZAOS-BACKEND-1P", severity: "error", eventsInTwoHours: 0,
      observedAt: "2026-12-20T23:23:00Z", diagnosis: "Causa incerta", stage: "Diagnosi", prs: [], head: null,
      tests: null, ci: null, run: null, release: null, pathSucceeded: null, clean30m: null,
      blocks: ["Log Vercel non accessibili (403)"] };
    const publish = { expected: 1, previous: null, observation: report };
    await expect(sentryState(pool, { ...reader, id: "other" })).rejects.toMatchObject({ code: "forbidden" });
    expect((await invoke("sentry_read", {})).mode).toBe("automatic");
    expect((await call("sentry_report", { ...publish, observation: { ...report, log: "secret" } })).json().result.isError).toBe(true);
    expect((await call("sentry_report", { ...publish, observation: { ...report, stage: "Risolta" } })).json().result.isError).toBe(true);
    await Promise.all([invoke("sentry_report", publish),
      invoke("sentry_report", { ...publish, observation: { ...report, issue: "PIZZAOS-BACKEND-1S" } })]);
    expect((await call("sentry_report", publish)).json().result.isError).toBe(true);
    const recovered = await invoke("sentry_read", {});
    expect(recovered.history).toHaveLength(3);
    const changes = await Promise.allSettled([sentryState(pool, reader, { expected: 1, mode: "monitor" }),
      sentryState(pool, reader, { expected: 1, mode: "assisted" })]);
    expect(changes.filter(item => item.status === "fulfilled")).toHaveLength(1);
    expect((await sentryState(pool, reader)).revision).toBe(4);
    await sentryState(pool, reader, { expected: 4, mode: "automatic" });
    expect((await call("sentry_report", { ...publish, previous: 2 })).json().result.isError).toBe(true);
    const targetPr = { pr: 123, head: "b".repeat(40) };
    const gate = () => api.inject({ method: "POST", url: "/v1/pilot/sentry/check", payload: targetPr });
    expect((await gate()).statusCode).toBe(403);
    const fix = { ...report, issue: "PIZZAOS-BACKEND-2A", diagnosis: "Causa confermata", stage: "PR",
      prs: [123], head: targetPr.head, tests: "Superati", ci: "Superati", blocks: [] };
    await invoke("sentry_report", { expected: 5, previous: null, observation: fix });
    expect((await gate()).statusCode).toBe(204);
    await sentryState(pool, reader, { expected: 5, mode: "assisted" });
    expect((await gate()).statusCode).toBe(403);
    await invoke("sentry_report", { expected: 7, previous: 6, observation: fix });
    const approval = { expected: 7, observationRevision: 8, approved: targetPr };
    await expect(sentryState(pool, reader, { ...approval, observationRevision: 6 })).rejects.toMatchObject({ code: "revision_conflict" });
    await sentryState(pool, reader, approval);
    expect((await gate()).statusCode).toBe(204);
    await invoke("sentry_report", { expected: 7, previous: 8, observation: { ...fix, head: "e".repeat(40) } });
    expect((await gate()).statusCode).toBe(403);
    await invoke("sentry_report", { expected: 7, previous: 10, observation: fix });
    expect((await gate()).statusCode).toBe(403);
    await sentryState(pool, reader, { expected: 7, mode: "monitor" });
    expect((await gate()).statusCode).toBe(403);
    await sentryState(pool, reader, { expected: 12, mode: "automatic" });
    await invoke("sentry_report", { expected: 13, previous: 11, observation: fix });
    expect((await gate()).statusCode).toBe(204);
    await invoke("sentry_report", { expected: 13, previous: 14, observation: { ...fix, prs: [], blocks: ["Pagamenti"] } });
    expect((await gate()).statusCode).toBe(403);
    await invoke("sentry_report", { expected: 13, previous: null, observation: { ...fix, issue: "PIZZAOS-BACKEND-2B" } });
    expect((await gate()).statusCode).toBe(403);
    const agents = ["coordinator", "product", "tech", "qa", "security", "operations", "payments", "business", "marketing"]
      .map(id => ({ id, mission: id, name: id, assessment: id }));
    await pool.query("INSERT INTO pizzaos_agent_reports VALUES (now(), $1)", [
      { revision: "1234abcd", summary: "Prova", objectives: ["Verifica"], tasks: [], agents }
    ]);
    const attempt = randomUUID();
    expect((await call("agents_claim", { attempt }, "b".repeat(64))).statusCode).toBe(403);
    await expect(agentRun(pool, { ...reader, id: "other" }, null)).rejects.toMatchObject({ code: "forbidden" });
    const [first, second] = await Promise.all([agentRun(pool, reader, null), agentRun(pool, reader, null)]);
    expect(first?.status).toBe("queued");
    expect(first).toEqual(second);
    const claim = () => invoke("agents_claim", { attempt });
    expect((await invoke("agents_power", { ...contact, reason: "ready", observedAt: new Date().toISOString() })).busy).toBe(true);
    expect((await claim()).state).toBe("idle");
    await invoke("agents_power", { ...contact, reason: "work", observedAt: new Date().toISOString() });
    expect((await claim()).state).toBe("claimed");
    expect((await claim()).state).toBe("claimed");
    const auto = () => invoke("agents_claim", { attempt: randomUUID() });
    expect((await auto()).state).toBe("idle");
    const result = { revision: "c".repeat(40), summary: "Analisi", assessments: [{ id: "coordinator", assessment: "Proposta" }] };
    const finish = (data: object) => invoke("agents_finish", { attempt, result: data });
    expect((await call("agents_finish", { attempt, result: { ...result, tasks: [] } })).json().result.isError).toBe(true);
    expect((await finish(result)).state).toBe("confirmed");
    expect((await finish({ assessments: result.assessments, summary: result.summary, revision: result.revision })).state).toBe("confirmed");
    expect((await finish({ ...result, summary: "Diversa" })).state).toBe("conflict");
    expect((await auto()).state).toBe("idle");
    expect((await agentRun(pool, reader, null))?.status).toBe("completed");
    const reports = await readAgentReports(pool, reader);
    expect(reports).toHaveLength(2);
    expect(reports[0].agents[0].assessment).toBe("Proposta");
    expect(reports[0].agents.slice(1)).toEqual(agents.slice(1));
    expect((await agentRun(pool, reader, first?.id))?.status).toBe("queued");
    const next = randomUUID();
    expect((await invoke("agents_claim", { attempt: next })).state).toBe("claimed");
    await pool.query("UPDATE pizzaos_agent_runs SET started_at=now()-interval '2 hours' WHERE result IS NULL");
    expect((await invoke("agents_finish", { attempt: next, result })).state).toBe("conflict");
    expect((await agentRun(pool, reader))?.status).toBe("failed");
    const failed = await agentRun(pool, reader);
    await agentRun(pool, reader, failed?.id);
    const stale = randomUUID();
    await invoke("agents_claim", { attempt: stale });
    const owner = await pool.connect();
    try {
      await owner.query("BEGIN");
      await owner.query("INSERT INTO pizzaos_agent_reports SELECT clock_timestamp(), content FROM pizzaos_agent_reports ORDER BY captured_at DESC LIMIT 1");
      const pending = invoke("agents_finish", { attempt: stale, result });
      await expect.poll(async () => (await pool.query(
        "SELECT 1 FROM pg_locks WHERE locktype='advisory' AND objid=62188814 AND NOT granted"
      )).rowCount).toBeGreaterThan(0);
      await owner.query("COMMIT");
      expect((await pending).state).toBe("conflict");
    } finally {
      await owner.query("ROLLBACK");
      owner.release();
    }
    const latest = await agentRun(pool, reader);
    expect(latest?.status).toBe("failed");
    await agentRun(pool, reader, latest?.id);
    const changed = randomUUID();
    await invoke("agents_claim", { attempt: changed });
    await pool.query("UPDATE pizzaos_agent_reports SET content=content || $1 WHERE captured_at=(SELECT max(captured_at) FROM pizzaos_agent_reports)", [{ objectives: ["Nuovo"] }]);
    expect((await invoke("agents_finish", { attempt: changed, result })).state).toBe("conflict");

    const read = () => invoke("agents_roadmap_read", {});
    const sync = (args: object) => invoke("agents_roadmap_sync", args);
    const tasks = Array.from({ length: 77 }, (_, i) => ({
      id: "T" + String(i + 1).padStart(3, "0"), title: "Test", criterion: "Passa", dependencies: i ? "T001" : "—",
      priority: i < 28 ? "P0" : i < 59 ? "P1" : "Futuro", status: i < 59 ? "In corso" : "Condizionale",
      owner: "qa", collaborators: ["tech"]
    }));
    for (const index of [1, 2, 3, 39]) {
      tasks[index] = { ...tasks[index], status: "Completata", dependencies: "—" };
    }
    tasks[4] = { ...tasks[4], title: "Collaudare telefono fino all'ordine", dependencies: "T002,T003,T004",
      criterion: "Codici ricevuti, scadenze/cooldown verificati; nuovo telefono salvato solo con prova valida; checkout accessibile." };
    tasks[40] = { ...tasks[40], title: "Sviluppare smistamento e lavorazione per reparto", dependencies: "T040",
      criterion: "Instradamento cucina/bar/forno e avanzamento indipendente persistenti, coerenti con l'ordine." };
    tasks[16] = { ...tasks[16], title: "Definire conservazione e recuperabilità dei dati", dependencies: "T016",
      criterion: "Tempi per dati/storico/log, perdita dati e tempi di recupero accettabili approvati.\nParte umana confermata da Andrea. Perdita massima di 15 minuti, ripristino entro 2 ore e riconciliazione obbligatoria degli ordini pagati." };
    tasks[51].criterion = "Email 500 / 2.500 / 10.000, foto 5 / 20 / 50.";
    const before = await readAgentReports(pool, reader);
    const input = { expected: (await read()).version, modifiedAt: "2026-01-01T10:00:00.000Z", tasks };
    expect((await call("agents_roadmap_sync", input, "b".repeat(64))).statusCode).toBe(403);
    for (const bad of [{ tasks: tasks.slice(1) }, { tasks: [...tasks.slice(1), { ...tasks[0], approved: true }] },
      { tasks: [...tasks.slice(1), { ...tasks[0], title: "reader@example.test" }] },
      { tasks: [...tasks.slice(1), { ...tasks[0], criterion: "Recapito 02000000" }] },
      { tasks: [...tasks.slice(1), { ...tasks[0], criterion: "Recapito 02/000000" }] },
      { tasks: [...tasks.slice(1), { ...tasks[0], criterion: "Recapito 02 / 000000" }] },
      { tasks: [...tasks.slice(1), { ...tasks[0], criterion: "Recapito 333\u202f000–0000" }] },
      { tasks: [...tasks.slice(1), { ...tasks[0], criterion: "Recapito +39 333 000 0000" }] }, { approved: true }]) {
      expect((await call("agents_roadmap_sync", { ...input, ...bad })).json().result.isError).toBe(true);
    }
    expect((await sync({ ...input, tasks: [...tasks.slice(1), tasks[1]] })).state).toBe("invalid");
    expect((await sync({ ...input, tasks: [...tasks.slice(1), { ...tasks[0], id: "T078" }] })).state).toBe("invalid");
    expect((await read()).version).toBe(input.expected);
    const twin = { tasks, modifiedAt: input.modifiedAt, expected: input.expected };
    expect(await Promise.all([sync(input), sync(twin)])).toEqual([{ state: "confirmed" }, { state: "confirmed" }]);
    const imported = await read();
    expect(imported.tasks).toEqual(tasks);
    await expect(execution(pool, { ...reader, id: "other" })).rejects.toMatchObject({ code: "forbidden" });
    const empty = await execution(pool, reader);
    expect(empty.history).toEqual([]);
    const grant = { action: "authorize" as const, id: "T041", scope: empty.tasks[40].scope, expected: 0, operation: randomUUID() };
    await expect(execution(pool, reader, { ...grant, id: "T001", scope: empty.tasks[0].scope }))
      .rejects.toMatchObject({ code: "revision_conflict" });
    expect((await call("agents_execution", { change: grant })).json().result.isError).toBe(true);
    expect((await invoke("agents_execution", {})).tasks).toEqual([]);
    const granted = await Promise.allSettled([execution(pool, reader, grant), execution(pool, reader, grant)]);
    expect(granted.filter(x => x.status === "fulfilled")).toHaveLength(1);
    expect((await invoke("agents_execution", {})).tasks[0].current.stage).toBe("authorized");
    const start = { ...grant, expected: 1, policy: 0, action: "start", scopeChecked: true, readOnly: false,
      risk: "standard", agent: "tech", operation: randomUUID() };
    const pause = { action: "pause" as const, expected: 0, operation: randomUUID() };
    await execution(pool, reader, pause);
    expect((await call("agents_execution", { change: start })).json().result.isError).toBe(true);
    await execution(pool, reader, { action: "resume", expected: 2, operation: randomUUID() });
    expect((await call("agents_execution", { change: start })).json().result.isError).toBe(true);
    // Fixture already started before the test, independently of local clock.
    await pool.query("INSERT INTO pizzaos_agent_execution VALUES (4,$1,clock_timestamp(),$2)", [randomUUID(), {
      id: grant.id, scope: grant.scope, stage: "running", agent: "tech", readOnly: false, risk: "standard", corrections: 0
    }]);
    const verify = { id: grant.id, scope: grant.scope, policy: 3, expected: 4, operation: randomUUID(), action: "verify",
      pr: 432, head: "a".repeat(40), ci: 22, independent: true, tests: true };
    const permits = (head = verify.head) => api.inject({ method: "POST", url: "/v1/pilot/execution/check",
      payload: { pr: verify.pr, head, id: grant.id } });
    expect((await permits()).statusCode).toBe(403);
    expect((await call("agents_execution", { change: { ...verify, independent: false } })).json().result.isError).toBe(true);
    expect((await invoke("agents_execution", { change: verify })).tasks[0].current.stage).toBe("verified");
    expect((await permits()).statusCode).toBe(204);
    expect((await permits("b".repeat(40))).statusCode).toBe(403);
    await execution(pool, reader, { ...pause, expected: 3, operation: randomUUID() });
    expect((await permits()).statusCode).toBe(403);
    await execution(pool, reader, { action: "resume", expected: 6, operation: randomUUID() });
    expect((await permits()).statusCode).toBe(204);
    const edited = { ...tasks[40], owner: "product", collaborators: [], title: "Altro", priority: "P1", status: "Completata" };
    const change = { expected: imported.version, modifiedAt: "2026-01-02T10:00:00.000Z", tasks: [...tasks.filter(task => task.id !== edited.id), edited] };
    const attempt2 = randomUUID();
    await agentRun(pool, reader, (await agentRun(pool, reader))?.id);
    expect((await invoke("agents_claim", { attempt: attempt2 })).report.tasks).toEqual(tasks);
    expect((await sync(change)).state).toBe("busy");
    expect((await invoke("agents_finish", { attempt: attempt2, result })).state).toBe("confirmed");
    expect((await sync(change)).state).toBe("conflict");
    const early = (await read()).version;
    const same = { ...input, expected: early, modifiedAt: "2026-01-01T12:00:00.000Z" };
    expect((await sync(same)).state).toBe("confirmed");
    const expected = (await read()).version;
    expect(expected).not.toBe(early);
    expect((await sync({ ...change, expected: early, modifiedAt: "2026-01-01T11:00:00.000Z" })).state).toBe("conflict");
    expect((await sync({ ...change, expected, modifiedAt: input.modifiedAt })).state).toBe("conflict");
    const race = await Promise.all([sync({ ...change, expected }), sync({ ...change, expected, tasks: [...change.tasks,
      { ...edited, id: "T078" }] })]);
    expect(race.map(r => r.state).sort()).toEqual(["confirmed", "conflict"]);
    expect((await sync(input)).state).toBe("conflict");
    expect((await permits()).statusCode).toBe(403);
    expect((await invoke("agents_execution", {})).tasks[0].current.reason).toBe("Requisiti modificati");
    const after = await readAgentReports(pool, reader);
    expect(after).toHaveLength(before.length + 3);
    expect(after.slice(3)).toEqual(before);
    expect(after[0].tasks[76]).toEqual({ ...edited, owner: "qa", collaborators: ["tech"] });
    expect(after[0].agents).toEqual(after[1].agents);
    expect(after[0].objectives).toEqual(["Nuovo"]);
    const updated = await read();
    const extra = { ...input, expected: updated.version, modifiedAt: "2026-01-03T10:00:00.000Z",
      tasks: [...after[0].tasks, { ...edited, id: "T079" }] };
    expect((await sync(extra)).state).toBe("confirmed");
    const late = { ...extra, tasks: after[0].tasks, modifiedAt: "2026-01-04T10:00:00.000Z" };
    expect((await sync(late)).state).toBe("conflict");
    const latestVersion = (await read()).version;
    expect((await sync({ ...late, expected: latestVersion })).state).toBe("invalid");
    expect((await read()).version).toBe(latestVersion);
    // Independent edits coexist, competing owners cannot both save the same revision.
    const mixed = (await execution(pool, reader)).tasks.find(row => row.task.id === "T005");
    if (mixed?.delegation?.kind !== "mixed") throw Error("T005");
    await execution(pool, reader, { action: "authorize", id: mixed.task.id, scope: mixed.scope,
      expected: mixed.revision, operation: randomUUID() });
    const publisher = await invoke("agents_execution", {});
    expect(publisher.tasks).toContainEqual(expect.objectContaining({
      task: expect.objectContaining({ id: "T005", criterion: mixed.delegation.criterion, readOnly: true })
    }));
    expect(JSON.stringify(publisher.tasks)).not.toContain(mixed.task.criterion);
    expect(JSON.stringify(publisher.tasks)).not.toContain(mixed.delegation.human);
    const recovery = (await execution(pool, reader)).tasks.find(row => row.task.id === "T017");
    if (recovery?.delegation?.kind !== "mixed") throw Error("T017");
    expect(recovery.task.dependencies).toBe("T016");
    await execution(pool, reader, { action: "authorize", id: recovery.task.id, scope: recovery.scope,
      expected: recovery.revision, operation: randomUUID() });
    const local = (await invoke("agents_execution", {})).tasks.find((r: { task: { id: string } }) => r.task.id === "T017");
    expect(local.task).toMatchObject({ readOnly: true, dependencies: "—", criterion: expect.stringContaining("15 minuti") });
    expect(local.task.criterion).toContain("2 ore");
    expect(local.task.criterion).toContain("ordini pagati");
    expect(local.current).toMatchObject({ partial: true, stage: "authorized" });
    expect(JSON.stringify(local)).not.toContain("confermata da Andrea");
    const plan = (await execution(pool,reader)).planning;
    const save = { action:"vision" as const, expected:0, vision:{ ...plan.vision,priorities:"Prima priorità" } };
    expect((await call("agents_execution",{ change:{ ...save,operation:randomUUID() } })).json().result.isError).toBe(true);
    const saves = await Promise.allSettled([
      execution(pool,reader,{ ...save,operation:randomUUID() }),
      execution(pool,reader,{ ...save,vision:{ ...save.vision,priorities:"Altra priorità" },operation:randomUUID() }),
      execution(pool,reader,{ action:"limits",expected:0,limits:{ ...plan.limits,total:11 },operation:randomUUID() })
    ]);
    expect(saves.filter(s => s.status==="fulfilled")).toHaveLength(2);
    const now = (await execution(pool,reader)).planning;
    expect(now.limits.total).toBe(11);
    const proposal = { id:"T0000000999",parent:"T0000000998",vision:now.visionRevision,decision:"auto",
      title:"Allinea pulsanti",criterion:"Spazio uniforme",priority:"P1",goal:"Pilota",reason:"Leggibilità",
      proof:"Spazio mancante",category:"Grafica",risk:"light",agent:"product" };
    await pool.query("INSERT INTO pizzaos_agent_execution VALUES ($1,$2,clock_timestamp(),$3)",
      [now.version+1,randomUUID(),{ planning:{ proposal } }]);
    const autonomous = (await execution(pool,reader)).tasks.find(r => r.task.id===proposal.id);
    expect(autonomous?.current?.stage).toBe("authorized");
    const authorized = { ...autonomous?.current,stage:"verified",agent:"product",pr:45,head:"e".repeat(40) };
    await pool.query("INSERT INTO pizzaos_agent_execution VALUES ($1,$2,clock_timestamp(),$3)",
      [now.version+2,randomUUID(),authorized]);
    const categoryGate = (categories:string[]) => api.inject({ method:"POST",url:"/v1/pilot/execution/check",
      payload:{ id:proposal.id,pr:45,head:authorized.head,categories } });
    expect((await categoryGate(["Test"])).statusCode).toBe(403);
    expect((await categoryGate(["Grafica"])).statusCode).toBe(204);
    const collision = { ...extra,expected:latestVersion,modifiedAt:"2026-01-05T10:00:00.000Z",
      tasks:extra.tasks.map(t => t.id==="T079" ? { ...t,title:proposal.title } : t) };
    expect((await sync(collision)).state).toBe("confirmed");
    expect((await categoryGate(["Grafica"])).statusCode).toBe(403);
    expect((await sync({ ...extra,expected:(await read()).version,modifiedAt:"2026-01-06T10:00:00.000Z" })).state).toBe("confirmed");
    expect((await categoryGate(["Grafica"])).statusCode).toBe(403);
    const closed = extra.tasks.map(t => t.id === "T017" ? { ...t, status: "Completata" } : t);
    expect((await sync({ ...extra, tasks: closed, expected: (await read()).version,
      modifiedAt: "2026-01-07T10:00:00.000Z" })).state).toBe("confirmed");
    const closedRecovery = (await execution(pool, reader)).tasks.find(row => row.task.id === "T017");
    expect(closedRecovery?.current?.stage).toBe("blocked");
    expect((await invoke("agents_execution", {})).tasks).not.toContainEqual(expect.objectContaining({
      task: expect.objectContaining({ id: "T017" })
    }));
    await pool.query("DELETE FROM pizzaos_agent_reader");
    expect((await call("agents_execution", {})).statusCode).toBe(403);
    expect((await call("agents_roadmap_read", {})).statusCode).toBe(403);
    expect((await call("agents_roadmap_sync", input)).statusCode).toBe(403);
    expect((await call("agents_claim", { attempt })).statusCode).toBe(403);
  } finally {
    await api.close();
    await pool.query("DROP SCHEMA " + schema + " CASCADE");
    await pool.end();
  }
});
