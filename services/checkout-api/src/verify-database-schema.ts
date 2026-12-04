import { Pool } from "pg";
import { verifyDatabaseSchema } from "./database-schema";

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL; const role = process.env.PIZZAOS_DATABASE_APPLICATION_ROLE;
  if (!url || !role || decodeURIComponent(new URL(url).username) !== role) throw new Error("Configurazione runtime non valida.");
  const pool = new Pool({ connectionString: url, connectionTimeoutMillis: 10000, max: 1 });
  try {
    if ((await pool.query<{ role: string }>("SELECT current_user AS role")).rows[0]?.role !== role) throw new Error("Ruolo runtime non corrispondente.");
    await verifyDatabaseSchema(pool, { applicationRole: role });
  }
  finally { await pool.end(); }
}
main().then(() => process.stdout.write("Schema e privilegi runtime verificati.\n")).catch(() => {
  process.stderr.write("Verifica database fallita: pubblicazione bloccata.\n");
  process.exitCode = 1;
});
