import { execFileSync } from "node:child_process";

const sha = /^[a-f0-9]{40}$/;
const repo = "kremisi-com/pizzaos";
function exec(command, ...args) {
  return execFileSync(command, args, { encoding: "utf8", timeout: 15000 }).trim();
}
function read(path) { return JSON.parse(exec("gh", "api", "repos/" + repo + "/" + path)); }

export async function checkTargets(targets, request = fetch) {
  for (const target of targets) {
    const path = target.id ? "execution" : "sentry";
    const response = await request("https://api.pizzaos.app/v1/pilot/" + path + "/check", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
      headers: { "content-type": "application/json" }, body: JSON.stringify(target)
    });
    if (response.status !== 204) throw Error("Autorizzazione al rilascio non confermata");
  }
}

// Enforce the most sensitive exclusions independently of the worker's risk assessment.
function checkExecutionFiles(pr, api) {
  const files = api("pulls/" + pr.number + "/files?per_page=100");
  const forbidden = /(^|\/)(?:\.github|\.codex|\.agents\/(?:skills|product-definition\/coordination)|AGENTS\.md|scripts|restaurant-onboarding\/(?:service|http)\.|runtime\.|http-app\.|database-|schema\.sql|database-schema|execution(?:\.|-)|agent-runs\.|agents-registry\.|pc-power\.|sentry\.|mcp\/agents\.|\.env|[^/]*(?:credential|secret|stripe|payment|oauth|auth-config|permission))/i;
  if (!Array.isArray(files) || !files.length || files.length !== pr.changed_files ||
    files.some(f => !f.filename || forbidden.test(f.filename) || (f.previous_filename && forbidden.test(f.previous_filename))))
    throw Error("Perimetro dell'incarico non verificato");
}

function target(pr, api) {
  if (pr.base.ref !== "main" || !pr.head.ref || !sha.test(pr.head.sha) || !Number.isSafeInteger(pr.number))
    throw Error("PR non verificata");
  if (pr.head.ref.startsWith("codex/agent-task-")) {
    const match = /^codex\/agent-task-(T\d+)-[a-z0-9-]+$/.exec(pr.head.ref);
    if (!match) throw Error("Incarico non verificato");
    checkExecutionFiles(pr, api);
    return [{ id: match[1], pr: pr.number, head: pr.head.sha }];
  }
  return pr.head.ref.startsWith("codex/sentry-fix-") ? [{ pr: pr.number, head: pr.head.sha }] : [];
}

export function queueTargets(ref, api = read) {
  const match = /^refs\/heads\/gh-readonly-queue\/main\/pr-(\d+)-([a-f0-9]{40})$/.exec(ref);
  if (!match) throw Error("Gruppo non verificato");
  const pr = api("pulls/" + match[1]);
  if (pr.number !== Number(match[1]) || pr.base.sha !== match[2]) throw Error("Base non verificata");
  return target(pr, api);
}

export function releaseTargets(head, api = read, git = (...args) => exec("git", ...args)) {
  const base = api("actions/workflows/pilot-release.yml/runs?branch=main&status=success&per_page=1").workflow_runs[0].head_sha;
  if (!sha.test(base) || !sha.test(head) || git("merge-base", base, head) !== base) throw Error("Base non verificata");
  if (head === base) return [];
  return git("rev-list", "--first-parent", base + ".." + head).split(/\s+/).flatMap(commit => {
    if (!sha.test(commit)) throw Error("Revisione non verificata");
    const prs = api("commits/" + commit + "/pulls").filter(pr => pr.merge_commit_sha === commit && pr.merged_at);
    if (prs.length !== 1) throw Error("Provenienza non verificata");
    const summary = prs[0];
    if (!summary.head.ref?.startsWith("codex/agent-task-")) return target(summary, api);
    const detail = api("pulls/" + summary.number);
    if (detail.number !== summary.number || !detail.merged_at || detail.merge_commit_sha !== commit ||
        detail.head.ref !== summary.head.ref || detail.head.sha !== summary.head.sha) throw Error("Incarico non verificato");
    return target(detail, api);
  });
}

if (process.argv[2] === "--queue") await checkTargets(queueTargets(process.env.GITHUB_REF));
if (process.argv[2] === "--release") await checkTargets(releaseTargets(process.env.GITHUB_SHA));
