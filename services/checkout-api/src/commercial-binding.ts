import type { Pool } from "pg";
import { validateDatabaseTarget } from "./database-schema";

const bindings = {
  sandbox: { host: "ep-delicate-hill-bge3gait.c-9.eu-central-1.aws.neon.tech", project: "prj_eErlRhbnbvgJb0ruR9gQa2piJ9dU" },
  production: { host: "ep-holy-field-bglagp2r.c-9.eu-central-1.aws.neon.tech", project: "prj_arSVtSd0DzQqywG2WrVyjMYAl6bW" }
};
function invalid(): never { throw new Error("Ambiente commerciale non verificato."); }

export function commercialDatabase(env: NodeJS.ProcessEnv, target: keyof typeof bindings) {
  const binding = bindings[target];
  const mode = target === "sandbox" ? "test" : "production";
  if (env.VERCEL_PROJECT_ID !== binding.project || env.VERCEL_ENV !== "production"
    || env.PIZZAOS_ENVIRONMENT !== mode || env.PIZZAOS_EXPECTED_ENVIRONMENT !== mode
    || env.PIZZAOS_EXPECTED_DATABASE_HOST !== binding.host || env.PIZZAOS_EXPECTED_DATABASE_NAME !== "pizzaos_" + target
    || env.PIZZAOS_DATABASE_APPLICATION_ROLE !== "pizzaos_" + target + "_app"
    || !/^[a-f0-9]{40}$/.test(env.PIZZAOS_RELEASE_SHA ?? "")) invalid();
  const database = env.DATABASE_URL ?? "";
  validateDatabaseTarget(database, { hostname: binding.host, database: "pizzaos_" + target });
  const url = new URL(database);
  if (!url.password || url.username !== env.PIZZAOS_DATABASE_APPLICATION_ROLE || url.hash
    || (url.port && url.port !== "5432") || !["require", "verify-full"].includes(url.searchParams.get("sslmode") ?? "")
    || [...url.searchParams.keys()].some(k => !["sslmode", "channel_binding"].includes(k) || url.searchParams.getAll(k).length !== 1)) invalid();
  return database;
}

export function productionProject(env: NodeJS.ProcessEnv) {
  return env.VERCEL_PROJECT_ID === bindings.production.project;
}

export async function assertCommercialStorage(pool: Pick<Pool, "query">, env: NodeJS.ProcessEnv) {
  const ready = await pool.query("SELECT 1 FROM ordering_storage_control WHERE id=1 AND mode='entities' " +
    "AND NOT writes_paused AND current_user=$1 AND current_database()=$2",
  [env.PIZZAOS_DATABASE_APPLICATION_ROLE, env.PIZZAOS_EXPECTED_DATABASE_NAME]);
  if (ready.rowCount !== 1) invalid();
}
