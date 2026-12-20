// @vitest-environment node
import { createHash, randomUUID } from "node:crypto";
import Fastify from "fastify";
import { Pool } from "pg";
import { expect, it } from "vitest";
import { databaseSchemaSql } from "./database-schema/schema";
import { agentPath, registerAgentMcp } from "./mcp/agents";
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
  const api = Fastify();
  registerAgentMcp(api, pool, [reader.email], "https://example.test");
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
    await pool.query("DELETE FROM pizzaos_agent_reader");
    expect((await call("agents_claim", { attempt })).statusCode).toBe(403);
  } finally {
    await api.close();
    await pool.query("DROP SCHEMA " + schema + " CASCADE");
    await pool.end();
  }
});
