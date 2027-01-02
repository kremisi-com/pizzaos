import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { active, projectsFor, requireValid } from "./release-control.mjs";
import { pilotTeam } from "./pilot-release.mjs";

const minimal = env => ({ PATH: env.PATH, HOME: env.HOME, CI: "true" });

export async function pilotCallback(command, secret, action, result = {}, request = fetch) {
  requireValid(secret?.length >= 40 && /^[1-9]\d{0,17}$/.test(command.sourceAttempt) && ["claim", "probe", "result"].includes(action));
  const receipt = { ...command };
  delete receipt.publicMode;
  const response = await request("https://api.pilot.pizzaos.app/v1/internal/releases/" + action, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(40000),
    headers: { authorization: "Bearer " + secret, "content-type": "application/json" },
    body: JSON.stringify({ ...receipt, ...result })
  });
  requireValid(response.status === 200 && (await response.json()).ok === true);
}

export async function checkApi(target, host, bypass, request = fetch) {
  const headers = bypass ? { "x-vercel-protection-bypass": bypass } : {};
  const probe = (path, method = "GET") => request("https://" + host + path, {
    method, redirect: "error", signal: AbortSignal.timeout(40000),
    ...(method === "POST" ? { body: "{}", headers: { ...headers, "content-type": "application/json" } } : { headers })
  });
  const session = await probe("/v1/pilot/session");
  requireValid(session.headers.get("content-type")?.includes("application/json"));
  if (target === "production") {
    requireValid(session.status === 404);
    const copy = await probe("/v1/internal/store-copy/pilot", "POST");
    requireValid(copy.status === 403 && (await copy.json()).code === "forbidden");
  } else {
    requireValid(target === "sandbox" && session.status === 403);
    const health = await probe("/health");
    requireValid(health.status === 200 && (await health.json()).status === "ok");
  }
}

export async function checkPublic(name, host, sha, request = fetch, bypass) {
  const api = name === "api";
  requireValid(typeof sha === "string" && /^[0-9a-f]{40}$/.test(sha));
  if (bypass) requireValid(api && /^[a-z0-9-]+\.vercel\.app$/.test(host));
  else requireValid(projectsFor("production", true).some(p => p.name === name &&
    p.hosts.includes(host) && !host.startsWith("*.")));
  const get = path => request("https://" + host + path, {
    redirect: "error", cache: "no-store", signal: AbortSignal.timeout(40000),
    headers: bypass ? { "x-vercel-protection-bypass": bypass } : {}
  });
  const result = await get(api ? "/health" : "/api/deploy-probe");
  requireValid(result.status === 200 && result.headers.get("content-type")?.includes("application/json"));
  const body = await result.json();
  const surface = host === "rider.pizzaos.app" ? "rider" : name;
  requireValid(body.target === "production" && body.mode === "public" && body.sha === sha &&
    (api ? body.status === "ok" && body.paymentsDisabled === true : body.surface === surface));
  if (api) {
    const session = await get("/v1/pilot/session");
    requireValid(session.status === 403 && session.headers.get("content-type")?.includes("application/json"));
  } else {
    const page = await get(name === "landing" ? "/" : "/accesso");
    const html = await page.text();
    requireValid(page.status === 200 && page.headers.get("content-type")?.includes("text/html") &&
      html.includes("<title>") && !html.includes('id="__next_error__"') && !html.includes("Sandbox PizzaOS"));
  }
}

