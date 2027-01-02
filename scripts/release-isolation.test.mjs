import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { assertPilot, pilotDestinationArgs, pilotLandingArgs, planCommercialRelease } from "./release-isolation.mjs";
import { pilotProjects } from "./pilot-release.mjs";
import { checkPromotion, destinations } from "./commercial-preflight.mjs";

const sha = "a".repeat(40);

test("manual checks require a successful release job on the same main revision in the preceding environment", () => {
  const repo = { full_name: "kremisi-com/pizzaos" };
  const job = { name: "release", conclusion: "success", head_sha: sha };
  const run = { id: 21, run_attempt: 2, status: "completed", conclusion: "success", head_branch: "main",
    head_sha: sha, event: "push", repository: repo, head_repository: repo, path: ".github/workflows/pilot-release.yml" };
  const candidate = { target: "sandbox", binding: destinations.sandbox, ref: "refs/heads/main", runId: "21", sha };
  const check = (input = {}, source = {}, result = {}) => checkPromotion({ ...candidate, ...input }, path => {
    if (path === "actions/runs/21") return { ...run, ...source };
    assert.equal(path, "actions/runs/21/attempts/2/jobs?per_page=100");
    return { total_count: 1, jobs: [{ ...job, ...result }] };
  });
  assert.equal(check().source, "pilot");
  const production = { target: "production", binding: destinations.production };
  assert.throws(() => check(production));
  assert.equal(check(production, { event: "workflow_dispatch", path: ".github/workflows/sandbox-release.yml" }).source, "sandbox");
  for (const patch of [{ target: "pilot" }, { binding: destinations.production }, { ref: "refs/tags/main" },
    { sha: "b".repeat(40) }, { runId: "21/jobs" }]) assert.throws(() => check(patch));
  for (const patch of [{ path: ".github/workflows/commercial-preflight.yml" }, { head_repository: {} },
    { head_branch: "other" }, { conclusion: "failure" }, { event: "pull_request" }]) assert.throws(() => check({}, patch));
  assert.throws(() => check({}, {}, { conclusion: "skipped" }));
  assert.throws(() => check({}, {}, { head_sha: "b".repeat(40) }));
});
const databaseHost = "ep-twilight-firefly-bge9si4x.c-9.eu-central-1.aws.neon.tech";
const fields = (keys, value) => Object.fromEntries(keys.split(" ").map(key => [key, value(key)]));
function profile(name) {
  const pilot = name === "pilot";
  const domain = name === "production" ? "pizzaos.app" : name + ".pizzaos.app";
  const hosts = fields("admin client rider api landing media", key =>
    key === "landing" ? (name === "production" ? "www." : "") + domain : key + "." + domain);
  const resources = fields("apiProject adminProject clientProject landingProject databaseBranch mediaBucket analyticsWarehouse googleTag clarity stripeAccount stripeWebhook notificationSink oauthClient releaseEnvironment releaseQueue releaseLedger", key => name + "-" + key);
  if (pilot) Object.assign(resources, { releaseEnvironment: "Production", releaseQueue: "pizzaos-pilot-release", googleTag: "G-6SN8XE5KY1" });
  if (pilot) for (const project of pilotProjects) resources[project.name.slice(8) + "Project"] = project.id;
  if (!pilot) {
    resources.releaseEnvironment = "pizzaos-" + name;
    resources.releaseQueue = resources.releaseEnvironment + "-release";
    for (const key of ["api", "admin", "client", "landing"]) resources[key + "Project"] = destinations[name][key];
  }
  const fingerprints = fields("session proxy database migration media stripe webhook notifications push oauth analytics deployment demoHandoff",
    key => createHash("sha256").update(name + key).digest("hex"));
  return { hosts, resources, fingerprints, databaseHost: pilot ? databaseHost : destinations[name].databaseHost };
}
const inventory = fields("pilot sandbox production", profile);
function observation(target) {
  const live = target === "production";
  return {
    target, sha, profile: inventory[target], environment: live ? "production" : "test",
    stripeMode: live ? "live" : "test", notifications: live ? "live" : "disabled",
    serviceOrigin: "https://" + inventory[target].hosts.api, cmsOrigin: "https://" + inventory[target].hosts.admin,
    cookieDomain: null, registrationOrigin: live ? "https://admin.pizzaos.app" : null,
    demoAdminOrigin: "https://admin.sandbox.pizzaos.app", demoClientOrigin: "https://client.sandbox.pizzaos.app",
  };
}

