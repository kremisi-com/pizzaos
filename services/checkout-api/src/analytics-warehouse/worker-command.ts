import type { Pool } from "pg";
import { bootstrapAnalyticsSource, inspectAnalyticsSource, reconcileAnalyticsSales } from "./maintenance";
import { installAnalyticsWarehouse } from "./storage";
import { syncAnalyticsWarehouse } from "./worker";
import { createAnalyticsDatabasePool } from "./database-targets";

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const stores = args.filter(flag => flag.startsWith("--store=")).map(flag => flag.slice("--store=".length));
  const flags = args.filter(flag => !flag.startsWith("--store="));
  const supported = ["--install", "--inspect", "--bootstrap", "--sync", "--reconcile"];
  if (!supported.includes(command) || flags.some(flag => !["--apply", "--reset"].includes(flag))
    || flags.length !== new Set(flags).size || (flags.includes("--reset") && command !== "--bootstrap")
    || stores.some(id => !id || id.trim() !== id || id.length > 200)
    || (stores.length > 0 && (command !== "--bootstrap" || !flags.includes("--apply")))
    || (flags.includes("--apply") && !["--install", "--bootstrap"].includes(command))) {
    throw new Error("Comando analytics non valido.");
  }
  const pools: Pool[] = [];
  function open(variable: string, target: "SOURCE" | "WAREHOUSE") {
    const pool = createAnalyticsDatabasePool(process.env, variable, target);
    pools.push(pool);
    return pool;
  }
  const result = await (async () => {
    try {
      if (command === "--install") {
        if (!flags.includes("--apply")) throw new Error("La migrazione analytics richiede --apply.");
        await installAnalyticsWarehouse(open("ANALYTICS_WAREHOUSE_OWNER_URL", "WAREHOUSE"));
        return { installed: true };
      }
      if (command === "--sync") return await syncAnalyticsWarehouse(open("ANALYTICS_WAREHOUSE_SOURCE_URL", "SOURCE"),
        open("ANALYTICS_WAREHOUSE_WRITER_URL", "WAREHOUSE"));
      const source = open("ANALYTICS_WAREHOUSE_SOURCE_OWNER_URL", "SOURCE");
      if (command === "--inspect" || command === "--bootstrap" && !flags.includes("--apply")) {
        return await inspectAnalyticsSource(source);
      }
      if (command === "--bootstrap") return await bootstrapAnalyticsSource(source, {
        reset: flags.includes("--reset"), environment: process.env.PIZZAOS_ENVIRONMENT, storeIds: stores.length ? stores : undefined
      });
      const reconciliation = await reconcileAnalyticsSales(source, open("ANALYTICS_WAREHOUSE_READ_URL", "WAREHOUSE"));
      if (!reconciliation.matches) process.exitCode = 2;
      return reconciliation;
    } finally { await Promise.all(pools.map(pool => pool.end())); }
  })();
  process.stdout.write(JSON.stringify(result) + "\n");
}

main().catch(() => {
  process.stderr.write("Comando analytics non completato. Verificare opzioni, destinazione e privilegi.\n");
  process.exitCode = 1;
});
