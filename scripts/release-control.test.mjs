import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pilotTeam } from "./pilot-release.mjs";
import { destinations } from "./commercial-preflight.mjs";
import {
  activate, prepare, projectsFor, releaseRequest, repository, selectSource, snapshot, verifyBinding
} from "./release-control.mjs";
import { checkPublic, checkApi, checkProductionAlias, checkWeb, pilotCallback, stageArguments } from "./release-provider.mjs";

const older = "f3444ba01a56e263c5a49146acc4484dcd9b2fac";
const source = { sha: "a".repeat(40), attempt: 2 };
const env = {
  GITHUB_REPOSITORY: repository, GITHUB_REF: "refs/heads/main", GITHUB_EVENT_NAME: "workflow_dispatch",
  GITHUB_RUN_ATTEMPT: "1", GITHUB_RUN_ID: "902", GITHUB_SHA: "b".repeat(40),
  TARGET: "sandbox", OPERATION: "publish", SOURCE_RUN: "41", EXPECTED_SHA: older,
  REQUEST_ID: "9ab1d28d-878f-43ee-b08a-4243444af702"
};
const command = { ...releaseRequest(env), sourceAttempt: "2" };

test("only one target, a full expected revision and the first attempt from trusted main", () => {
  for (const patch of [
    { GITHUB_REPOSITORY: "other/fork" }, { GITHUB_REF: "refs/tags/main" }, { GITHUB_EVENT_NAME: "push" },
    { GITHUB_RUN_ATTEMPT: "2" }, { TARGET: "pilot" }, { OPERATION: "enable" }, { SOURCE_RUN: "../" },
    { REQUEST_ID: "foo" }, { EXPECTED_SHA: "f3444ba0" }, { EXPECTED_SHA: older.toUpperCase() }
  ]) assert.throws(() => releaseRequest({ ...env, ...patch }));
  assert.throws(() => verifyBinding(command, destinations.production, "pizzaos_sandbox_app"));
  assert.throws(() => verifyBinding(command, destinations.sandbox, "pizzaos_production_app"));
  assert.equal(verifyBinding(command, destinations.sandbox, "pizzaos_sandbox_app"), destinations.sandbox);
  assert.throws(() => projectsFor("pilot"));
  assert.deepEqual(projectsFor("production").map(project => project.id), [destinations.production.api]);
  assert.deepEqual(projectsFor("sandbox").map(project => project.name), ["api", "admin", "client", "landing"]);
});

test("older Pilot candidate must be verified, on main and compatible with today's schema and operational profiles", () => {
  const identity = { full_name: repository };
  const run = { id: 41, path: ".github/workflows/pilot-release.yml", repository: identity, head_repository: identity,
    head_sha: source.sha, head_branch: "main", event: "push", run_attempt: 2, status: "completed", conclusion: "success" };
  const job = { name: "release", conclusion: "success", head_sha: source.sha };
  const reads = {
    read(path) {
      if (path === "git/ref/heads/main") return { object: { sha: env.GITHUB_SHA } };
      if (path === "actions/runs/41") return run;
      assert.equal(path, "actions/runs/41/attempts/2/jobs?per_page=100");
      return { total_count: 1, jobs: [job] };
    },
    ancestor: () => true,
    blob: () => older
  };
  const select = (patch, input = command) => selectSource(input, env.GITHUB_SHA, { ...reads, ...patch });
  assert.deepEqual(select({}), source);
  assert.deepEqual(select({}, { ...command, target: "production" }), source);
  assert.throws(() => select({ ancestor: () => false }));
  for (const name of ["release-profile.json", "contract.ts"]) {
    assert.throws(() => select({ blob: (sha, path) => path.endsWith(name) ? sha : older }));
  }
  assert.throws(() => select({ blob: () => "" }));
  assert.deepEqual(select({ blob: () => "" }, { ...command, operation: "verify" }), { sha: older, attempt: 2 });
  job.conclusion = "skipped";
  assert.throws(() => select({}));
  job.conclusion = "success";
  run.head_branch = "feature";
  assert.throws(() => select({}));
});