test("landing build and runtime replace inherited demo destinations with the same pilot origins", () => {
  const args = pilotLandingArgs();
  for (const flag of ["--env", "--build-env"]) {
    const env = { LINK_ADMIN: "https://wrong.example", LINK_CLIENT: "https://other.example" };
    for (let i = 0; i < args.length; i += 2) {
      if (args[i] !== flag) continue;
      const [key, value] = args[i + 1].split("=");
      env[key] = value;
    }
    assert.deepEqual(env, {
      LINK_ADMIN: "https://admin.pizzaos.app/poc", LINK_CLIENT: "https://client.pizzaos.app/poc",
      PIZZAOS_SERVICE_URL: "https://api.pizzaos.app",
      PIZZAOS_RELEASE_TARGET: "pilot", PIZZAOS_ENVIRONMENT: "test",
    });
  }
});

test("dedicated pins build and runtime to the same test destinations for each project", () => {
  const api = "https://api.pilot.pizzaos.app", admin = "https://admin.pilot.pizzaos.app";
  const rider = "https://rider.pilot.pizzaos.app", client = "https://client.pilot.pizzaos.app";
  const web = { PIZZAOS_SERVICE_URL: api };
  const ordering = { PIZZAOS_ORDERING_DOMAIN: "pilot.pizzaos.app" };
  const destinations = {
    "pizzaos-api": { ...ordering, PIZZAOS_ALLOWED_ORIGINS: [admin, rider, client].join(","),
      PIZZAOS_ORDERING_AUTH_ORIGIN: client, PIZZAOS_ONBOARDING_ORIGIN: admin, PIZZAOS_SITE_MEDIA_ORIGIN: api,
      PIZZAOS_MCP_ORIGIN: api, PIZZAOS_DEMO_LANDING_ORIGIN: "https://pilot.pizzaos.app" },
    "pizzaos-admin": { ...web, ...ordering, PIZZAOS_APP_ORIGIN: admin, PIZZAOS_RIDER_ORIGIN: rider },
    "pizzaos-client": { ...web, ...ordering, PIZZAOS_APP_ORIGIN: client },
    "pizzaos-landing": { ...web, LINK_ADMIN: admin + "/poc", LINK_CLIENT: client + "/poc" }
  };
  for (const { name } of pilotProjects) {
    const args = pilotDestinationArgs(name, "dedicated");
    const expected = { ...destinations[name], PIZZAOS_RELEASE_TARGET: "pilot",
      PIZZAOS_ENVIRONMENT: "test", PIZZAOS_PILOT_ALIASES: "dedicated" };
    assert.equal(args.length, Object.keys(expected).length * 4);
    for (const flag of ["--env", "--build-env"]) {
      const entries = args.flatMap((arg, index) => arg === flag ? [args[index + 1].split("=")] : []);
      assert.deepEqual(Object.fromEntries(entries), expected);
    }
    assert.deepEqual(pilotDestinationArgs(name, "enabled"), pilotDestinationArgs(name, ""));
    assert.throws(() => pilotDestinationArgs(name, "dedicated "));
  }
  assert.throws(() => pilotDestinationArgs("pizzaos-production-api", "dedicated"));
});

