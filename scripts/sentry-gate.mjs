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
    const response = await request("https://api.pilot.pizzaos.app/v1/pilot/" + path + "/check", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
      headers: { "content-type": "application/json" }, body: JSON.stringify(target)
    });
    if (response.status !== 204) throw Error("Autorizzazione al rilascio non confermata");
  }
}

// Enforce the most sensitive exclusions independently of the worker's risk assessment.
function checkExecutionFiles(pr, api) {
  const files = api("pulls/" + pr.number + "/files?per_page=100");
  const forbidden = /(^|\/)(?:\.github|\.codex|\.agents\/(?:skills|product-definition\/coordination)|AGENTS\.md|scripts|restaurant-onboarding\/(?:service|http)\.|runtime\.|http-app\.|database-|schema\.sql|database-schema|planning(?:\.|-)|execution(?:\.|-)|agent-reports\.|agents\.|agent-runs\.|vision(?:\.|-)|agents-registry\.|pc-power\.|sentry\.|mcp\/agents\.|\.env|[^/]*(?:credential|secret|stripe|payment|oauth|auth-config|permission))/i;
  if (!Array.isArray(files) || !files.length || files.length !== pr.changed_files ||
    files.some(f => !f.filename || forbidden.test(f.filename) || (f.previous_filename && forbidden.test(f.previous_filename))))
    throw Error("Perimetro dell'incarico non verificato");
  return files;
}

// The gate classifies the actual GitHub patch independently of the model's label.
function categories(files) {
  const permitted = [];
  const meta = f => /^\.agents\/product-definition\/mcp-coverage\/[^/]+\.json$/.test(f.filename) && f.status === "added";
  if (files.length > 10 || files.some(f => !f.patch || !["added","modified"].includes(f.status) ||
    !Number.isInteger(f.changes) || f.changes <= 0 ||
    f.patch.split("\n").filter(l => /^[+-]/.test(l)).length !== f.changes ||
    !meta(f) && /(?:^|\/)(?:mcp|checkout|auth|billing|payments|security|integrations|database|sentry|pc-power|agent|execution|planning|runtime|onboarding-service|secrets|migrations|middleware|api\/)/i.test(f.filename))) return [];
  const docs = f => /^(?:docs\/|\.agents\/(?:design|product-definition\/flows)\/|(?:apps|packages|services)\/.+\/README).+/.test(f.filename) && f.filename.endsWith(".md");
  const source = files.filter(f => !docs(f) && !meta(f));
  if (source.some(f => /identity|sign-in|session|operational-email|customer|payment|onboarding(?!\/platform\.module\.css)|marketing|role|platform-integrations|push|access|permission|admin-user|policy|private|user-data|secret|invoice|customer|billing|order|subscription/i.test(f.filename))) return [];
  const test = f => /^(?:apps|packages|services)\/[^/]+\/src\/.+\.test\.tsx?$/.test(f.filename) && f.status === "added" &&
    /^\+\s*(?:it|test)\(/m.test(f.patch) && /^\+\s*(?:await )?expect\(/m.test(f.patch) &&
    !/(?:process\.|node:|fetch\s*\(|\.skip\(|\.only\(|child_process|https?:|@ts-ignore|eslint-disable)/.test(f.patch);
  const css = f => /^apps\/(admin|client|landing)\/src\/.+\.module\.css$/.test(f.filename) &&
    !/^[+-].*(?:url\s*\(|@import|content\s*:|pointer-events|visibility\s*:|display\s*:\s*none|opacity\s*:\s*0|position\s*:\s*(?:fixed|absolute)|z-index|!important|transform\s*:)/im.test(f.patch);
  // Only rename a local binding in a presentation component. No new literals,
  // function calls, JSX copy or business logic. Also require an added test.
  const local = f => {
    if (!/^apps\/(admin|client|landing)\/src\/features\/.+\/(?:components\/[^/]+|[^/]+(?:-view|-card|-panel))\.tsx$/.test(f.filename)
      || f.status !== "modified" || f.changes > 100) return false;
    const lines = sign => f.patch.split("\n").filter(l => l.startsWith(sign)).map(l => l.slice(1)).join("\n");
    const before = lines("-"), after = lines("+");
    const name = s => /^\s*const ([a-z][a-zA-Z0-9]*) = /m.exec(s)?.[1];
    const old = name(before), fresh = name(after);
    if (!old || !fresh || old === fresh || /["'\x60]|\/\/|\/\*|>\s*[A-Za-z]/.test(before + after)) return false;
    const token = n => new RegExp("\\b" + n + "\\b","g");
    const bindingOnly = (text,n) => text.split("\n").every(line => {
      if (line.match(token(n))?.length !== 1) return false;
      const clean = line.trim();
      return clean.startsWith("const " + n + " = ") ||
        new RegExp("^return " + n + "(?:\\.[a-zA-Z0-9_]+)*;?$").test(clean);
    });
    if (!bindingOnly(before,old) || !bindingOnly(after,fresh)) return false;
    return !token(fresh).test(before) && !token(old).test(after) &&
      before.replace(token(old),fresh) === after && (before.match(token(old))?.length ?? 0) > 1;
  };
  const code = source.filter(f => !test(f));
  if (files.every(docs)) permitted.push("Documentazione");
  if (source.length && source.every(test)) permitted.push("Test");
  if (source.length && source.every(css)) permitted.push("Grafica");
  if (code.length === 1 && local(code[0]) && source.some(test)) permitted.push("Pulizia del codice");
  return permitted;
}

function target(pr, api) {
  if (pr.base.ref !== "main" || !pr.head.ref || !sha.test(pr.head.sha) || !Number.isSafeInteger(pr.number))
    throw Error("PR non verificata");
  if (pr.head.ref.startsWith("codex/agent-task-")) {
    const match = /^codex\/agent-task-(T\d+)-[a-z0-9-]+$/.exec(pr.head.ref);
    if (!match) throw Error("Incarico non verificato");
    const files = checkExecutionFiles(pr, api);
    const target = { id: match[1], pr: pr.number, head: pr.head.sha };
    return [/^T0\d{9,}$/.test(target.id) ? { ...target, categories: categories(files) } : target];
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
