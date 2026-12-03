import { Pool } from "pg";
import { activateOrderingEntityStorage, convertOrderingStorage, pauseOrderingStorageWrites, resumeOrderingStorageWrites, rollbackOrderingEntityActivation } from "./entity-ordering-repository";
import { parseOrderingStorageArguments } from "./ordering-storage-command";

async function main(): Promise<void> {
  const command = parseOrderingStorageArguments(process.argv.slice(2));
  const databaseUrl = process.env.DATABASE_URL;
  if (process.env.PIZZAOS_ENVIRONMENT !== "test" || !databaseUrl) throw new Error("storage_environment_required");
  let target: URL;
  try { target = new URL(databaseUrl); } catch { throw new Error("storage_environment_required"); }
  if (!["postgres:", "postgresql:"].includes(target.protocol) || !["/pizzaos_test", "/pizzaos_individual_test"].includes(decodeURIComponent(target.pathname))) {
    throw new Error("storage_environment_required");
  }
  const pool = new Pool({ connectionString: databaseUrl, max: 1, connectionTimeoutMillis: 10000 });
  try {
    if (command.operation === "pause") {
      const report = await pauseOrderingStorageWrites(pool, { environment: "test" });
      process.stdout.write(`${JSON.stringify({ mode: report.mode, paused: report.paused })}\n`);
    } else if (command.operation === "resume") {
      if (!command.expectedSourceHash) throw new Error("invalid_storage_arguments");
      const report = await resumeOrderingStorageWrites(pool, { environment: "test", expectedSourceHash: command.expectedSourceHash });
      process.stdout.write(`${JSON.stringify({ mode: report.mode, paused: report.paused })}\n`);
    } else if (command.operation === "rollback") {
      if (!command.expectedSourceHash || !command.writersStopped) throw new Error("invalid_storage_arguments");
      const report = await rollbackOrderingEntityActivation(pool, { environment: "test", expectedSourceHash: command.expectedSourceHash, writersStopped: true });
      process.stdout.write(`${JSON.stringify({ mode: report.mode, paused: report.paused, rolledBack: report.rolledBack, sourceHash: report.sourceHash })}\n`);
    } else if (command.operation === "activate") {
      if (!command.expectedSourceHash || !command.writersStopped) throw new Error("invalid_storage_arguments");
      const report = await activateOrderingEntityStorage(pool, { environment: "test", expectedSourceHash: command.expectedSourceHash, writersStopped: true, keepWritesPaused: true });
      process.stdout.write(`${JSON.stringify({ mode: report.mode, activated: report.activated, sourceHash: report.sourceHash, writesPaused: report.writesPaused })}\n`);
    } else {
      const report = await convertOrderingStorage(pool, { environment: "test", apply: command.operation === "apply", expectedSourceHash: command.expectedSourceHash });
      process.stdout.write(`${JSON.stringify({ applied: report.applied, sourceHash: report.sourceHash, restoredHash: report.restoredHash, matches: report.matches, counts: report.counts })}\n`);
    }
  } finally { await pool.end(); }
}

main().catch((error: unknown) => {
  const code = error !== null && typeof error === "object" && "code" in error && typeof error.code === "string"
    && /^[a-z_]{1,60}$/.test(error.code) ? error.code : "storage_conversion_failed";
  process.stderr.write(`Conversione archivio non riuscita (${code}).\n`);
  process.exitCode = 1;
});
