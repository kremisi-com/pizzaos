import { Pool } from "pg";
import { validateDatabaseTarget } from "../database-schema";

const canonicalHost = (hostname: string) => hostname.endsWith(".neon.tech")
  ? hostname.replace(/-pooler(?=\.)/, "") : hostname;

export function createAnalyticsDatabasePool(env: Record<string, string | undefined>, name: string, target: "SOURCE" | "WAREHOUSE") {
  const configured = env[name];
  if (!configured) throw new Error("Connessione analytics assente.");
  const url = new URL(configured);
  validateDatabaseTarget(configured, {
    hostname: env[`ANALYTICS_WAREHOUSE_EXPECTED_${target}_HOST`] ?? "",
    database: env[`ANALYTICS_WAREHOUSE_EXPECTED_${target}_DATABASE`] ?? ""
  });
  const other = target === "SOURCE" ? "WAREHOUSE" : "SOURCE";
  if (canonicalHost(url.hostname) === canonicalHost(env[`ANALYTICS_WAREHOUSE_EXPECTED_${other}_HOST`] ?? "")
    && decodeURIComponent(url.pathname) === `/${env[`ANALYTICS_WAREHOUSE_EXPECTED_${other}_DATABASE`]}`) {
    throw new Error("Le destinazioni analytics devono essere distinte.");
  }
  return new Pool({ connectionString: configured, connectionTimeoutMillis: 5_000, max: 2 });
}
