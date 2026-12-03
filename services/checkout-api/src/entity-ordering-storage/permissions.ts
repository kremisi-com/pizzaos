import type { PoolClient } from "pg";
import { storageError } from "./records";

const identifier = (value: string) => `"${value.replaceAll('"', '""')}"`;

/** Administrative migration only. The caller owns the transaction and rollback. */
export async function configureOrderingApplicationRole(connection: PoolClient, role: string): Promise<{ role: string; tables: number }> {
  const invalid = () => storageError("invalid_storage_role", "Il ruolo applicativo non può essere configurato con privilegi limitati.");
  if (typeof role !== "string" || !/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(role)) throw invalid();
  if (!(await connection.query("SELECT 1 FROM pg_roles WHERE rolname=$1", [role])).rowCount) throw invalid();
  const schema = (await connection.query<{ schema: string }>("SELECT current_schema() AS schema")).rows[0]?.schema;
  if (!schema) throw invalid();
  const qualified = (table: string) => `${identifier(schema)}.${identifier(table)}`;
  const grantee = identifier(role);
  const reserved = ["ordering_storage_control", "ordering_entity_write_receipts", "realtime_entity_state"];
  const tables = (await connection.query<{ tablename: string }>("SELECT tablename FROM pg_tables WHERE schemaname=$1 ORDER BY tablename", [schema])).rows
    .map(row => row.tablename).filter(table => table.startsWith("ordering_entity_") && table !== reserved[1]
      || table === "realtime_entity_values" || table === "realtime_entity_grant_sources");
  await connection.query(`GRANT USAGE ON SCHEMA ${identifier(schema)} TO ${grantee}`);
  for (const table of tables) await connection.query(`GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE ${qualified(table)} TO ${grantee}`);
  for (const table of reserved) {
    const relation = qualified(table);
    await connection.query(`REVOKE ALL PRIVILEGES ON TABLE ${relation} FROM ${grantee}`);
    const columns = (await connection.query<{ attname: string }>("SELECT attname FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped ORDER BY attnum", [relation])).rows.map(row => identifier(row.attname));
    if (columns.length) await connection.query(`REVOKE ALL PRIVILEGES (${columns.join(",")}) ON TABLE ${relation} FROM ${grantee}`);
  }
  await connection.query(`GRANT SELECT,UPDATE(id) ON TABLE ${qualified(reserved[0])} TO ${grantee}`);
  await connection.query(`GRANT SELECT,INSERT ON TABLE ${qualified(reserved[1])} TO ${grantee}`);
  await connection.query(`GRANT SELECT ON TABLE ${qualified(reserved[2])} TO ${grantee}`);
  for (const table of reserved) {
    const relation = qualified(table);
    const forbidden = table === reserved[1] ? ["UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]
      : ["INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"];
    const tableAccess = (await connection.query<{ forbidden: boolean }>("SELECT bool_or(has_table_privilege($1,$2::regclass,privilege)) AS forbidden FROM unnest($3::text[]) AS privilege", [role, relation, forbidden])).rows[0]?.forbidden;
    const columnAccess = (await connection.query<{ forbidden: boolean }>(`SELECT EXISTS (
      SELECT 1 FROM pg_attribute a WHERE a.attrelid=$2::regclass AND a.attnum>0 AND NOT a.attisdropped AND (
        (has_column_privilege($1,$2::regclass,a.attnum,'UPDATE') AND NOT ($3::boolean AND a.attname='id'))
        OR (has_column_privilege($1,$2::regclass,a.attnum,'INSERT') AND NOT $4::boolean)
        OR has_column_privilege($1,$2::regclass,a.attnum,'REFERENCES')
      )) AS forbidden`, [role, relation, table === reserved[0], table === reserved[1]])).rows[0]?.forbidden;
    if (tableAccess || columnAccess) throw invalid();
  }
  return { role, tables: tables.length + reserved.length };
}
