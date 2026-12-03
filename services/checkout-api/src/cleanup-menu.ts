import { Pool } from "pg";
import { cleanupMenuSnapshot } from "./cleanup-menu-choices";
import { createMaintenanceWorkflowAdmission } from "./maintenance-workflow-admission";
import { readOrdering } from "./ordering-read";
import { createOrderingRuntimeRepository } from "./ordering-runtime-repository";

async function main(): Promise<void> {
  const flags = process.argv.slice(2);
  if (flags.some(value => value !== "--apply")) throw new Error("Argomento bonifica non valido.");
  if (process.env.PIZZAOS_ENVIRONMENT !== "test") throw new Error("La bonifica richiede l'ambiente test.");
  const url = process.env.DATABASE_URL;
  if (!url || !["pizzaos_test", "pizzaos_individual_test"].includes(new URL(url).pathname.slice(1))) throw new Error("Database di test obbligatorio.");
  const pool = new Pool({ connectionString: url });
  try {
    const repository = createOrderingRuntimeRepository(pool, createMaintenanceWorkflowAdmission());
    const apply = flags.includes("--apply");
    const selection = { kind: "maintenance", operation: "cleanup" } as const;
    const changes = apply
      ? await repository.transact(state => {
        const result = cleanupMenuSnapshot({ ...state });
        if (result.changes.length) Object.assign(state, result.snapshot);
        return result.changes;
      }, selection)
      : await readOrdering(repository, state => cleanupMenuSnapshot({ ...state }).changes, selection);
    process.stdout.write(`${JSON.stringify({ applied: apply, changes }, null, 2)}\n`);
  } finally { await pool.end(); }
}

main().catch(() => {
  process.stderr.write("Bonifica menu non completata. Verifica configurazione test e disponibilità del writer.\n");
  process.exitCode = 1;
});
