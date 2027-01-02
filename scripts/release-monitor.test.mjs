import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pilotTeam } from "./pilot-release.mjs";
import { projectsFor, repository } from "./release-control.mjs";
import { checkBackup, monitor } from "./release-monitor.mjs";

const now = Date.now();
const sha = "f3444ba01a56e263c5a49146acc4484dcd9b2fac";
const identity = { full_name: repository };
const env = { GITHUB_REPOSITORY: repository, GITHUB_REF: "refs/heads/main", GITHUB_EVENT_NAME: "schedule",
  GH_TOKEN: "github_test", VERCEL_TOKEN: "vercel_test", VERCEL_BYPASS_PRODUCTION_API: "protection", PIZZAOS_RELEASE_MONITOR_AUTH: "q".repeat(48) };

function backup(patch = {}) {
  const run = { path: ".github/workflows/pilot-backup.yml", head_branch: "main", event: "schedule",
    head_sha: sha, run_attempt: 1, repository: identity, head_repository: identity, conclusion: "success",
    created_at: new Date(now - 3600000).toISOString(), ...patch };
  return path => {
    if (path.includes("pilot-backup.yml")) return { workflow_runs: [{ ...run, id: 2 }, { ...run, id: 1 }] };
    const mode = path.includes("/runs/1/") ? "" : " --check";
    return { jobs: [{ name: "backup", conclusion: "success", head_sha: sha,
      steps: [{ name: "Run python scripts/pilot-backup/backup.py" + mode, conclusion: "success" }] }] };
  };
}

test("backup requires independent, recent, scheduled and successful copy and validation jobs", async () => {
  await checkBackup(backup(), now);
  for (const patch of [
    { head_repository: { full_name: "fork" } }, { event: "workflow_dispatch" }, { head_branch: "test" },
    { created_at: new Date(now - 31 * 3600000).toISOString() }, { conclusion: "skipped" },
    { head_sha: "other" }, { conclusion: "failure" }
  ]) await assert.rejects(() => checkBackup(backup(patch), now));
  await assert.rejects(() => checkBackup(path => backup()(path.replace("/runs/2/", "/runs/1/")), now));
});

function fixture(live = false) {
  const projects = [...projectsFor("sandbox"), ...projectsFor("production", live)];
  const id = p => "dpl_ID" + projects.indexOf(p);
  const state = { writes: [], bad: new Set() };
  state.request = async (url, opts) => {
    const { host, pathname } = new URL(url);
    const key = pathname.split("/").at(-1);
    if (opts.redirect !== "manual") assert.equal(opts.redirect, "error");
    if (state.bad.has(key) || state.bad.has(host)) throw Error("secret upstream messages");
    if (host === "api.vercel.com") {
      assert.equal(opts.headers.authorization, "Bearer vercel_test");
      assert.equal(opts.method, undefined);
      if (pathname.startsWith("/v9/projects/")) {
        const p = projects.find(p => p.id === key);
        return Response.json({ lastAliasRequest: null, id: p.id, rootDirectory: p.directory, accountId: pilotTeam,
          targets: { production: { id: id(p) } } });
      }
      if (pathname.startsWith("/v4/aliases/")) {
        const p = projects.find(p => p.hosts.includes(key));
        return Response.json({ alias: key, deploymentId: id(p), projectId: p.id });
      }
      const p = projects.find(p => id(p) === key);
      return Response.json({ id: key, teamId: pilotTeam, projectId: p.id, target: "production",
        readyState: "READY", url: "verified.vercel.app", meta: { githubCommitSha: sha, ...(p.publicMode && { pizzaosProfile: "public" }) } });
    }
    if (host === "api.github.com") {
      assert.equal(opts.headers.authorization, "Bearer github_test");
      assert.equal(opts.method, undefined);
      return Response.json(backup()(pathname));
    }
    if (pathname === "/v1/internal/releases/monitor") {
      assert.equal(host, "api.pilot.pizzaos.app");
      assert.equal(opts.headers.authorization, "Bearer " + env.PIZZAOS_RELEASE_MONITOR_AUTH);
      state.writes.push(JSON.parse(opts.body));
      return Response.json({ ok: true });
    }
    assert.equal(opts.headers?.authorization, undefined);
    if (live && projects.some(p => p.publicMode && p.hosts.includes(host))) {
      assert.equal(opts.headers?.["x-vercel-protection-bypass"], undefined);
      const surface = host.startsWith("www.") ? "landing" : host.split(".")[0];
      if (pathname === "/health" || pathname === "/api/deploy-probe")
        return Response.json({ target: "production", mode: "public", status: "ok", paymentsDisabled: true, sha, surface });
      if (pathname === "/v1/pilot/session") return Response.json({}, { status: 403 });
      return new Response("<title>PizzaOS</title>", { headers: { "content-type": "text/html" } });
    }
    if (pathname === "/health") return Response.json({ status: "ok" });
    if (pathname === "/v1/pilot/session") return Response.json({}, { status: host.includes("production") ? 404 : 403 });
    if (pathname === "/v1/internal/store-copy/pilot") {
      assert.equal(opts.body, "{}");
      return Response.json({ code: "forbidden" }, { status: 403 });
    }
    const title = ({ admin: "Admin", client: "Client", rider: "Rider" })[host.split(".")[0]] ?? "|";
    return new Response("<title>PizzaOS " + title + "</title>Accesso su invito Sandbox PizzaOS",
      { headers: { "content-type": "text/html" } });
  };
  return state;
}

