import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { Pool } from "pg";
import { databaseSchemaSql } from "./schema";

/** Local development only: derive the checked contract from an isolated PostgreSQL18 schema. */
async function main(): Promise<void> {
  const url = new URL(process.env.PIZZAOS_TEST_DATABASE_URL ?? "");
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
    || url.pathname !== "/pizzaos_individual_test" || !["--check", "--write"].includes(process.argv[2] ?? "")) throw new Error("Configurazione locale non valida.");
  const pool = new Pool({ connectionString: url.toString(), connectionTimeoutMillis: 2000, max: 1 });
  const connection = await pool.connect();
  let source: string;
  try {
    const schema = `release_contract_${randomUUID().replaceAll("-", "")}`;
    await connection.query("BEGIN");
    await connection.query(`CREATE SCHEMA "${schema}"`);
    await connection.query(`SET LOCAL search_path="${schema}"`);
    await connection.query(await databaseSchemaSql());
    const tables = (await connection.query<{ name: string }>("SELECT tablename AS name FROM pg_tables WHERE schemaname=current_schema() ORDER BY tablename")).rows;
    const lines: string[] = [];
    for (const { name } of tables) {
      const columns = (await connection.query<{ name: string; type: string; notNull: boolean }>(`SELECT a.attname AS name,
        format_type(a.atttypid,a.atttypmod) AS type,a.attnotnull AS "notNull" FROM pg_attribute a
        WHERE a.attrelid=$1::regclass AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum`, [name])).rows;
      const primaryKey = (await connection.query<{ columns: string[] }>(`SELECT ARRAY(SELECT a.attname::text
        FROM unnest(k.conkey) WITH ORDINALITY AS key(attnum,position)
        JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=key.attnum ORDER BY key.position) AS columns
        FROM pg_constraint k WHERE k.conrelid=$1::regclass AND k.contype='p'`, [name])).rows[0]?.columns;
      lines.push(`  ${JSON.stringify(name)}: ${JSON.stringify({ columns: Object.fromEntries(columns.map(({ name: column, ...value }) => [column, value])), primaryKey })},`);
    }
    const indexes = (await connection.query<{ name: string; unique: boolean; definition: string }>(`SELECT c.relname AS name,
      i.indisunique AS unique,replace(pg_get_indexdef(i.indexrelid),quote_ident(current_schema())||'.','') AS definition
      FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname=current_schema() ORDER BY c.relname`)).rows;
    source = "// Expected PostgreSQL structure for the current release. Update with schema changes.\nexport const schemaContract = {\n"
      + lines.join("\n") + "\n};\n\nexport const requiredIndexes = {\n"
      + indexes.map(({ name, ...value }) => `  ${JSON.stringify(name)}: ${JSON.stringify(value)},`).join("\n") + "\n};\n";
  } finally {
    await connection.query("ROLLBACK").catch(() => undefined); connection.release(); await pool.end();
  }
  const destination = new URL("./contract.ts", import.meta.url);
  if (process.argv[2] === "--write") await writeFile(destination, source);
  else if ((await readFile(destination, "utf8")).replaceAll("\r\n", "\n") !== source) throw new Error("Contratto da aggiornare.");
  process.stdout.write("Contratto dello schema locale verificato.\n");
}
main().catch(() => {
  process.stderr.write("Contratto schema non verificato: controllare il PostgreSQL18 locale o rigenerare il contratto dopo una modifica SQL.\n");
  process.exitCode = 1;
});
