import test from "node:test";
import assert from "node:assert/strict";
import { checkTargets, queueTargets, releaseTargets } from "./sentry-gate.mjs";

const base = "a".repeat(40), fix = "b".repeat(40), head = "c".repeat(40);
const pr = { number: 2, head: { ref: "codex/sentry-fix-1P", sha: fix }, base: { ref: "main", sha: base } };
const targets = [{ pr: 2, head: fix }];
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