test("pilot phases require the existing test destination", () => {
  const env = { GITHUB_REF: "refs/heads/main", PIZZAOS_RELEASE_TARGET: "pilot",
    PIZZAOS_EXPECTED_ENVIRONMENT: "test", PIZZAOS_EXPECTED_DATABASE_HOST: databaseHost,
    PIZZAOS_EXPECTED_DATABASE_NAME: "pizzaos_test" };
  assertPilot(env);
  assertPilot({ ...env, PIZZAOS_PILOT_ALIASES: "dedicated" });
  assert.throws(() => assertPilot({ ...env, PIZZAOS_PILOT_ALIASES: "live" }));
  for (const key of [...Object.keys(env), "PIZZAOS_ENVIRONMENT"]) {
    assert.throws(() => assertPilot({ ...env, [key]: "production" }));
  }
});

for (const target of ["sandbox", "production"]) {
  test(target + " remains offline with correct bindings and rejects every missing or swapped field", () => {
    const observed = observation(target);
    const plan = data => planCommercialRelease(target, sha, inventory, data);
    assert.equal(plan(observed).enabled, false);
    for (const key of Object.keys(observed)) {
      assert.throws(() => plan({ ...observed, [key]: undefined }));
      assert.throws(() => plan({ ...observed, [key]: "https://unrelated.example" }));
    }
    assert.throws(() => plan({ ...observed, ...observation(target === "sandbox" ? "production" : "sandbox"), target }));
    const result = spawnSync(process.execPath, ["scripts/commercial-release.mjs", target, sha],
      { input: JSON.stringify({ inventory, observed }), encoding: "utf8" });
    assert.equal(result.status, 0);
    assert.equal(JSON.parse(result.stdout).enabled, false);
  });
}

test("reject unrelated destinations even when observation matches the proposed inventory", () => {
  for (const name of ["pilot", "sandbox", "production"]) {
    const target = name === "pilot" ? "production" : name;
    const mutations = [
      ...["admin", "client", "rider", "api", "landing"].map(key => ["hosts", key]),
      ...["apiProject", "clientProject", "landingProject", "adminProject", "releaseEnvironment", "releaseQueue"]
        .map(key => ["resources", key]),
      [null, "databaseHost"]
    ];
    for (const [section, key] of mutations) {
      const copy = structuredClone(inventory);
      const record = section ? copy[name][section] : copy[name];
      record[key] = section === "resources" ? "other-resource" : "other.example";
      const observed = { ...observation(target), profile: copy[target] };
      if (name === target && key === "api") observed.serviceOrigin = "https://other.example";
      if (name === target && key === "admin") {
        observed.cmsOrigin = "https://other.example";
        if (target === "production") observed.registrationOrigin = observed.cmsOrigin;
        else observed.demoAdminOrigin = observed.cmsOrigin;
      }
      if (name === "sandbox" && key === "client") observed.demoClientOrigin = "https://other.example";
      assert.throws(() => planCommercialRelease(target, sha, copy, observed), name + "." + key);
    }
  }
});

test("even agreeing observations cannot reuse a resource in another environment", () => {
  for (const [a, b] of [["pilot", "sandbox"], ["pilot", "production"], ["sandbox", "production"]]) {
    for (const group of ["hosts", "fingerprints", "resources"]) {
      for (const key of Object.keys(inventory[a][group])) {
        const copy = structuredClone(inventory);
        copy[b][group][key] = copy[a][group][key];
        assert.throws(() => planCommercialRelease(b, sha, copy, { ...observation(b), profile: copy[b] }), key);
      }
    }
  }
});

test("reject ambiguous origins, shared cookies, sandbox signups and live providers in test", () => {
  for (const patch of [{ cookieDomain: ".example" }, { stripeMode: "live" }, { notifications: "live" },
    { registrationOrigin: "https://admin.sandbox.example" }, { demoAdminOrigin: "https://admin.production.example" }]) {
    assert.throws(() => planCommercialRelease("sandbox", sha, inventory, { ...observation("sandbox"), ...patch }));
  }
  const aliases = structuredClone(inventory);
  aliases.production.databaseHost = databaseHost.replace(".", "-pooler.");
  assert.throws(() => planCommercialRelease("production", sha, aliases, { ...observation("production"), profile: aliases.production }));
  for (const key of ["releaseEnvironment", "releaseQueue", "googleTag"]) {
    const copy = structuredClone(inventory);
    copy.production.resources[key] = copy.pilot.resources[key];
    copy.pilot.resources[key] = "incorrect";
    assert.throws(() => planCommercialRelease("production", sha, copy, { ...observation("production"), profile: copy.production }));
  }
  for (const host of ["ADMIN.production.example", "admin.production.example:443", "user@admin.example", "admin.example/path"]) {
    const copy = structuredClone(inventory);
    copy.sandbox.hosts.rider = host;
    assert.throws(() => planCommercialRelease("sandbox", sha, copy, { ...observation("sandbox"), profile: copy.sandbox }));
  }
});

