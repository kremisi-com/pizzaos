import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const repository = "kremisi-com/pizzaos";
const sha = /^[0-9a-f]{40}$/;
const workflow = ".github/workflows/mcp-contract.yml";

function api(path) {
  return JSON.parse(execFileSync("gh", ["api", "repos/" + repository + "/" + path],
    { encoding: "utf8", timeout: 10000, stdio: ["ignore", "pipe", "pipe"] }));
}

// GitHub supplies the run and attempt-specific job data. No PR artifacts or
// outputs are downloaded into the privileged build.
export function verifiedRun(candidate, read = api, now = Date.now(), git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", timeout: 5000 }).trim()) {
  const { event, base, head, tree, scope, ref } = candidate;
  if (!["landing", "admin", "client"].includes(scope) ||
      ![base, head, tree].every(value => sha.test(value))) return;
  let previousEvent;
  let previousHead;
  if (event === "merge_group") {
    const queue = /^refs\/heads\/gh-readonly-queue\/main\/pr-(\d+)-([a-f0-9]{40})$/.exec(ref);
    if (!queue || queue[2] !== base) return;
    const pr = read("pulls/" + queue[1]);
    if (pr.base.ref !== "main" || pr.base.sha !== base || pr.head.repo.full_name !== repository) return;
    previousEvent = "pull_request";
    previousHead = pr.head.sha;
  } else if (event === "push" && ref === "refs/heads/main") {
    previousEvent = "merge_group";
    previousHead = head;
  } else return;
  if (!sha.test(previousHead)) return;

  // A PR with a different tree (including a changed workflow) cannot vouch for
  // a merge group, even if it reports an identical step name.
  if (event === "merge_group" && (git("rev-parse", previousHead + "^{tree}") !== tree ||
      git("merge-base", base, previousHead) !== base)) return;
  const path = "actions/workflows/mcp-contract.yml/runs?event=" + previousEvent + "&head_sha=" + previousHead;
  const [run] = read(path).workflow_runs;
  if (!run || run.event !== previousEvent || run.head_sha !== previousHead || run.path !== workflow ||
      run.repository.full_name !== repository || run.head_repository.full_name !== repository ||
      run.status !== "completed" || run.conclusion !== "success" || run.run_attempt !== 1 ||
      !Number.isSafeInteger(run.id) || !(Math.abs(now - Date.parse(run.created_at)) < 3600000)) return;

  const jobs = read("actions/runs/" + run.id + "/attempts/1/jobs?per_page=100");
  if (jobs.total_count !== jobs.jobs.length) return;
  for (const name of ["changes / detect", "web / pilot", "web / build", "api / verify", "dependencies", "integration"]) {
    const matches = jobs.jobs.filter(job => job.name === name);
    if (matches.length !== 1 || matches[0].conclusion !== "success") return;
    if (name === "integration" && !matches[0].steps.some(step =>
      step.name === ["verified", base, tree, scope].join(" ") && step.conclusion === "success")) return;
  }
  return run.id;
}

if (process.argv[2] === "--verify-run") {
  const env = process.env;
  try {
    const id = verifiedRun({ event: env.GITHUB_EVENT_NAME, base: env.BASE, head: env.GITHUB_SHA,
      tree: env.TREE, scope: env.SCOPE, ref: env.GITHUB_REF });
    if (id) {
      console.log("Controlli già superati nel run", id);
      appendFileSync(env.GITHUB_OUTPUT, "verified=" + id + "\n");
    }
  } catch {
    console.log("Prova CI non disponibile. Ripeto le verifiche.");
  }
}
