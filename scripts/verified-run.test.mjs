import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { verifiedRun } from "./verified-run.mjs";

const base = "1".repeat(40), tree = "2".repeat(40), head = "3".repeat(40);
const repo = { full_name: "kremisi-com/pizzaos" };
function fixture(event = "merge_group") {
  const queue = event === "merge_group";
  const request = { base, head, tree, scope: "landing", event,
    ref: queue ? "refs/heads/gh-readonly-queue/main/pr-34-" + base : "refs/heads/main" };
  const pr = { base: { ref: "main", sha: base }, head: { repo, sha: "4".repeat(40) } };
  const run = { id: 12, path: ".github/workflows/mcp-contract.yml", run_attempt: 1,
    head_sha: queue ? pr.head.sha : head, event: queue ? "pull_request" : "merge_group",
    repository: repo, head_repository: repo, created_at: new Date().toISOString(),
    status: "completed", conclusion: "success" };
  const jobs = ["changes / detect", "web / pilot", "web / build", "api / verify", "dependencies", "integration"]
    .map(name => ({ name, conclusion: "success", steps: [] }));
  jobs.at(-1).steps.push({ name: "verified " + base + " " + tree + " landing", conclusion: "success" });
  const read = path => path.startsWith("pulls/") ? pr : path.includes("/attempts/1/jobs") ?
    { jobs, total_count: 6 } : { workflow_runs: [run] };
  const check = (git = command => command === "rev-parse" ? tree : base) => verifiedRun(request, read, Date.now(), git);
  return { check, request, run, jobs, pr };
}
for (const event of ["merge_group", "push"]) {
  test(event + " richiede il run riuscito e la stessa base, albero e superficie", () => {
    assert.equal(fixture(event).check(), 12);
    for (const patch of [{ base: head }, { tree: head }, { scope: "admin" }, { scope: "full" },
      { ref: "refs/heads/fake" }, { event: "schedule" }]) {
      const f = fixture(event);
      Object.assign(f.request, patch);
      assert.equal(f.check(), undefined);
    }
    for (const patch of [{ path: "other" }, { event: "workflow_dispatch" }, { head_sha: tree },
      { run_attempt: 2 }, { conclusion: "failure" }, { status: "in_progress" }, { created_at: "2020-01-01" },
      { repository: {} }, { head_repository: {} }]) {
      const f = fixture(event);
      Object.assign(f.run, patch);
      assert.equal(f.check(), undefined);
    }
    for (const job of fixture(event).jobs.keys()) {
      const f = fixture(event);
      f.jobs[job].conclusion = "skipped";
      assert.equal(f.check(), undefined);
    }
    const f = fixture(event);
    f.jobs.at(-1).steps[0].conclusion = "failure";
    assert.equal(f.check(), undefined);
  });
}
test("la coda respinge fork, albero del ramo diverso e base non antenata", () => {
  const f = fixture();
  assert.equal(f.check(() => head), undefined);
  assert.equal(f.check(() => tree), undefined);
  f.pr.head.repo = {};
  assert.equal(f.check(), undefined);
});

test("una prova non valida o mancante non disattiva le verifiche", () => {
  for (const patch of [jobs => jobs.pop(), jobs => { jobs[0] = jobs[1]; },
    jobs => { jobs.at(-1).steps[0].name += " extra"; }]) {
    const f = fixture();
    patch(f.jobs);
    assert.equal(f.check(), undefined);
  }
  for (const event of ["pull_request", "schedule", "workflow_dispatch"]) {
    assert.equal(verifiedRun({ ...fixture().request, event }, () => assert.fail()), undefined);
  }
});

test("l'autorizzazione di rilascio resta vincolata ai job e alla base", () => {
  const release = readFileSync(new URL("../.github/workflows/pilot-release.yml", import.meta.url), "utf8");
  const gate = release.split("  release:")[1].split("    runs-on:")[0];
  for (const name of ["web", "verify", "plan"]) assert.ok(gate.includes("needs." + name + ".result == 'success'"));
  assert.match(gate, /scope == 'full' && needs\.migrate\.result == 'success'/);
  assert.match(gate, /scope != 'full' && needs\.migrate\.result == 'skipped'/);
  assert.ok(release.includes('if [[ "$previous" != "$BASE" || "$GITHUB_EVENT_NAME" != push ]]; then SCOPE=full; fi'));
  assert.doesNotMatch(release, /cache: pnpm/);
  const scope = readFileSync(new URL("../.github/workflows/scope.yml", import.meta.url), "utf8");
  for (const script of ["change-scope", "verified-run"]) assert.ok(scope.includes('git show "$BASE:scripts/' + script + '.mjs"'));
});