import { databasePlan, databaseConnection } from "./commercial-schema.mjs";

test("schema su main, preparazione esplicita, demo solo in sandbox e provenienza dal Pilot", () => {
  const repository = { full_name: "kremisi-com/pizzaos" };
  const read = path => {
    if (path === "git/ref/heads/main") return { object: { sha } };
    if (path === "actions/runs/10") return { repository, head_repository: repository, id: 10, event: "push",
      path: ".github/workflows/pilot-release.yml", head_branch: "main", head_sha: sha, status: "completed",
      conclusion: "success", run_attempt: 1 };
    assert.equal(path, "actions/runs/10/attempts/1/jobs?per_page=100");
    return { total_count: 1, jobs: [{ name: "release", head_sha: sha, conclusion: "success" }] };
  };
  for (const target of ["sandbox","production"]) {
    const profile = destinations[target];
    const env = { GITHUB_REPOSITORY: repository.full_name, GITHUB_REF: "refs/heads/main",
      GITHUB_SHA: sha, GITHUB_EVENT_NAME: "workflow_dispatch", OPERATION: "verify", SOURCE_RUN: "10", SOURCE_ATTEMPT: "1",
      PIZZAOS_DATABASE_APPLICATION_ROLE: profile.database + "_app",
      PIZZAOS_RELEASE_BINDING: JSON.stringify(profile), PIZZAOS_RELEASE_TARGET: target };
    const plan = patch => databasePlan({ ...env, ...patch }, read);
    assert.deepEqual(plan({}), { target, prepare: false, profile });
    for (const k of Object.keys(env)) assert.throws(() => plan({ [k]: "invalid" }));
    assert.equal(plan({ OPERATION: "prepare" }).prepare, true);
    const active = { OPERATION: "demo", OPERATOR_ID: "a".repeat(64) };
    if (target === "production") assert.throws(() => plan(active));
    else assert.equal(plan(active).prepare, false);
    const url = "postgresql://" + env.PIZZAOS_DATABASE_APPLICATION_ROLE + ":fixture@" +
      profile.databaseHost + "/" + profile.database + "?sslmode=require";
    assert.doesNotThrow(() => databaseConnection(url, profile, false));
    assert.throws(() => databaseConnection(url, profile, true));
    for (const changed of [url + "&host=wrong", url + "&options=wrong", url + "&sslmode=disable",
      url.replace(profile.databaseHost, "wrong.invalid"),url.replaceAll(profile.database, "pizzaos_test")]) {
      assert.throws(() => databaseConnection(changed, profile, false));
    }
  }
});

