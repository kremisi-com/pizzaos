import { Pool } from "pg";
import { bootstrapRuntimeState } from "./bootstrap-state";
import type { DurableAdmission } from "./jobs/contract";

const args = process.argv.slice(2);
if (args.some(value => value !== "--apply")) throw new Error("Argomento bootstrap non valido.");
const apply = args.includes("--apply");
const databaseUrl = process.env.DATABASE_URL;
if (process.env.PIZZAOS_ENVIRONMENT !== "test" || !databaseUrl
  || !["pizzaos_test", "pizzaos_individual_test"].includes(decodeURIComponent(new URL(databaseUrl).pathname.slice(1)))) throw new Error("Il bootstrap richiede un database test esplicito.");
let admission: DurableAdmission | undefined;
if (apply) {
  if (process.env.WORKFLOW_TARGET_WORLD === "local") {
    const localOrigin = process.env.WORKFLOW_LOCAL_BASE_URL ? new URL(process.env.WORKFLOW_LOCAL_BASE_URL) : undefined;
    if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl).hostname)
      || !localOrigin || localOrigin.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(localOrigin.hostname)
      || localOrigin.username || localOrigin.password || localOrigin.pathname !== "/" || localOrigin.search || localOrigin.hash) throw new Error("Il World locale richiede database loopback e server Workflow attivo.");
  } else {
    const token = process.env.WORKFLOW_VERCEL_AUTH_TOKEN;
    const teamId = process.env.WORKFLOW_VERCEL_TEAM;
    const projectId = process.env.WORKFLOW_VERCEL_PROJECT;
    const environment = process.env.WORKFLOW_VERCEL_ENV;
    if (!token || !teamId || !projectId || !environment || !process.env.VERCEL_DEPLOYMENT_ID) throw new Error("Configura token, team, progetto, ambiente e deployment Workflow espliciti.");
    const { createWorld } = await import("@workflow/world-vercel");
    const { setWorld } = await import("workflow/runtime");
    setWorld(createWorld({ token, projectConfig: { teamId, projectId, environment } }));
  }
  const { createWorkflowAdmission } = await import("./jobs/workflow-admission");
  admission = createWorkflowAdmission();
}
const pool = new Pool({ connectionString: databaseUrl });
try {
  const report = await bootstrapRuntimeState(pool, { apply, environment: "test", admission });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} finally { await pool.end(); }
