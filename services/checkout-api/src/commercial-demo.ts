import { classifyReleaseTarget } from "@pizzaos/domain";
import type { Pool } from "pg";

export async function commercialDemoStores(env: Readonly<Record<string, string | undefined>>, pool: Pool): Promise<ReadonlySet<string>> {
  const ids = env.PIZZAOS_COMMERCIAL_DEMO_STORE_IDS?.split(",").map(id => id.trim()).filter(Boolean);
  if (!ids?.length || classifyReleaseTarget(env) !== "sandbox") return new Set();
  const database = (await pool.query<{ name: string }>("SELECT current_database() AS name")).rows[0]?.name;
  if (database !== "pizzaos_sandbox" && database !== "pizzaos_individual_test") return new Set();
  return new Set(ids);
}