function fixture(target = "sandbox", operation = "publish", publicMode = false) {
  const request = { ...command, target, operation, publicMode };
  const selected = operation === "verify" ? { ...source, sha: older } : source;
  const projects = projectsFor(target, publicMode);
  const old = project => "dpl_before" + project.name;
  const next = project => "dpl_after" + project.name;
  const current = new Map(projects.map(p => [p.id, old(p)]));
  const deploys = new Map();
  const promoted = [];
  const staged = [];
  const raw = (project, id, sha) => ({
    id, projectId: project.id, teamId: pilotTeam, readyState: "READY", target: "production",
    url: project.name + "-deploy.vercel.app", meta: { githubCommitSha: sha, pizzaosRelease: command.requestId, ...(publicMode && { pizzaosProfile: "public" }) }
  });
  for (const project of projects) deploys.set(old(project), raw(project, old(project), older));
  const ports = {
    project: p => ({ lastAliasRequest: null, id: p.id, accountId: pilotTeam, rootDirectory: p.directory, targets: { production: { id: current.get(p.id) } } }),
    alias(host) {
      const project = projects.find(p => p.hosts.includes(host));
      return { alias: host, projectId: project.id, deploymentId: current.get(project.id) };
    },
    inspect: id => deploys.get(id),
    stage(p, sha) {
      staged.push(p.name);
      deploys.set(next(p), raw(p, next(p), sha));
      return next(p);
    },
    promote(p, id) { promoted.push(id); current.set(p.id, id); },
    waitFor: check => check(),
    authorized() {}, record() {}, checkApi() {}, checkOnline() {}, probe() {}
  };
  const stage = () => prepare(request, selected, ports);
  const publish = manifest => activate(request, selected, manifest, ports);
  return { request, selected, stage, publish, promoted, staged, current, projects, deploys, ports };
}

test("all four Sandbox deployments stage first, promotion follows their verified IDs", async () => {
  const f = fixture();
  const manifest = await f.stage();
  assert.deepEqual(f.staged, ["api", "admin", "client", "landing"]);
  assert.deepEqual(f.promoted, []);
  assert.equal(await f.publish(manifest), "success");
  assert.deepEqual(f.promoted, Object.values(manifest.after).map(d => d.id));
  assert.deepEqual(await snapshot(f.request, f.ports), manifest.after);
});

test("a private production restore rebuilds one API only, and verification never writes", async () => {
  const f = fixture("production", "restore");
  assert.equal(await f.publish(await f.stage()), "success");
  assert.deepEqual(f.staged, ["api"]);
  assert.deepEqual(f.promoted, ["dpl_afterapi"]);
  const v = fixture("production", "verify");
  assert.equal(await v.publish(await v.stage()), "success");
  assert.deepEqual([v.staged, v.promoted], [[], []]);
});

test("changed project, deployment, crons, approval, aliases and expected revision prevent mutation", async () => {
  for (const patch of [{ projectId: "other" }, { ownerId: "foreign", teamId: null }, { readyState: "BUILDING" },
    { target: "preview" }, { crons: [{}] }, { url: "evil.com" }, { id: "dpl_other" }]) {
    const f = fixture();
    Object.assign(f.deploys.get("dpl_beforeapi"), patch);
    await assert.rejects(f.stage);
    assert.deepEqual(f.staged, []);
  }
  const stale = fixture();
  stale.request.expectedSha = source.sha;
  await assert.rejects(stale.stage);
  assert.deepEqual(stale.staged, []);
  for (const inject of [
    f => { f.ports.alias = () => ({}); },
    f => { f.deploys.get("dpl_afterlanding").meta.pizzaosRelease = "other-request"; },
    f => { f.ports.authorized = () => { throw Error("changed main"); }; },
    f => { f.deploys.get("dpl_afterclient").meta.githubCommitSha = older; }
  ]) {
    const f = fixture();
    const manifest = await f.stage();
    inject(f);
    assert.equal(await f.publish(manifest), "failed");
    assert.deepEqual(f.promoted, []);
  }
});

test("lost promotion response confirmed by all aliases is never repeated", async () => {
  const f = fixture();
  const promote = f.ports.promote;
  f.ports.promote = (p, id) => { promote(p, id); throw Error("timeout"); };
  assert.equal(await f.publish(await f.stage()), "success");
  assert.equal(f.promoted.length, 4);
});

test("provider ambiguity stops later writes, including recovery, and omits split deployments", async () => {
  const f = fixture();
  const manifest = await f.stage();
  const alias = f.ports.alias;
  f.ports.alias = host => host.startsWith("rider.") && f.promoted.length >= 2 ? {} : alias(host);
  assert.equal(await f.publish(manifest), "uncertain");
  assert.deepEqual(f.promoted, ["dpl_afterapi", "dpl_afteradmin"]);
  assert.equal((await snapshot(f.request, f.ports)).admin, undefined);
});

test("failed downstream probe compensates exactly our changes in reverse, never overwriting drift", async () => {
  for (const drift of [false, true]) {
    const f = fixture();
    const manifest = await f.stage();
    f.ports.probe = () => {
      if (drift) f.current.set(f.projects[0].id, "dpl_unknown");
      throw Error("compatibility failure");
    };
    assert.equal(await f.publish(manifest), drift ? "uncertain" : "recovered");
    if (drift) assert.equal(f.promoted.length, 4);
    else {
      assert.deepEqual(f.promoted.slice(4), ["dpl_beforelanding", "dpl_beforeclient", "dpl_beforeadmin", "dpl_beforeapi"]);
      assert.deepEqual(await snapshot(f.request, f.ports), manifest.before);
    }
  }
});

