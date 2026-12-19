import { classifyReleaseTarget } from "@pizzaos/domain";
import type { Pool } from "pg";
import { isOrderingTestDatabase } from "./entity-ordering-repository";

export async function commercialDemoStores(env: Readonly<Record<string, string | undefined>>, pool: Pool): Promise<ReadonlySet<string>> {
  const ids = env.PIZZAOS_COMMERCIAL_DEMO_STORE_IDS?.split(",").map(id => id.trim()).filter(Boolean);
  if (!ids?.length || classifyReleaseTarget(env) !== "sandbox"
    || !await isOrderingTestDatabase(pool)) return new Set();
  return new Set(ids);
}
