import { execFileSync } from "node:child_process";
import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { checkPromotion, destinations } from "./commercial-preflight.mjs";
import { readLedger } from "./pilot-online.mjs";
import { pilotProjects } from "./pilot-release.mjs";
import { profileFiles, repository, requireValid } from "./release-control.mjs";

const validSha = value => typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
const endpoint = "https://api.pilot.pizzaos.app/v1/internal/releases/version";
const components = [
  ["services/checkout-api/src/database-schema/", "Database"],
  ["services/checkout-api/", "API"], ["apps/admin/", "Gestionale e rider"],
  ["apps/client/", "Cliente"], ["apps/landing/", "Landing"], ["packages/", "Pacchetti condivisi"],
  ["docs/", "Documentazione"], [".agents/", "Documentazione"]
];

function deployments(ledger, rows, release, git) {
  const before = rows.findLast(row => row.phase === "prima")?.values;
  const previous = rows.findLast(row => row.phase === "precedente")?.values;
  const base = previous?.sha;
  requireValid(validSha(base) && before && rows.at(-1).values.deployments?.length === pilotProjects.length);
  git("merge-base", "--is-ancestor", base, ledger.sha);
  const seen = new Set();
  const result = {};
  for (const project of pilotProjects) {
    const item = ledger.deployments.find(d => d.projectId === project.id);
    requireValid(!seen.has(item.id));
    seen.add(item.id);
    if (item.release === release) requireValid(item.sha === ledger.sha);
    else {
      const observed = previous.deployments?.filter(d => d.projectId === project.id);
      requireValid(before[project.name] === item.id && observed?.length === 1 && observed[0].id === item.id &&
        observed[0].sha === item.sha && observed[0].release === item.release);
      git("merge-base", "--is-ancestor", item.sha, base);
    }
    result[project.name.slice("pizzaos-".length)] = { id: item.id, sha: item.sha };
  }
  return { base, result };
}

export function registryVersion(env, { read, git, artifact }) {
  const runId = env.SOURCE_RUN;
  requireValid(env.GITHUB_REPOSITORY === repository && env.GITHUB_REF === "refs/heads/main" &&
    ["workflow_dispatch", "workflow_run"].includes(env.GITHUB_EVENT_NAME) &&
    /^[1-9]\d{0,17}$/.test(runId) && validSha(env.GITHUB_SHA) && git("rev-parse", "HEAD") === env.GITHUB_SHA);
  const path = "actions/runs/" + runId;
  const run = read(path);
  const sha = run.head_sha;
  requireValid(validSha(sha) && Number.isSafeInteger(run.run_number) && run.run_number > 0 &&
    Number.isSafeInteger(run.run_attempt) && run.run_attempt > 0);
  if (env.GITHUB_EVENT_NAME === "workflow_run")
    requireValid(env.SOURCE_SHA === sha && env.SOURCE_ATTEMPT === String(run.run_attempt));
  git("merge-base", "--is-ancestor", sha, env.GITHUB_SHA);
  const jobsPath = path + "/attempts/" + run.run_attempt + "/jobs?per_page=100";
  const jobs = read(jobsPath);
  const releases = jobs.jobs.filter(job => job.name === "release");
  requireValid(releases.length === 1 && jobs.jobs.length === jobs.total_count);
  const job = releases[0];
  if (env.GITHUB_EVENT_NAME === "workflow_run" && job.conclusion === "skipped" &&
      jobs.jobs.some(j => j.name === "documentation" && j.conclusion === "success" && j.head_sha === sha)) return null;
  checkPromotion({ target: "sandbox", binding: destinations.sandbox, ref: env.GITHUB_REF, sha, runId },
    name => name === path ? run : name === jobsPath ? jobs : undefined);
  const sourceAttempt = run.run_attempt;
  const release = runId + "-" + sourceAttempt;
  const source = artifact(runId, "release-" + release);
  const ledger = readLedger(source, sha, release);
  const rows = source.trim().split("\n").map(line => JSON.parse(line));
  const { base, result } = deployments(ledger, rows, release, git);
  const changed = git("diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--name-only", "-z", base, sha, "--");
  const labels = changed.split("\0").filter(Boolean).map(file =>
    components.find(([prefix]) => file.startsWith(prefix))?.[1] ?? "Infrastruttura");
  const [profile, schema] = profileFiles.map(file => {
    const object = sha + ":" + file;
    requireValid(git("cat-file", "-t", object) === "blob");
    const value = git("rev-parse", "--verify", object);
    requireValid(validSha(value));
    return value;
  });
  const title = git("show", "-s", "--format=%s", sha).trim().slice(0, 400);
  requireValid(title && typeof job.completed_at === "string");
  const latest = read(path);
  requireValid(latest.status === "completed" && latest.conclusion === "success" &&
    latest.head_sha === sha && latest.run_attempt === sourceAttempt);
  return { run: runId, sourceAttempt, sha, version: run.run_number, title, components: [...new Set(labels)],
    deployments: result, profile, schema, date: new Date(job.completed_at).toISOString() };
}

export async function registerVersion(manifest, key, request = fetch) {
  requireValid(typeof key === "string" && key.length >= 40);
  const response = await request(endpoint, { method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
    headers: { "content-type": "application/json", authorization: "Bearer " + key }, body: JSON.stringify(manifest) });
  requireValid(response.status === 200 && (await response.json()).ok === true);
}

// Never check out the source ref or extract files to the workspace. Read only
// the bounded ledger member of the verified attempt's archive as inert data.
function command(program, args) {
  const { PATH, HOME, GH_TOKEN } = process.env;
  return execFileSync(program, args, { timeout: 30000, maxBuffer: 2 * 1024 * 1024,
    env: { PATH, HOME, ...(program === "gh" && { GH_TOKEN }) }, stdio: ["ignore", "pipe", "pipe"] });
}
const github = name => command("gh", ["api", "repos/" + repository + "/" + name]);
const read = name => JSON.parse(github(name).toString("utf8"));
function artifact(runId, name) {
  const files = read("actions/runs/" + runId + "/artifacts?per_page=100");
  const matches = files.artifacts.filter(file => file.name === name);
  const item = matches[0];
  requireValid(files.total_count === files.artifacts.length && matches.length === 1 && item.expired === false &&
    Number.isSafeInteger(item.id) && item.size_in_bytes > 0 && item.size_in_bytes <= 2 * 1024 * 1024);
  const archive = github("actions/artifacts/" + item.id + "/zip");
  const dir = mkdtempSync(join(tmpdir(), "pizzaos-ledger-"));
  const path = join(dir, "ledger.zip");
  writeFileSync(path, archive, { flag: "wx" });
  try {
    requireValid(command("unzip", ["-Z1", path]).toString("utf8").trim() === "release.jsonl");
    return command("unzip", ["-p", path, "release.jsonl"]).toString("utf8");
  } finally { unlinkSync(path); rmdirSync(dir); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const manifest = registryVersion(process.env, {
      read, artifact, git: (...args) => command("git", args).toString("utf8").trimEnd()
    });
    if (manifest) await registerVersion(manifest, process.env.PIZZAOS_RELEASE_MONITOR_AUTH);
    console.log(manifest ? "Versione Pilot registrata." : "Solo documentazione. Registro invariato.");
  } catch {
    console.error("Registro non confermato. Controllare il run Pilot e riconciliare lo stesso ID senza ripubblicare.");
    process.exitCode = 1;
  }
}