test("private API rejects unsigned copies and commercial sessions, sandbox verifies health and invitation pages", async () => {
  const send = async (url, options) => {
    assert.equal(options.redirect, "error");
    if (url.endsWith("/health")) return Response.json({ status: "ok" });
    if (url.endsWith("/invito")) return new Response("Accesso su invito Sandbox PizzaOS", { headers: { "content-type": "text/html" } });
    if (url.endsWith("/session")) return Response.json({}, { status: url.includes("private") ? 404 : 403 });
    assert.equal(options.body, "{}");
    assert.equal(options.headers["x-vercel-protection-bypass"], "proof");
    return Response.json({ code: "forbidden" }, { status: 403 });
  };
  await checkApi("production", "private.vercel.app", "proof", send);
  await checkApi("sandbox", "api.sandbox.pizzaos.app", "", send);
  await checkWeb({ name: "admin" }, "rider.sandbox.pizzaos.app", send);
  await assert.rejects(() => checkApi("production", "public.vercel.app", "", send));
  await assert.rejects(() => checkWeb({ name: "admin" }, "admin.sandbox.pizzaos.app", () => new Response("bad")));
});

test("authorization and receipt use a fixed Pilot endpoint with no redirect or provider credentials", async () => {
  await pilotCallback(command, "a".repeat(40), "claim", {}, async (url, options) => {
    assert.equal(url, "https://api.pilot.pizzaos.app/v1/internal/releases/claim");
    assert.equal(options.redirect, "error");
    assert.deepEqual(JSON.parse(options.body), command);
    return Response.json({ ok: true });
  });
  await assert.rejects(() => pilotCallback(command, "", "claim"));
  await assert.rejects(() => pilotCallback(command, "a".repeat(40), "claim", {}, () => Response.json({ ok: false })));
  const args = stageArguments(command, projectsFor("sandbox")[0], source.sha);
  assert.ok(args.includes("--skip-domain"));
  assert.ok(!args.some(arg => arg.includes("TOKEN") || arg.includes("DATABASE_URL")));
  assert.ok(args.includes("PIZZAOS_RELEASE_SHA=" + source.sha));
});

test("the release workflow binds main, serializes with database operations and has no DDL or live keys", () => {
  const workflow = readFileSync(new URL("../.github/workflows/release-control.yml", import.meta.url), "utf8");
  assert.match(workflow, /group: pizzaos-\$\{\{ inputs.target \}\}-release/);
  assert.match(workflow, /github\.run_attempt == 1/);
  assert.match(workflow, /github\.ref == 'refs\/heads\/main'/);
  assert.match(workflow, /steps\.claim\.outcome == 'success'/);
  assert.doesNotMatch(workflow, /MIGRATION|release:database|STRIPE_SECRET_KEY|dispatches|contents: write/);
});

test("provider accepted but unchanged aliases beyond timeout require a separate stable verification", async () => {
  const f = fixture();
  f.ports.promote = (_, id) => f.promoted.push(id);
  assert.equal(await f.publish(await f.stage()), "uncertain");
  assert.deepEqual(f.promoted, ["dpl_afterapi"]);
  const v = fixture("sandbox", "verify");
  const read = v.ports.project;
  for (const jobStatus of ["pending", "in-progress", "succeeded", "unknown"]) {
    v.ports.project = p => ({ ...read(p), lastAliasRequest: { jobStatus, toDeploymentId: "dpl_other" } });
    await assert.rejects(v.stage);
  }
  v.ports.project = p => ({ ...read(p), lastAliasRequest: { jobStatus: "failed" } });
  assert.equal(await v.publish(await v.stage()), "success");
  assert.deepEqual(v.promoted, []);
});

test("incomplete compensation remains uncertain", async () => {
  const f = fixture("production");
  const promote = f.ports.promote;
  f.ports.promote = (p,id) => { if (!id.startsWith("dpl_before")) promote(p,id); };
  f.ports.probe = () => { throw Error("offline"); };
  assert.equal(await f.publish(await f.stage()), "uncertain");
});

