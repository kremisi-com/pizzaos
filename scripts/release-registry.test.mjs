import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registryVersion, registerVersion } from "./release-registry.mjs";
import { pilotProjects } from "./pilot-release.mjs";

const sha = "a".repeat(40);
const previous = "b".repeat(40);
const old = "c".repeat(40);
const head = "d".repeat(40);
const repository = { full_name: "kremisi-com/pizzaos" };
const release = { name: "release", conclusion: "success", head_sha: sha, completed_at: "2026-12-29T12:00:00Z" };
const title = "Correzione $(false) #42";
function fixture() {
  const env = { GITHUB_REPOSITORY: repository.full_name, GITHUB_REF: "refs/heads/main", GITHUB_SHA: head,
    GITHUB_EVENT_NAME: "workflow_run", SOURCE_RUN: "21", SOURCE_ATTEMPT: "2", SOURCE_SHA: sha };
  const run = { id: 21, run_number: 4, run_attempt: 2, head_sha: sha, event: "push",
    path: ".github/workflows/pilot-release.yml", status: "completed", conclusion: "success",
    head_branch: "main", repository, head_repository: repository };
  const jobs = [{ ...release }];
  const deployments = pilotProjects.map((p, index) => ({ projectId: p.id, id: "dpl_ID" + index,
    sha: index === 1 ? sha : old, release: index === 1 ? "21-2" : "15-1" }));
  const after = Object.fromEntries(pilotProjects.map((p, index) => [p.name, deployments[index].id]));
  for (const [i, host] of ["api", "admin", "client", "www", "rider"].entries())
    after[host + ".pizzaos.app"] = deployments[i === 4 ? 1 : i].id;
  const before = { ...after, "pizzaos-admin": "dpl_old" };
  const baseline = deployments.map((item, index) => index === 1
    ? { ...item, id: "dpl_old", release: "19-1", sha: previous } : { ...item });
  const rows = [{ phase: "prima", values: before }, { phase: "precedente", values: { sha: previous, deployments: baseline } },
    { phase: "dopo", values: after }, { phase: "verificata", values: { sha, deployments } }];
  const ports = {
    read(path) {
      if (path === "actions/runs/21") return run;
      assert.equal(path, "actions/runs/21/attempts/2/jobs?per_page=100");
      return { jobs, total_count: jobs.length };
    },
    git(command, ...args) {
      if (command === "rev-parse") return args[0] === "HEAD" ? head : previous;
      if (command === "cat-file") return "blob";
      if (command === "diff") {
        assert.deepEqual(args.slice(-3), [previous, sha, "--"]);
        return "apps/admin/src/home.ts\0apps/admin/src/logo.ts\0";
      }
      if (command === "show") return title;
      assert.equal(command, "merge-base");
      assert.ok([[sha, head], [previous, sha], [old, previous]].some(([x, y]) => args[1] === x && args[2] === y));
    },
    artifact(runId, name) {
      assert.equal(runId, "21");
      assert.equal(name, "release-21-2");
      return rows.map(row => JSON.stringify(row)).join("\n");
    }
  };
  return { env, ports, deployments, run, jobs, rows, before, read: () => registryVersion(env, ports) };
}

test("registra soltanto la versione confermata distinguendo gli ID e SHA riusati", () => {
  const f = fixture();
  const version = f.read();
  assert.deepEqual(version, { run: "21", sourceAttempt: 2, version: 4, sha, title, components: ["Gestionale e rider"],
    profile: previous, schema: previous, date: "2026-12-29T12:00:00.000Z",
    deployments: { api: { id: "dpl_ID0", sha: old }, admin: { id: "dpl_ID1", sha },
      client: { id: "dpl_ID2", sha: old }, landing: { id: "dpl_ID3", sha: old } } });
  f.env.GITHUB_EVENT_NAME = "workflow_dispatch";
  delete f.env.SOURCE_SHA;
  delete f.env.SOURCE_ATTEMPT;
  assert.deepEqual(f.read(), version);
});
test("nessun invio per la sola documentazione o per una pubblicazione saltata", () => {
  const f = fixture();
  f.jobs[0].conclusion = "skipped";
  assert.throws(f.read);
  f.jobs.push({ ...release, name: "documentation" });
  f.ports.artifact = () => assert.fail();
  assert.equal(f.read(), null);
});
test("rifiuta sorgente non verificata, tentativo differente o registro divergente", () => {
  for (const patch of [{ SOURCE_RUN: "21/jobs" }, { SOURCE_ATTEMPT: "1" }, { SOURCE_SHA: old },
    { GITHUB_REF: "refs/tags/main" }, { GITHUB_EVENT_NAME: "pull_request" }, { GITHUB_REPOSITORY: "other/name" }]) {
    const f = fixture();
    Object.assign(f.env, patch);
    assert.throws(f.read);
  }
  for (const patch of [{ head_branch: "other" }, { path: "other.yml" }, { status: "queued" },
    { event: "pull_request" }, { head_repository: {} }, { conclusion: "failure" }]) {
    const f = fixture();
    Object.assign(f.run, patch);
    assert.throws(f.read);
  }
  for (const alter of [f => f.jobs.pop(), f => f.jobs.push(release), f => f.rows.pop(),
    f => { f.before["pizzaos-api"] = "dpl_other"; }, f => { f.deployments[0].sha = previous; },
    f => { f.rows[1].values.deployments[0].release = "12-1"; },
    f => { f.deployments[1].release = "21-1"; }, f => { f.deployments[3].id = "dpl_unknown"; },
    f => { f.ports.git = () => { throw Error("non antenata"); }; },
    f => { const read = f.ports.artifact; f.ports.artifact = (...args) => { f.run.run_attempt++; return read(...args); }; }]) {
    const f = fixture();
    alter(f);
    assert.throws(f.read);
  }
});
test("invia solo all'API Pilot e non riprova dopo un esito incerto", async () => {
  const calls = [];
  const post = async (url, options) => {
    calls.push(url);
    assert.equal(url, "https://api.pilot.pizzaos.app/v1/internal/releases/version");
    assert.equal(options.redirect, "error");
    assert.equal(options.method, "POST");
    return new Response(null, { status: 503 });
  };
  const manifest = fixture().read();
  await assert.rejects(registerVersion(manifest, undefined, post));
  assert.equal(calls.length, 0);
  await assert.rejects(registerVersion(manifest, "x".repeat(40), post));
  assert.equal(calls.length, 1);
  await assert.rejects(registerVersion(manifest, "x".repeat(40), async () => new Response("<html/>")));
  await assert.rejects(registerVersion(manifest, "x".repeat(40), async () => Response.json({ ok: false })));
  await registerVersion(manifest, "x".repeat(40), async () => Response.json({ ok: true }));
});
test("checkout fidato di main senza codice della sorgente o archivio eseguibile", () => {
  const workflow = readFileSync(new URL("../.github/workflows/release-registry.yml", import.meta.url), "utf8");
  assert.match(workflow, /ref: \$\{\{ github\.sha \}\}/);
  assert.doesNotMatch(workflow, /ref: .*head_sha|download-artifact|actions: write|contents: write/);
});
