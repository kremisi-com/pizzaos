import { Pool } from "pg";
import { orderNoteHold } from "./entity-ordering-storage/order-note-hold";

async function run() {
  const [action, storeId, orderId, expectedHeldAt] = process.argv.slice(2);
  const connectionString = process.env.PIZZAOS_MIGRATION_DATABASE_URL;
  if (!connectionString || !storeId || !orderId || (action !== "read" && action !== "hold" && action !== "release")
    || (action === "release" && !expectedHeldAt)) throw new Error("Invalid command");
  const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 10000 });
  try {
    const result = await orderNoteHold(pool, action === "release"
      ? { storeId, orderId, action, expectedHeldAt } : { storeId, orderId, action });
    console.log(JSON.stringify(result));
  } finally { await pool.end(); }
}
run().catch(() => {
  console.error("Operazione non confermata. Rileggere lo stato della contestazione.");
  process.exitCode = 1;
});
