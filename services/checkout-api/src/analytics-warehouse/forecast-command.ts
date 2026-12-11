import { createAnalyticsDatabasePool } from "./database-targets";
import { publishWarehouseForecast, scoreWarehouseForecast } from "./forecast";

async function main() {
  const [action, ...extra] = process.argv.slice(2);
  if (extra.length || action !== "--publish" && action !== "--score") throw new Error("Comando forecast non valido.");
  const pool = createAnalyticsDatabasePool(process.env,
    action === "--publish" ? "ANALYTICS_WAREHOUSE_WRITER_URL" : "ANALYTICS_WAREHOUSE_READ_URL", "WAREHOUSE");
  try {
    const result = action === "--publish" ? await publishWarehouseForecast(pool) : await scoreWarehouseForecast(pool);
    process.stdout.write(JSON.stringify(result) + "\n");
  } finally { await pool.end(); }
}

main().catch(() => {
  process.stderr.write("Previsione analytics non completata. Verificare destinazione e privilegi.\n");
  process.exitCode = 1;
});