import { demoSource, projects, checkProject, checkDeployment, smokeDemo } from "./sandbox-demo.mjs";
import { pilotTeam } from "./pilot-release.mjs";
test("la sola prova schema non attesta un rilascio o la modalità operativa", async () => {
  const repository = { full_name: "kremisi-com/pizzaos" };
  const shared = { repository, head_repository: repository, status: "completed", conclusion: "success",
    head_sha: sha, head_branch: "main", run_attempt: 1, event: "workflow_dispatch" };
  const session = "c".repeat(64);
  const run = { ...shared, id: 2, status: "in_progress", conclusion: null, path: ".github/workflows/commercial-schema.yml",
    display_title: "schema-sandbox-demo-1-1-" + createHash("sha256").update(session).digest("hex") };
  const proof = (patch, operator = session, attempt = 1) => demoSource({ sha, source: "1", schema: "2", binding: destinations.sandbox, session: operator }, path => {
    if (path === "git/ref/heads/main") return { object: { sha } };
    if (path === "actions/runs/1") return { ...shared, id: 1, run_attempt: attempt, path: ".github/workflows/pilot-release.yml" };
    if (path === "actions/runs/2") return { ...run, ...patch };
    return { total_count: 1, jobs: [{ name: path.startsWith("actions/runs/1/") ? "release" : "schema",
      head_sha: sha, conclusion: "success", status: "in_progress",
      steps: [{ name: "Verifica database", conclusion: "success" }, { name: "Attendi demo Sandbox", status: "in_progress" }] }] };
  });
  const result = proof({});
  assert.throws(() => proof({}, "d".repeat(64)));
  assert.throws(() => proof({}, session, 2));
  assert.throws(() => proof({ status: "queued" }));
  assert.throws(() => proof({ status: "completed", conclusion: "success" }));
  assert.equal(result.mode, "demo");
  for (const patch of [{ display_title: "schema-production-verify-1" }, { head_sha: "b".repeat(40) },
    { conclusion: "failure" }, { display_title: "schema-sandbox-prepare-1" }, { id: 4 }]) assert.throws(() => proof(patch));
  const project = projects[1];
  const plain = { PIZZAOS_RELEASE_TARGET: "sandbox", PIZZAOS_ENVIRONMENT: "test", PIZZAOS_SANDBOX_MODE: "demo",
    PIZZAOS_APP_ORIGIN: "https://admin.sandbox.pizzaos.app", PIZZAOS_SERVICE_URL: "https://api.sandbox.pizzaos.app" };
  const env = Object.entries(plain).map(([key,value]) => ({key,value,type:"plain",target:["production"]}));
  env.push({key:"PIZZAOS_PROXY_SECRET",type:"sensitive",target:["production"]});
  const data = { ...project, rootDirectory: project.directory, accountId: pilotTeam, nodeVersion: "24.x", env };
  checkProject(project, data);
  for (const patch of [{ id: destinations.production.admin }, {env: env.slice(1)}, {env: [...env,env[0]]},
    {env: [...env, { key:"STRIPE_SECRET_KEY" }]}, {link: {repo: "other"}}]) {
    assert.throws(() => checkProject(project, { ...data, ...patch }));
  }
  const deployment = { id:"dpl_abc", projectId: project.id, teamId: pilotTeam, target:"production",
    readyState:"READY", meta: { githubCommitSha: sha, pizzaosDemo: "2-1" } };
  assert.equal(checkDeployment(project, deployment, result), deployment.id);
  for (const patch of [{ readyState: "BUILDING" }, { projectId: destinations.production.admin },
    { meta: { githubCommitSha: sha, pizzaosDemo: "2-2" } }]) assert.throws(() => checkDeployment(project, { ...deployment, ...patch }, result));
  const mock = async (url, init) => {
    assert.equal(init.redirect, "manual");
    if (url.endsWith("/health")) return Response.json({status:"ok",target:"sandbox",mode:"demo"});
    if (url.startsWith("https://api.")) return new Response(null,{status:403});
    if (url.endsWith("/api/demo-request")) return Response.json({success:false},{status:400});
    if (url === "https://sandbox.pizzaos.app/") return new Response('Scopri PizzaOS per la tua pizzeria <input id="demo-pizzeria">');
    return Response.redirect("https://sandbox.pizzaos.app/",307);
  };
  await smokeDemo(mock);
  await assert.rejects(() => smokeDemo((url, init) => url === "https://sandbox.pizzaos.app/"
    ? new Response('Scopri PizzaOS per la tua pizzeria <input id="demo-pizzeria"><a href="/registrazione">') : mock(url, init)));
  await assert.rejects(() => smokeDemo((url, init) => url.endsWith("/poc") ? new Response("ok") : mock(url, init)));
});
