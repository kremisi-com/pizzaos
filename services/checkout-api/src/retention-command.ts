import { Pool } from "pg";
import { validateDatabaseTarget } from "./database-schema";
import { readOperationalEmailConfiguration } from "./operational-emails";
import { maintain } from "./retention";

async function run() {
  const env = process.env;
  const connectionString = env.PIZZAOS_MIGRATION_DATABASE_URL ?? "";
  validateDatabaseTarget(connectionString, { hostname: env.PIZZAOS_EXPECTED_DATABASE_HOST ?? "", database: env.PIZZAOS_EXPECTED_DATABASE_NAME ?? "" });
  const apply = process.argv[2] === "--apply";
  if (process.argv.length !== 3 || (!apply && process.argv[2] !== "--preview")) throw new Error();
  const request = env.RETENTION_USER_ID || env.RETENTION_EMAIL
    ? { userId: Number(env.RETENTION_USER_ID), email: env.RETENTION_EMAIL ?? "" } : undefined;
  if (request && (!Number.isSafeInteger(request.userId) || !request.userId || !request.email)) throw new Error();
  const superadmins = (env.PIZZAOS_SUPERADMIN_EMAILS ?? "").split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
  const mail = apply && !request ? readOperationalEmailConfiguration({ ...env, OPERATIONAL_EMAIL_MODE: env.OPERATIONAL_EMAIL_MODE || "test" }) : undefined;
  const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 10000 });
  try {
    const report = await maintain(pool, { apply, superadmins, mail, request });
    console.log(JSON.stringify(report));
    if (apply && (report.configurationMissing || report.uncertain || report.warnings !== report.confirmed || request && !report.accounts)) process.exitCode = 1;
  } finally { await pool.end(); await mail?.sender?.close?.(); }
}
run().catch(() => { console.error("retention_failed"); process.exitCode = 1; });
