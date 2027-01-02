import test from "node:test";
import assert from "node:assert/strict";
import { checkTargets, queueTargets, releaseTargets } from "./sentry-gate.mjs";

const base = "a".repeat(40), fix = "b".repeat(40), head = "c".repeat(40);
const pr = { number: 2, head: { ref: "codex/sentry-fix-1P", sha: fix }, base: { ref: "main", sha: base } };
const targets = [{ pr: 2, head: fix }];
test("incarichi del pilota vincolati a ID, PR e SHA anche nei rilasci cumulativi", async () => {
  const agent = { ...pr, changed_files: 1, head: { ...pr.head, ref: "codex/agent-task-T006-4" } };
  const expected = [{ ...targets[0], id: "T006" }];
  const ref = "refs/heads/gh-readonly-queue/main/pr-2-" + base;
  const files = [{ filename: "apps/admin/src/feature.ts" }];
  assert.deepEqual(queueTargets(ref, p => p.includes("/files?") ? files : agent), expected);
  for (const filename of [".github/workflows/pilot.yml", "scripts/coordinator/runner.py", "packages/domain/src/execution.ts",
    "services/checkout-api/src/mcp/agents.ts", "services/checkout-api/src/schema.sql", "app/stripe.ts",
    "scripts/release-isolation.mjs", "services/checkout-api/src/restaurant-onboarding/service.ts",
    "services/checkout-api/src/restaurant-onboarding/http.ts", "services/checkout-api/src/runtime.ts"]) {
    assert.throws(() => queueTargets(ref, p => p.includes("/files?") ? [{ filename }] : agent));
  }
  assert.throws(() => queueTargets(ref, () => ({ ...agent, head: { ...agent.head, ref: "codex/agent-task-X" } })));
  const api = path => path.startsWith("actions") ? { workflow_runs: [{ head_sha: base }] }
    : path.includes("/files?") ? files : path === "pulls/2" ? { ...agent, merged_at: "ok", merge_commit_sha: fix }
      : [{ ...pr, head: agent.head, merged_at: "ok", merge_commit_sha: fix }];
  assert.throws(() => releaseTargets(fix, path => path === "pulls/2" ? { ...api(path), merge_commit_sha: head } : api(path),
    command => command === "merge-base" ? base : fix));
  assert.deepEqual(releaseTargets(fix, api, command => command === "merge-base" ? base : fix), expected);
  await checkTargets(expected, async (url, init) => {
    assert.equal(url, "https://api.pilot.pizzaos.app/v1/pilot/execution/check");
    assert.deepEqual(JSON.parse(init.body), expected[0]);
    return { status: 204 };
  });
  await assert.rejects(checkTargets(expected, async () => ({ status: 403 })));
});

test("gruppo e rilascio cumulativo richiedono la stessa prova", async () => {
  assert.deepEqual(queueTargets("refs/heads/gh-readonly-queue/main/pr-2-" + base, () => pr), targets);
  const api = path => path.startsWith("actions") ? { workflow_runs: [{ head_sha: base }] }
    : path.includes(fix) ? [{ ...pr, merged_at: "ok", merge_commit_sha: fix }]
    : [{ ...pr, merged_at: "ok", merge_commit_sha: head, head: { ref: "codex/other", sha: head } }];
  const git = command => command === "merge-base" ? base : head + "\n" + fix;
  assert.deepEqual(releaseTargets(head, api, git), targets);
  assert.throws(() => releaseTargets(head, path => path.includes(fix) ? [] : api(path), git));
  assert.throws(() => queueTargets("main", api));
  await checkTargets(targets, async () => ({ status: 204 }));
  for (const status of [200, 403, 503]) await assert.rejects(checkTargets(targets, async () => ({ status })));
  await assert.rejects(checkTargets(targets, async () => { throw Error("offline"); }));
});

test("classifica la patch effettiva delle proposte autonome", () => {
  function scope(...files) {
    const agent = { ...pr, changed_files: files.length, head: { ref: "codex/agent-task-T0000000001-4", sha:fix } };
    const api = path => path.includes("/files?") ? files : agent;
    return queueTargets("refs/heads/gh-readonly-queue/main/pr-2-" + base, api)[0].categories;
  }
  const css = { status:"modified", filename:"apps/admin/src/features/restaurant-onboarding/platform.module.css",
    patch:"-gap: 0;\n+gap: 8px;",changes:2 };
  const tests = { status:"added",filename:"apps/admin/src/test/detail.test.ts",
    patch:"+it('checks', () => {\n+  expect(result).toBe(true);\n+});",changes:3 };
  const component = { status:"modified",filename:"apps/admin/src/features/menu/components/details.tsx",
    patch:"-const n = 1;\n+const count = 1;\n-return n;\n+return count;",changes:4 };
  assert.deepEqual(scope(css),["Grafica"]);
  assert.deepEqual(scope(css,tests),[]);
  assert.deepEqual(scope(tests),["Test"]);
  assert.deepEqual(scope(component,tests),["Pulizia del codice"]);
  const meta = { filename:".agents/product-definition/mcp-coverage/change.json",status:"added",patch:"+{}",changes:1 };
  assert.deepEqual(scope(component,tests,meta),["Pulizia del codice"]);
  assert.deepEqual(scope(css,meta),["Grafica"]);
  for (const expression of ["{ n }","obj.n","<b>n</b>","n.n"]) {
    const patch = "-const n = 1;\n+const count = 1;\n-return " + expression + ";\n+return " + expression.replaceAll("n","count") + ";";
    assert.deepEqual(scope({ ...component,patch },tests,meta),[]);
  }
  assert.deepEqual(scope({ ...component,patch:"-Salva\n+Elimina",changes:2 },tests),[]);
  assert.deepEqual(scope({ ...component,filename:"apps/admin/src/features/identity/components/sign-in-screen.tsx" },tests),[]);
  assert.deepEqual(scope(component,{ ...tests,patch:"+// comment",changes:1 }),[]);
  assert.deepEqual(scope({ ...css,patch:"-gap: 0;\n+display: none;" }),[]);
  assert.deepEqual(scope({ ...css,changes:3 }),[]);
  assert.deepEqual(scope({ status:"added",filename:"docs/testing/example.md",changes:1,patch:"+example" }),["Documentazione"]);
});
