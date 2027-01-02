import type { Pool } from "pg";
import type { ReleaseTarget } from "@pizzaos/domain";
import { github } from "./github";
import { releases } from "./service";
export function configureReleases(
  pool: Pool,
  target: ReleaseTarget | undefined,
  copy: Parameters<typeof releases>[0]["probe"] | undefined,
  env: Record<string, string | undefined>
) {
  const pilot = env.PIZZAOS_RELEASE_SHA ?? env.VERCEL_GIT_COMMIT_SHA;
  if (
    target !== "pilot" ||
    !pilot ||
    !copy ||
    env.VERCEL_ENV !== "production" ||
    env.VERCEL_PROJECT_ID !== "prj_01XINfSPgNT78cwfwq34z62SyDbg"
  )
    return;
  return releases({
    pool,
    pilot,
    publicProduction: env.PIZZAOS_PILOT_ALIASES === "dedicated",
    actions: github(env),
    probe: copy,
    keys: {
      monitor: env.PIZZAOS_RELEASE_MONITOR_AUTH,
      sandbox: env.PIZZAOS_SANDBOX_RELEASE_AUTH,
      production: env.PIZZAOS_PRODUCTION_RELEASE_AUTH
    }
  });
}
