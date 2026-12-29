import { createPrivateKey, createPublicKey } from "node:crypto";
import type { ReleaseTarget } from "@pizzaos/domain";
import type { Pool } from "pg";
import { environmentCopy, type CopyNetwork } from "./environment-copy";
import { unavailable } from "./transfer-source";

export function configureEnvironmentCopy(pool: Pool, config: { releaseTarget?: ReleaseTarget; superadminEmails: string[] },
  env: Record<string, string | undefined>) {
  const target = config.releaseTarget;
  const release = env.VERCEL_GIT_COMMIT_SHA;
  if (!target || !release || !env.PIZZAOS_COPY_PRIVATE_KEY || env.PIZZAOS_SANDBOX_MODE === "demo") return;
  const key = createPrivateKey(env.PIZZAOS_COPY_PRIVATE_KEY);
  const peers: CopyNetwork["peers"] = {};
  for (const id of ["pilot", "sandbox", "production"] as const) {
    if (id === target) continue;
    const prefix = "PIZZAOS_COPY_" + id.toUpperCase();
    const pem = env[prefix + "_PUBLIC_KEY"];
    const origin = env[prefix + "_PRIVATE_ORIGIN"];
    if (!pem || !origin) continue;
    const url = new URL(origin);
    if (url.protocol !== "https:" || url.origin !== origin) unavailable();
    peers[id] = {
      key: createPublicKey(pem),
      async send(message) {
        const response = await fetch(origin + "/v1/internal/store-copy/" + target, {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(message),
          redirect: "error", signal: AbortSignal.timeout(22000)
        });
        if (!response.ok) unavailable();
        return response.json();
      }
    };
  }
  return environmentCopy(pool, { target, key, release, admins: new Set(config.superadminEmails), peers });
}