test("monitor observes five bound deployments and sends a single sanitized observation", async () => {
  const fixtureState = fixture();
  await monitor(env, fixtureState.request);
  assert.equal(fixtureState.writes.length, 1);
  const [{ date, deployments, warnings }] = fixtureState.writes;
  assert.equal(new Date(date).toISOString(), date);
  assert.deepEqual(warnings, []);
  assert.deepEqual(Object.keys(deployments.production), ["api"]);
  assert.deepEqual(deployments.production.api, { id: "dpl_ID4", sha });
  assert.equal(Object.keys(deployments.sandbox).length, 4);
});

test("partial failures keep other revisions, omit split projects and never leak provider errors", async () => {
  const f = fixture();
  f.bad.add("api.github.com");
  f.bad.add("rider.sandbox.pizzaos.app");
  f.bad.add("client.pilot.pizzaos.app");
  await monitor(env, f.request);
  assert.equal(f.writes[0].deployments.sandbox.admin, undefined);
  assert.equal(f.writes[0].deployments.sandbox.client.sha, sha);
  assert.equal(f.writes[0].warnings.length, 4);
  assert.doesNotMatch(JSON.stringify(f.writes), /secret|vercel_test|github_test/);
});

test("monitor excludes untrusted event contexts and refuses unacknowledged writes", async () => {
  const f = fixture();
  for (const patch of [{ GITHUB_REF: "refs/heads/other" }, { GITHUB_EVENT_NAME: "pull_request" },
    { GITHUB_REPOSITORY: "fork/pizzaos" }, { PIZZAOS_RELEASE_MONITOR_AUTH: "" }])
    await assert.rejects(() => monitor({ ...env, ...patch }, f.request));
  f.bad.add("monitor");
  await assert.rejects(() => monitor(env, f.request));
  assert.deepEqual(f.writes, []);
  const workflow = readFileSync(new URL("../.github/workflows/release-monitor.yml", import.meta.url), "utf8");
  assert.match(workflow, /workflow_run\.conclusion == 'success'/);
  assert.match(workflow, /workflow_run\.head_repository\.full_name == 'kremisi-com\/pizzaos'/);
  assert.match(workflow, /vars\.PIZZAOS_RELEASE_MONITOR_ENABLED == 'true'/);
  assert.match(workflow, /ref: refs\/heads\/main/);
  assert.doesNotMatch(workflow, /download-artifact|actions\/cache|contents: write/);
});

test("public monitor reports all components without using private protection credentials", async () => {
  const f = fixture(true);
  const live = { ...env, PIZZAOS_PRODUCTION_MODE: "public", PIZZAOS_PILOT_ALIASES: "dedicated" };
  await monitor(live, f.request);
  assert.deepEqual(f.writes[0].warnings, []);
  assert.deepEqual(Object.keys(f.writes[0].deployments.production).sort(), ["admin", "api", "client", "landing"]);
  await monitor(live, (url, opts) => new URL(url).hostname === "rider.pizzaos.app"
    ? Response.json({}, { status: 503 }) : f.request(url, opts));
  assert.equal(f.writes[1].warnings.length, 1);
  assert.match(f.writes[1].warnings[0], /rider\.pizzaos\.app/);
});
