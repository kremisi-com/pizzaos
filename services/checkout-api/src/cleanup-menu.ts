import { Pool } from "pg";
import { cleanupMenuSnapshot } from "./cleanup-menu-choices";
import { projectRealtimeChanges } from "./realtime/repository";

const apply=process.argv.slice(2).includes("--apply");
if (process.argv.slice(2).some(value => value !== "--apply")) throw new Error("Argomento bonifica non valido.");
if (process.env.PIZZAOS_ENVIRONMENT !== "test") throw new Error("La bonifica richiede l'ambiente test.");
const url=process.env.DATABASE_URL;
if (!url || !["pizzaos_test","pizzaos_individual_test"].includes(new URL(url).pathname.slice(1))) throw new Error("Database di test obbligatorio.");
const pool=new Pool({connectionString:url});
const connection=await pool.connect();
try {
  await connection.query("BEGIN");
  const row=(await connection.query<{snapshot:Record<string,unknown>}>("SELECT snapshot FROM individual_ordering_state WHERE id=1 FOR UPDATE")).rows[0];
  if (!row) throw new Error("Stato pilota non presente.");
  const result=cleanupMenuSnapshot(row.snapshot);
  if (apply && result.changes.length) {
    await connection.query("UPDATE individual_ordering_state SET snapshot=$1,updated_at=now() WHERE id=1",[JSON.stringify(result.snapshot)]);
    await projectRealtimeChanges(connection,{before:row.snapshot,after:result.snapshot});
  }
  await connection.query(apply ? "COMMIT" : "ROLLBACK");
  process.stdout.write(`${JSON.stringify({applied:apply,changes:result.changes},null,2)}\n`);
} catch(error) { await connection.query("ROLLBACK"); throw error; }
finally {connection.release();await pool.end();}
