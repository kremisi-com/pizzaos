import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { importXMenu, parseXMenu } from "./xmenu-import";

async function main() {
  const [file, storeId, confirmation, ...extra] = process.argv.slice(2);
  if (!file || !storeId || extra.length || (confirmation && confirmation !== "--confirm") || /^[\\/]{2}/.test(file)) {
    throw new Error();
  }
  const raw: unknown = JSON.parse(await readFile(file, "utf8"));
  const rows = parseXMenu(raw);
  if (!confirmation) {
    console.log(JSON.stringify({ buckets: rows.length, orders: rows.reduce((sum, row) => sum + row.orders, 0),
      withoutProducts: rows.filter(row => row.pizzas === null).length }));
    return;
  }
  const target = new URL(process.env.XMENU_LOCAL_WAREHOUSE_URL ?? "");
  if (!["postgresql:", "postgres:"].includes(target.protocol) || target.hostname !== "127.0.0.1" || target.search ||
      target.pathname !== "/" + process.env.XMENU_EXPECTED_DATABASE || !process.env.XMENU_EXPECTED_DATABASE ||
      storeId !== process.env.XMENU_AUTHORIZED_STORE_ID) throw new Error();
  const pool = new Pool({ connectionString: target.href, max: 1 });
  try {
    const access = await pool.query("SELECT 1 FROM pg_class WHERE oid='warehouse_xmenu_history'::regclass AND pg_has_role(relowner,'MEMBER')");
    if (!access.rowCount) throw new Error();
    console.log(JSON.stringify(await importXMenu(pool, storeId, raw)));
  } finally {
    await pool.end();
  }
}

main().catch(() => {
  console.error("Importazione XMenu interrotta. Verifica aggregati, sede, privilegi, dati esistenti e warehouse locale.");
  process.exitCode = 1;
});
