import { Pool } from "pg";
import { resetDevelopmentData } from "./reset-development-data";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const store = args.find(arg => arg.startsWith("--store-id="))?.slice("--store-id=".length);
  const fingerprint = args.find(arg => arg.startsWith("--expected-fingerprint="))?.slice("--expected-fingerprint=".length);
  if (new Set(args).size !== args.length || args.some(arg => arg !== "--apply" && !arg.startsWith("--store-id=") && !arg.startsWith("--expected-fingerprint="))
    || args.filter(arg => arg.startsWith("--store-id=")).length !== 1 || args.filter(arg => arg.startsWith("--expected-fingerprint=")).length > 1 || !store) throw new Error("reset_arguments_invalid");
  const databaseUrl = process.env.DATABASE_URL;
  const expectedHost = process.env.PIZZAOS_RESET_EXPECTED_HOST;
  const superadminEmails = process.env.PIZZAOS_SUPERADMIN_EMAILS?.split(",").map(email => email.trim()).filter(Boolean);
  if (process.env.PIZZAOS_ENVIRONMENT !== "test" || !databaseUrl || !expectedHost || !superadminEmails?.length) throw new Error("reset_configuration_required");
  const url = new URL(databaseUrl);
  if (!["postgres:", "postgresql:"].includes(url.protocol) || url.hostname !== expectedHost || url.pathname !== "/pizzaos_test") throw new Error("reset_target_invalid");
  const pool = new Pool({ connectionString: databaseUrl, max: 1, connectionTimeoutMillis: 10000 });
  try {
    const report = await resetDevelopmentData(pool, { environment: "test", keepStoreId: store, superadminEmails,
      apply: args.includes("--apply"), ...(fingerprint ? { expectedFingerprint: fingerprint } : {}) });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } finally { await pool.end(); }
}

main().catch((error: unknown) => {
  const code = error instanceof Error && /^reset_[a-z_]+$/.test(error.message) ? error.message : "reset_failed";
  process.stderr.write(`Azzeramento non completato (${code}). Nessuna conferma di cancellazione.\n`);
  process.exitCode = 1;
});