test("protected receiver probes require a verified project, anonymous refusal and authenticated transport", async () => {
  const f = fixture("production");
  const paths = [];
  const send = async (url, opts) => {
    const key = opts.headers["x-vercel-protection-bypass"];
    paths.push([new URL(url).pathname, key]);
    if (!key) return new Response("protected", { status: 401 });
    assert.equal(opts.redirect, "error");
    return Response.json({ code: "forbidden" }, { status: url.endsWith("/session") ? 404 : 403 });
  };
  await checkProductionAlias(f.ports, "proof", send);
  assert.deepEqual(paths.map(x => x[1]), [undefined, "proof", "proof"]);
  await assert.rejects(() => checkProductionAlias(f.ports, "proof", () => Response.json({})));
  f.ports.alias = () => ({ projectId: "wrong" });
  await assert.rejects(() => checkProductionAlias(f.ports, "proof", send));
  assert.equal(paths.length, 3);
});

test("public deployment requires dedicated Pilot, complete aliases and matching profile", async () => {
  const choice = { ...env, TARGET: "production", PIZZAOS_PRODUCTION_MODE: "public" };
  assert.throws(() => releaseRequest(choice));
  assert.equal(releaseRequest({ ...choice, PIZZAOS_PILOT_ALIASES: "dedicated" }).publicMode, true);
  assert.throws(() => projectsFor("sandbox", true));
  const f = fixture("production", "publish", true);
  assert.deepEqual(f.projects.flatMap(p => p.hosts), ["api.pizzaos.app", "admin.pizzaos.app", "rider.pizzaos.app",
    "client.pizzaos.app", "*.pizzaos.app", "www.pizzaos.app"]);
  for (const p of f.projects) {
    const args = stageArguments(f.request, p, source.sha);
    assert.equal(args.filter(x => x === "PIZZAOS_PRODUCTION_MODE=public").length, 2);
    assert.ok(args.includes("--skip-domain"));
    assert.equal(args.filter(x => x === "PIZZAOS_PAYMENTS_DISABLED=true").length, 2);
    if (p.name === "landing") {
      assert.ok(args.includes("LINK_ADMIN=https://admin.pilot.pizzaos.app/poc"));
      assert.ok(args.includes("LINK_CLIENT=https://client.pilot.pizzaos.app/poc"));
      assert.equal(args.some(arg => arg.includes("sandbox") || arg.includes("PRIVATE_KEY")), false);
    }
    assert.throws(() => stageArguments(command, p, source.sha));
    assert.throws(() => stageArguments(f.request, { ...p, id: destinations.sandbox[p.name] }, source.sha));
  }
  assert.equal(await f.publish(await f.stage()), "success");
  assert.equal(f.promoted.length, 4);
  const old = fixture("production", "publish", true);
  delete old.deploys.get("dpl_beforeapi").meta.pizzaosProfile;
  await assert.rejects(old.stage);
  assert.equal(old.staged.length, 0);
  const alias = f.ports.alias;
  f.ports.alias = host => host.startsWith("*") ? {} : alias(host);
  await assert.rejects(f.stage);
});

test("public probes bind identity, revision and absence of an anonymous API session", async () => {
  const data = { target: "production", mode: "public", sha: source.sha, status: "ok", paymentsDisabled: true };
  const probe = (patch, status = 403) => async url => url.endsWith("/session") ? Response.json({}, { status })
    : url.endsWith("/accesso") ? new Response("<title>PizzaOS Rider</title>", { headers: { "content-type": "text/html" } })
    : Response.json({ ...data, ...patch });
  const api = send => checkPublic("api", "api.pizzaos.app", source.sha, send);
  await api(probe({}));
  for (const bad of [{ paymentsDisabled: false }, { paymentsDisabled: undefined }, { mode: "private" }, { target: "sandbox" }, { sha: older }])
    await assert.rejects(api(probe(bad)));
  await assert.rejects(api(probe({}, 200)));
  const rider = surface => checkPublic("admin", "rider.pizzaos.app", source.sha, probe({ surface }));
  await rider("rider");
  await assert.rejects(rider("admin"));
  await assert.rejects(checkPublic("api", "api.pizzaos.app", source.sha, probe({}), "private"));
});

test("loss of the profile cannot demote a public deployment to the private receiver", async () => {
  const f = fixture("production");
  f.deploys.get("dpl_beforeapi").meta.pizzaosProfile = "public";
  await assert.rejects(f.stage);
  assert.deepEqual(f.staged, []);
});

test("public recovery checks the old revision and stops on a divergent wildcard", async () => {
  for (const split of [false, true]) {
    const f = fixture("production", "publish", true);
    const prepared = await f.stage();
    const seen = [];
    f.ports.checkOnline = (_, sha) => {
      seen.push(sha);
      if (sha === source.sha) {
        const alias = f.ports.alias;
        if (split) f.ports.alias = host => host.startsWith("*") ? {} : alias(host);
        throw Error();
      }
    };
    assert.equal(await f.publish(prepared), split ? "uncertain" : "recovered");
    assert.deepEqual(seen, split ? [source.sha] : [source.sha, older]);
    assert.equal(f.promoted.length, split ? 4 : 8);
  }
});
