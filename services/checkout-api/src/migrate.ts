import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { configureOrderingApplicationRole, entityOrderingSchemaSql } from "./entity-ordering-repository";
import { imageGenerationSchemaSql } from "./image-generation/schema";
import { customerProfileSchemaSql } from "./customer-profile";
import { engagementSchemaSql } from "./customer-engagement/repository";

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL obbligatoria.");
  if (new URL(url).hostname.includes("-pooler")) throw new Error("La migrazione richiede una connessione PostgreSQL diretta.");
  const schema = await readFile(new URL("./schema.sql", import.meta.url), "utf8");
  const pool = new Pool({ connectionString: url });
  try {
    const connection = await pool.connect();
    try {
      await connection.query("BEGIN");
      await connection.query(schema);
      await connection.query(entityOrderingSchemaSql);
      await connection.query(imageGenerationSchemaSql);
      await connection.query(customerProfileSchemaSql);
      await connection.query(engagementSchemaSql);
      if (process.env.PIZZAOS_DATABASE_APPLICATION_ROLE !== undefined) {
        await configureOrderingApplicationRole(connection, process.env.PIZZAOS_DATABASE_APPLICATION_ROLE);
        const role = process.env.PIZZAOS_DATABASE_APPLICATION_ROLE.replaceAll('"', '""');
        await connection.query(`REVOKE ALL PRIVILEGES ON TABLE ordering_menu_image_generations FROM "${role}"`);
        await connection.query(`GRANT SELECT,INSERT,UPDATE ON TABLE ordering_menu_image_generations TO "${role}"`);
        await connection.query(`GRANT SELECT,INSERT,UPDATE ON TABLE customer_profiles,customer_engagement_documents TO "${role}"`);
        await connection.query(`GRANT SELECT,INSERT ON TABLE customer_profile_audit TO "${role}"`);
        await connection.query(`GRANT USAGE,SELECT ON SEQUENCE customer_profile_audit_id_seq TO "${role}"`);
      }
      await connection.query("COMMIT");
      process.stdout.write("Schema PizzaOS aggiornato.\n");
    } catch (error) {
      await connection.query("ROLLBACK");
      throw error;
    } finally { connection.release(); }
  } finally { await pool.end(); }
}

main().catch((error: unknown) => {
  const code = error !== null && typeof error === "object" && "code" in error && typeof error.code === "string"
    && /^[a-z_]{1,60}$/.test(error.code) ? error.code : "storage_migration_failed";
  process.stderr.write(`Migrazione non completata (${code}). Verifica connessione diretta e privilegi dei ruoli.\n`);
  process.exitCode = 1;
});