export async function checkProductionAlias(ports, bypass, request = fetch) {
  const [project] = projectsFor("production");
  const [host] = project.hosts;
  requireValid(bypass);
  await active(project, ports);
  const anonymous = await request("https://" + host + "/v1/internal/store-copy/pilot", {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(40000),
    headers: { "content-type": "application/json" }, body: "{}"
  });
  // An edge authentication challenge or the receiver's own denial is expected.
  requireValid([401, 403].includes(anonymous.status) ||
    ([302, 307].includes(anonymous.status) && /^https:\/\/vercel\.com\/sso-api\//.test(anonymous.headers.get("location") ?? "")));
  await checkApi("production", host, bypass, request);
}

export async function checkWeb(project, host, request = fetch) {
  const path = project.name === "landing" ? "/" : "/invito";
  const response = await request("https://" + host + path, {
    redirect: "error", signal: AbortSignal.timeout(40000)
  });
  const html = await response.text();
  requireValid(response.status === 200 && response.headers.get("content-type")?.includes("text/html") &&
    html.includes("Accesso su invito") && html.includes("Sandbox PizzaOS") && !html.includes('id="__next_error__"'));
}

async function waitFor(read) {
  for (let attempt = 0; ; attempt++) {
    try { return await read(); }
    catch {
      if (attempt === 4) throw new Error("Conferma non disponibile.");
      await delay(2000 * (attempt + 1));
    }
  }
}

// Pin only non-secret origins. API, app and site secrets stay project-scoped.
function publicBindings(project) {
  requireValid(projectsFor("production", true).some(p => p.name === project.name && p.id === project.id));
  const service = "PIZZAOS_SERVICE_URL=https://api.pizzaos.app";
  const domain = "PIZZAOS_ORDERING_DOMAIN=pizzaos.app";
  const rider = "PIZZAOS_RIDER_ORIGIN=https://rider.pizzaos.app";
  const bindings = {
    api: [domain, rider, "PIZZAOS_ORDERING_AUTH_ORIGIN=https://client.pizzaos.app",
      "PIZZAOS_ALLOWED_ORIGINS=https://admin.pizzaos.app,https://rider.pizzaos.app,https://client.pizzaos.app",
      "PIZZAOS_ONBOARDING_ORIGIN=https://admin.pizzaos.app", "PIZZAOS_SITE_MEDIA_ORIGIN=https://api.pizzaos.app",
      "AUTH_EMAIL_FROM=info@pizzaos.app", "ORDER_PUSH_VAPID_SUBJECT=mailto:info@pizzaos.app"],
    admin: [service, domain, rider, "PIZZAOS_APP_ORIGIN=https://admin.pizzaos.app"],
    client: [service, domain, "PIZZAOS_APP_ORIGIN=https://client.pizzaos.app"],
    landing: [service, "LINK_ADMIN=https://admin.pilot.pizzaos.app/poc", "LINK_CLIENT=https://client.pilot.pizzaos.app/poc"]
  };
  return ["PIZZAOS_RELEASE_TARGET=production", "PIZZAOS_ENVIRONMENT=production", "PIZZAOS_PRODUCTION_MODE=public",
    "PIZZAOS_PAYMENTS_DISABLED=true", ...bindings[project.name]];
}

export function stageArguments(command, project, sha) {
  requireValid(!project.publicMode || (command.publicMode && command.target === "production"));
  const profile = project.publicMode ? ["--meta", "pizzaosProfile=public",
    ...publicBindings(project)
      .flatMap(value => ["--env", value, "--build-env", value])] : [];
  return ["deploy", "--prod", "--skip-domain", "--yes", "--force", "--archive=tgz", "--project", project.id, ...profile,
    "--meta", "pizzaosRelease=" + command.requestId, "--meta", "githubCommitSha=" + sha,
    "--meta", "githubCommitRef=main", "--meta", "githubCommitOrg=kremisi-com", "--meta", "githubCommitRepo=pizzaos",
    "--env", "PIZZAOS_RELEASE_SHA=" + sha, "--build-env", "PIZZAOS_RELEASE_SHA=" + sha];
}

export function readProvider(env, request = fetch) {
  requireValid(env.VERCEL_TOKEN);
  async function get(path, extra = "") {
    const response = await request("https://api.vercel.com" + path + "?teamId=" + pilotTeam + extra, {
      headers: { authorization: "Bearer " + env.VERCEL_TOKEN },
      redirect: "error", signal: AbortSignal.timeout(20000)
    });
    requireValid(response.ok);
    return response.json();
  }
  const inspect = id => get("/v13/deployments/" + encodeURIComponent(id));
  return {
    inspect,
    alias: host => get("/v4/aliases/" + host),
    project: project => get("/v9/projects/" + project.id, "&rollbackInfo=true")
  };
}

export function provider(env, command, authorized) {
  const reads = readProvider(env);
  requireValid(env.VERCEL_TOKEN && env.RUNNER_TEMP);
  const cli = (project, args, cwd, timeout) => execFileSync("vercel", ["--scope", pilotTeam, ...args], {
    timeout, cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
    env: { ...minimal(env), VERCEL_ORG_ID: pilotTeam, VERCEL_PROJECT_ID: project.id, VERCEL_TOKEN: env.VERCEL_TOKEN }
  });
  return {
    ...reads, authorized, waitFor,
    record(phase, values) {
      // Only public deployment IDs and Git revisions belong in release evidence.
      const row = JSON.stringify({ phase, values });
      appendFileSync(env.GITHUB_STEP_SUMMARY, "    " + row + "\n\n");
    },
    async stage(project, sha) {
      authorized();
      console.log("Preparazione " + project.name);
      const cwd = mkdtempSync(join(env.RUNNER_TEMP, "source-"));
      const archive = join(env.RUNNER_TEMP, "package-" + project.name + ".tar");
      // Never execute the candidate with the runner's credentials or upload
      // the runner workspace, manifests, .git, local builds or linked projects.
      const options = { env: minimal(env), timeout: 60000, stdio: "ignore" };
      execFileSync("git", ["archive", "--format=tar", "--output=" + archive, sha], options);
      execFileSync("tar", ["-xf", archive, "-C", cwd], options);
      const output = cli(project, stageArguments(command, project, sha), cwd, 720000);
      const url = output.trim().split(/\r?\n/).findLast(line => /^https:\/\/[a-z0-9-]+\.vercel\.app\/?$/.test(line));
      requireValid(url);
      const raw = await reads.inspect(new URL(url).hostname);
      requireValid(raw.url === new URL(url).hostname && raw.projectId === project.id);
      return raw.id;
    },
    promote(project, id) {
      console.log("Attivazione " + project.name);
      const cwd = mkdtempSync(join(env.RUNNER_TEMP, "promote-"));
      cli(project, ["promote", id, "--yes"], cwd, 150000);
    },
    checkApi(host, sha) {
      requireValid(env.VERCEL_BYPASS_API);
      if (command.publicMode) return checkPublic("api", host, sha, fetch, env.VERCEL_BYPASS_API);
      return checkApi(command.target, host, env.VERCEL_BYPASS_API);
    },
    async checkOnline(projects, sha) {
      if (command.publicMode) return waitFor(() => Promise.all(projects.flatMap(project =>
        project.hosts.filter(host => !host.startsWith("*.")).map(host => checkPublic(project.name, host, sha)))));
      if (command.target === "production") return waitFor(() => checkProductionAlias(reads, env.VERCEL_BYPASS_PRODUCTION_API));
      await waitFor(() => Promise.all(projects.flatMap(project => project.hosts.map(host =>
        project.name === "api" ? checkApi(command.target, host) : checkWeb(project, host)))));
    },
    probe: () => pilotCallback(command, env.PIZZAOS_RELEASE_AUTH, "probe")
  };
}
