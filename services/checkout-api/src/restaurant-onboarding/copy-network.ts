import { createPrivateKey, createPublicKey } from "node:crypto";
import type { ReleaseTarget } from "@pizzaos/domain";
import type { Pool } from "pg";
import { environmentCopy, type CopyNetwork } from "./environment-copy";
import { releaseId } from "./copy-compatibility";
import { unavailable } from "./transfer-source";

export function configureEnvironmentCopy(pool: Pool, config: { releaseTarget?: ReleaseTarget; superadminEmails: string[] },
  env: Record<string, string | undefined>, issue?: CopyNetwork["issue"], onSandboxCreated?: CopyNetwork["onSandboxCreated"]) {
  const target = config.releaseTarget;
  const release = env.PIZZAOS_RELEASE_SHA ?? env.VERCEL_GIT_COMMIT_SHA;
  if (!target || !release || !env.PIZZAOS_COPY_PRIVATE_KEY || env.PIZZAOS_SANDBOX_MODE === "demo") return;
  if (!releaseId.safeParse(release).success || (env.VERCEL_GIT_COMMIT_SHA && release !== env.VERCEL_GIT_COMMIT_SHA)) unavailable();
  const key = createPrivateKey(env.PIZZAOS_COPY_PRIVATE_KEY);
  if (key.asymmetricKeyType !== "ed25519") unavailable();
  const known = new Set([createPublicKey(key).export({ format: "pem", type: "spki" })]);
  const peers: CopyNetwork["peers"] = {};
  for (const id of ["pilot", "sandbox", "production"] as const) {
    if (id === target) continue;
    const prefix = "PIZZAOS_COPY_" + id.toUpperCase();
    const pem = env[prefix + "_PUBLIC_KEY"];
    const origin = env[prefix + "_PRIVATE_ORIGIN"];
    if (!pem || !origin) {
      if (target !== "pilot") unavailable();
      continue;
    }
    const publicKey = createPublicKey(pem);
    const canonical = publicKey.export({ format: "pem", type: "spki" });
    if (publicKey.asymmetricKeyType !== "ed25519" || known.has(canonical)) unavailable();
    known.add(canonical);
    const url = new URL(origin);
    const allowed = { pilot: "https://api.pilot.pizzaos.app", sandbox: "https://api.sandbox.pizzaos.app",
      production: "https://pizzaos-production-api.vercel.app" };
    if (url.origin !== origin || origin !== allowed[id]) unavailable();
    const automation = id === "production" ? env.PIZZAOS_COPY_PRODUCTION_AUTOMATION : undefined;
    if (id === "production" && !automation) unavailable();
    peers[id] = {
      key: publicKey,
      async send(message, timeoutMs = 22000) {
        const response = await fetch(origin + "/v1/internal/store-copy/" + target, {
          method: "POST", headers: { "content-type": "application/json",
            ...(automation && { "x-vercel-protection-bypass": automation }) }, body: JSON.stringify(message),
          redirect: "error", signal: AbortSignal.timeout(timeoutMs)
        });
        if (!response.ok) unavailable();
        return response.json();
      }
    };
  }
  return environmentCopy(pool, { target, key, release, issue, onSandboxCreated, admins: new Set(config.superadminEmails), peers });
}
