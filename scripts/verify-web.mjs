import { mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath, URL } from "node:url";
import process from "node:process";
import { runPnpm, runBrowserSuite, reportFailure } from "./run-pnpm-commands.mjs";

async function verifyDatabase() {
  const value = process.env.PIZZAOS_TEST_DATABASE_URL;
  if (!value) throw new Error("Serve PIZZAOS_TEST_DATABASE_URL per il database locale pizzaos_individual_test: i test database non possono essere saltati.");
  const target = new URL(value);
  if (!["postgres:", "postgresql:"].includes(target.protocol) || decodeURIComponent(target.pathname) !== "/pizzaos_individual_test"
    || !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname)) {
    throw new Error("Il gate richiede PostgreSQL locale e il database dedicato pizzaos_individual_test.");
  }
  const require = createRequire(new URL("../services/checkout-api/package.json", import.meta.url));
  const { Pool } = require("pg");
  const pool = new Pool({ connectionString: value });
  try {
    const result = await pool.query("SHOW server_version_num");
    const version = Number(result.rows[0].server_version_num);
    if (version < 180000 || version >= 190000) throw new Error("Il gate realtime richiede PostgreSQL 18.");
  } finally { await pool.end(); }
}

try {
  await verifyDatabase();
  await runPnpm(["exec", "node", "--test", "scripts/next-type-state.test.mjs"]);
  for (const app of ["landing", "client", "admin"]) await runPnpm(["--filter", `@pizzaos/${app}`, "exec", "next", "typegen"]);
  for (const args of [["lint"], ["typecheck"], ["exec", "tsc", "--project", "tests/fixtures/tsconfig.json", "--noEmit"], ["architecture:check"]]) await runPnpm(args);
  const evidence = new URL("../.codex/evidence/", import.meta.url);
  await mkdir(evidence, { recursive: true });
  const report = new URL(`web-unit-${Date.now()}.json`, evidence);
  await runPnpm(["test", "--no-file-parallelism", "--testTimeout=15000", "--reporter=default", "--reporter=json", `--outputFile=${fileURLToPath(report)}`]);
  const results = JSON.parse(await readFile(report, "utf8"));
  if (results.numPendingTests || results.numTodoTests || results.testResults?.some(file => file.assertionResults?.some(test => ["pending", "todo", "skipped"].includes(test.status)))) {
    throw new Error("Il gate web ha trovato test saltati o TODO: la verifica completa richiede zero skip.");
  }
  await runPnpm(["build"]);
  await runBrowserSuite();
  await runPnpm(["e2e:operational"]);
} catch (error) { reportFailure(error); }
