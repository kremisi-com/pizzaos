import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { planIsolatedDemoMenu, type IsolatedDemoMenuSource } from "./isolated-demo-menu";
import { createOrderingRuntimeRepository } from "./ordering-runtime-repository";
import { createMaintenanceWorkflowAdmission } from "./maintenance-workflow-admission";
import { readOrdering } from "./ordering-read";

const args = process.argv.slice(2);
const file = args.find(arg => !arg.startsWith("--"));
if (!file || args.some(arg => arg.startsWith("--") && arg !== "--apply")) {
  throw new Error("Uso: import-isolated-demo-menu.ts fonte.json [--apply]. Il default è analisi senza scritture.");
}
if (!process.env.DATABASE_URL || process.env.PIZZAOS_ENVIRONMENT !== "test") {
  throw new Error("Richiesti DATABASE_URL e PIZZAOS_ENVIRONMENT=test.");
}
const source: IsolatedDemoMenuSource = JSON.parse(await readFile(file, "utf8"));
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const database = (await pool.query<{ name: string }>("SELECT current_database() AS name")).rows[0]?.name;
  if (database !== "pizzaos_test" || database !== source.database) throw new Error("Database di test non corrispondente.");
  const applied = args.includes("--apply");
  const repository = createOrderingRuntimeRepository(pool, createMaintenanceWorkflowAdmission());
  const report = applied ? await repository.transact(snapshot => {
    const result = planIsolatedDemoMenu(snapshot, source);
    Object.assign(snapshot, result.state);
    return result.report;
  }, { kind: "store", operation: "save-draft", storeId: source.storeId })
    : await readOrdering(repository, snapshot => planIsolatedDemoMenu(snapshot, source).report,
      { kind: "store", operation: "workspace", storeId: source.storeId });
  process.stdout.write(JSON.stringify({ database, applied, ...report }, null, 2) + "\n");
} finally { await pool.end(); }
