import { readFileSync } from "node:fs";
import { planCommercialRelease } from "./release-isolation.mjs";

// Offline preflight only. No inherited deployment configuration or provider access.
try {
  const [target, sha, ...extra] = process.argv.slice(2);
  if (extra.length) throw new Error();
  const { inventory, observed } = JSON.parse(readFileSync(0, "utf8"));
  console.log(JSON.stringify(planCommercialRelease(target, sha, inventory, observed)));
} catch {
  console.error("Preflight commerciale bloccato.");
  process.exitCode = 1;
}
