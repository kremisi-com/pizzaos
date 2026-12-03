import { Pool } from "pg";
import { bootstrapRuntimeState } from "./bootstrap-state";
import { prepareMaintenanceWorkflowAdmission } from "./maintenance-workflow-admission";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (new Set(args).size !== args.length || args.some(value => value !== "--apply" && value !== "--recover-existing-runs")) throw new Error("Argomento bootstrap non valido.");
  const apply = args.includes("--apply");
  const databaseUrl = process.env.DATABASE_URL;
  if (process.env.PIZZAOS_ENVIRONMENT !== "test" || !databaseUrl
    || !["pizzaos_test", "pizzaos_individual_test"].includes(decodeURIComponent(new URL(databaseUrl).pathname.slice(1)))) throw new Error("Il bootstrap richiede un database test esplicito.");
  const admission = apply ? await prepareMaintenanceWorkflowAdmission() : undefined;
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    const report = await bootstrapRuntimeState(pool, { apply, environment: "test", admission,
      ...(args.includes("--recover-existing-runs") ? { recoverExistingRuns: true } : {}) });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } finally { await pool.end(); }
}

main().catch(() => {
  process.stderr.write("Bootstrap non completato. Verifica database test, pausa del writer e World Workflow del deployment candidato.\n");
  process.exitCode = 1;
});
