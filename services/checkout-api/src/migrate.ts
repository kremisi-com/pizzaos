import { Pool } from "pg";
import { migrateDatabase } from "./database-schema";

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url || !["postgres:", "postgresql:"].includes(new URL(url).protocol)
    || new URL(url).hostname.includes("-pooler")) throw new Error("Serve una connessione PostgreSQL diretta.");
  const pool = new Pool({ connectionString: url, connectionTimeoutMillis: 10000, max: 1 });
  try { await migrateDatabase(pool, { applicationRole: process.env.PIZZAOS_DATABASE_APPLICATION_ROLE }); }
  finally { await pool.end(); }
  process.stdout.write("Schema PizzaOS aggiornato e verificato.\n");
}

main().catch(() => {
  process.stderr.write("Migrazione non completata. Verificare connessione diretta, schema e privilegi dei ruoli.\n");
  process.exitCode = 1;
});
