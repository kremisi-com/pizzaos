import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { reconcileMenuImport, validateMenuImportSource } from "./menu-import";
import { createOrderingRuntimeRepository } from "./ordering-runtime-repository";
import { createMaintenanceWorkflowAdmission } from "./maintenance-workflow-admission";
import { readOrdering } from "./ordering-read";

const args = process.argv.slice(2);
const file = args.find(arg => !arg.startsWith("--"));
if (!file || args.some(arg => arg.startsWith("--") && arg !== "--apply")) {
  throw new Error("Uso: import-menu.ts fonte.json [--apply]. Senza --apply esegue soltanto l'analisi.");
}
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL obbligatoria.");
const source: unknown = JSON.parse(await readFile(file, "utf8"));
validateMenuImportSource(source);
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const repository = createOrderingRuntimeRepository(pool, createMaintenanceWorkflowAdmission());
  const apply = args.includes("--apply");
  const report = apply ? await repository.transact(snapshot => {
    const result = reconcileMenuImport(snapshot, source);
    Object.assign(snapshot, result.state);
    return result.report;
  }, { kind: "store", operation: "save-draft", storeId: source.storeId })
    : await readOrdering(repository, snapshot => reconcileMenuImport(snapshot, source).report,
      { kind: "store", operation: "workspace", storeId: source.storeId });
  process.stdout.write(JSON.stringify({ applied: apply, ...report, verification: source.provenance?.notes ?? [] }, null, 2) + "\n");
} finally { await pool.end(); }
