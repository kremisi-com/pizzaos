import { execFileSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";
import { destinations, checkPromotion } from "./commercial-preflight.mjs";

const repository = "kremisi-com/pizzaos";
function check(ok) {
  if (!ok) throw new Error("Preparazione database bloccata.");
}

// A database check, even on production, is never a release or a promotion.
// Initial preparation locks and checks the empty commercial tables before any DDL.
export function databasePlan(env, read) {
  const target = env.PIZZAOS_RELEASE_TARGET;
  const profile = destinations[target];
  const prepare = env.OPERATION === "prepare";
  check(env.GITHUB_REPOSITORY === repository && env.GITHUB_REF === "refs/heads/main" &&
    env.GITHUB_EVENT_NAME === "workflow_dispatch" && /^[a-f0-9]{40}$/.test(env.GITHUB_SHA) &&
    ["production", "sandbox"].includes(target) &&
    (env.OPERATION === "verify" || prepare || (target === "sandbox" && env.OPERATION === "demo")));
  check(isDeepStrictEqual(JSON.parse(env.PIZZAOS_RELEASE_BINDING), profile));
  if (env.OPERATION === "demo") check(/^[0-9a-f]{64}$/.test(env.OPERATOR_ID));
  check(env.PIZZAOS_DATABASE_APPLICATION_ROLE === profile.database + "_app");
  check(read("git/ref/heads/main").object.sha === env.GITHUB_SHA);
  // Both checks examine the schema shipped on main and verified in Pilot.
  // This is NOT a source authorization for promotion to production.
  const proof = checkPromotion({ target: "sandbox", binding: destinations.sandbox, ref: env.GITHUB_REF,
    sha: env.GITHUB_SHA, runId: env.SOURCE_RUN }, read);
  check(String(proof.sourceAttempt) === env.SOURCE_ATTEMPT);
  return { target, prepare, profile };
}

export function databaseConnection(value, profile, owner) {
  const url = URL.parse(value ?? "");
  check(url && ["postgres:", "postgresql:"].includes(url.protocol) && !url.hash && url.password &&
    (!url.port || url.port === "5432") && url.pathname === "/" + profile.database &&
    (owner ? url.hostname : url.hostname.replace(/-pooler(?=\.)/, "")) === profile.databaseHost &&
    url.username && (url.username === profile.database + "_app") !== owner &&
    ["require", "verify-full"].includes(url.searchParams.get("sslmode")) &&
    [...url.searchParams.keys()].every(k => ["sslmode","channel_binding"].includes(k) && url.searchParams.getAll(k).length === 1));
  return url;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const env = process.env;
    const run = (cmd, args, vars) => execFileSync(cmd, args, {
      env: vars, stdio: ["ignore", "pipe", "pipe"], timeout: 180000, encoding: "utf8"
    });
    const read = path => JSON.parse(run("gh", ["api", "repos/" + repository + "/" + path],
      { PATH: env.PATH, HOME: env.HOME, GH_TOKEN: env.GH_TOKEN }));
    const { profile, prepare, target } = databasePlan(env, read);
    const runtime = databaseConnection(env.DATABASE_URL, profile, false);
    const vars = { PATH: env.PATH, HOME: env.HOME, CI: "true",
      PIZZAOS_EXPECTED_DATABASE_HOST: profile.databaseHost, PIZZAOS_EXPECTED_DATABASE_NAME: profile.database,
      PIZZAOS_EXPECTED_ENVIRONMENT: profile.environment, PIZZAOS_ENVIRONMENT: profile.environment,
      PIZZAOS_RELEASE_TARGET: target, PIZZAOS_DATABASE_APPLICATION_ROLE: env.PIZZAOS_DATABASE_APPLICATION_ROLE,
      DATABASE_URL: env.DATABASE_URL };
    function invoke(command, additional = {}) {
      run("pnpm", ["--filter", "@pizzaos/checkout-api", command], { ...vars, ...additional });
    }
    if (prepare) {
      const owner = databaseConnection(env.PIZZAOS_MIGRATION_DATABASE_URL, profile, true);
      check(owner.password !== runtime.password);
      invoke("release:database", { PIZZAOS_MIGRATION_DATABASE_URL: env.PIZZAOS_MIGRATION_DATABASE_URL });
    }
    invoke("schema:verify");
    console.log(JSON.stringify({ target, sha: env.GITHUB_SHA, source: env.SOURCE_RUN, schema: "verified", prepare }));
  } catch {
    console.error("Schema non verificato. Rileggere lo stato prima di qualsiasi nuovo intervento.");
    process.exitCode = 1;
  }
}
