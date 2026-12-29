import { execFileSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";

// Public resource identities, checked against the selected GitHub environment.
// No credentials, connection strings or access to the release providers.
export const destinations = {
  "sandbox": {
    "api": "prj_eErlRhbnbvgJb0ruR9gQa2piJ9dU",
    "admin": "prj_mPOZSDoPv4dDFGaR99wyUoPseOYp",
    "client": "prj_ZR6At3gXxoHnsVzQWYiDH80A1pFm",
    "landing": "prj_s1rFUIYT6IAZUx8w0JOIpUXj5Wfl",
    "databaseHost": "ep-delicate-hill-bge3gait.c-9.eu-central-1.aws.neon.tech",
    "database": "pizzaos_sandbox",
    "releaseTarget": "sandbox",
    "environment": "test",
    "backup": "pizzaos-sandbox-backup"
  },
  "production": {
    "api": "prj_arSVtSd0DzQqywG2WrVyjMYAl6bW",
    "admin": "prj_1W1HbbZTg3xpSXYK9CKFAbrnzZKF",
    "client": "prj_c0ceYqCGoenaBQ2UPpoLyEr8IZ0P",
    "landing": "prj_eG5uTEjVNoVOUBf5vxlyVSZS0om5",
    "databaseHost": "ep-holy-field-bglagp2r.c-9.eu-central-1.aws.neon.tech",
    "database": "pizzaos_production",
    "releaseTarget": "production",
    "environment": "production",
    "backup": "pizzaos-production-backup"
  }
};

const repository = "kremisi-com/pizzaos";
function requireMatch(ok) {
  if (!ok) throw new Error("Destinazione o versione precedente non verificata.");
}

export function checkPromotion({ target, binding, sha, ref, runId }, read) {
  requireMatch(Object.hasOwn(destinations, target) && isDeepStrictEqual(binding, destinations[target]));
  requireMatch(ref === "refs/heads/main" && /^[a-f0-9]{40}$/.test(sha) && /^[1-9]\d*$/.test(runId));
  const sandbox = target === "sandbox";
  const path = sandbox ? "pilot-release.yml" : "sandbox-release.yml";
  const run = read("actions/runs/" + runId);
  requireMatch(String(run.id) === runId && run.path === ".github/workflows/" + path &&
    run.repository?.full_name === repository && run.head_repository?.full_name === repository &&
    run.head_sha === sha && run.head_branch === "main" && run.status === "completed" &&
    run.conclusion === "success" && Number.isSafeInteger(run.run_attempt) && run.run_attempt > 0 &&
    (run.event === "workflow_dispatch" || (sandbox && run.event === "push")));
  const jobs = read("actions/runs/" + runId + "/attempts/" + run.run_attempt + "/jobs?per_page=100");
  requireMatch(jobs.jobs.length === jobs.total_count &&
    jobs.jobs.filter(job => job.name === "release" && job.conclusion === "success" && job.head_sha === sha).length === 1);
  return { target, sha, runId, sourceAttempt: run.run_attempt, source: sandbox ? "pilot" : "sandbox" };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  const read = path => JSON.parse(execFileSync("gh", ["api", "repos/" + repository + "/" + path],
    { encoding: "utf8", timeout: 15000, stdio: ["ignore", "pipe", "pipe"] }));
  requireMatch(/^[1-9]\d*$/.test(env.SOURCE_RUN) && /^[a-f0-9]{40}$/.test(env.GITHUB_SHA));
  const sha = read("actions/runs/" + env.SOURCE_RUN).head_sha;
  requireMatch(/^[a-f0-9]{40}$/.test(sha));
  execFileSync("git", ["merge-base", "--is-ancestor", sha, env.GITHUB_SHA], { stdio: "ignore" });
  const proof = checkPromotion({
    target: env.PIZZAOS_RELEASE_TARGET, binding: JSON.parse(env.PIZZAOS_RELEASE_BINDING),
    sha, ref: env.GITHUB_REF, runId: env.SOURCE_RUN
  }, read);
  console.log(JSON.stringify(proof));
  console.log("Verificati solo origine e inventario. Rilascio commerciale sospeso in attesa di T024.");
}
