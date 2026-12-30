import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { publishedRun } from "./pilot-history.mjs";

const repo = { full_name: "kremisi-com/pizzaos" };
const release = { id: 1, run_attempt: 2, head_sha: "f3444ba01a56e263c5a49146acc4484dcd9b2fac",
  path: ".github/workflows/pilot-release.yml", event: "push", head_branch: "main",
  repository: repo, head_repository: repo, conclusion: "success" };
const docs = { ...release, id: 2, head_sha: "77199b9e88b9fc10411e79fa16121501154befab" };
const skipped = [{ name: "release", head_sha: docs.head_sha, conclusion: "skipped" },
  { name: "documentation", head_sha: docs.head_sha, conclusion: "success" }];
function history(jobs = skipped, runs = [docs, release]) {
  return async endpoint => {
    if (endpoint.startsWith("actions/workflows/")) return { workflow_runs: runs };
    if (endpoint === "actions/runs/2/attempts/2/jobs?per_page=100") return { total_count: 2, jobs };
    assert.equal(endpoint, "actions/runs/1/attempts/2/jobs?per_page=100");
    return { total_count: 1, jobs: [{ name: "release", conclusion: "success", head_sha: release.head_sha }] };
  };
}
test("dopo un controllo documentale la base Git avanza, il registro continua a puntare ai deployment reali", async () => {
  assert.deepEqual(await publishedRun(history()), { run: release, checked: docs.head_sha });
  assert.deepEqual(await publishedRun(history([], [release])), { run: release, checked: release.head_sha });
  const workflow = readFileSync(new URL("../.github/workflows/pilot-release.yml", import.meta.url), "utf8");
  assert.match(workflow, /previous" == "\$BASE" && "\$GITHUB_EVENT_NAME" == push && "\$DOCUMENTATION" == true/);
  for (const name of ["web", "verify", "migrate", "release"])
    assert.match(workflow.split("\n  " + name + ":")[1].split("    runs-on:")[0].split("    uses:")[0],
      /needs\.plan\.outputs\.documentation != 'true'/);
});
test("nessun recupero implicito con job assenti, non verificati, misti o rilasci di altra origine", async () => {
  await assert.rejects(publishedRun(history(), () => false));
  for (const patch of [{ event: "workflow_dispatch" }, { head_repository: {} }, { head_branch: "other" }])
    await assert.rejects(publishedRun(history(skipped, [{ ...docs, ...patch }, release])));
  for (const jobs of [[], [skipped[0]], [skipped[0], skipped[0]], [skipped[0], { ...skipped[1], conclusion: "failure" }]])
    await assert.rejects(publishedRun(history(jobs)));
});
