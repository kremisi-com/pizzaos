import { Pool } from "pg";
import { purgeOrderNotes } from "./entity-ordering-storage/note-retention";

async function run() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Missing database");
  const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 10000 });
  try {
    let count = 0;
    for (;;) {
      const purged = await purgeOrderNotes(pool);
      count += purged;
      if (purged < 10) break;
    }
    console.log("Ordini ripuliti", count);
  } finally { await pool.end(); }
}
run().catch(() => {
  console.error("Pulizia note non completata");
  process.exitCode = 1;
});
