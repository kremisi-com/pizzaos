import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { checkPromotion, destinations } from "./commercial-preflight.mjs";
import { pilotTeam } from "./pilot-release.mjs";

const repository = "kremisi-com/pizzaos";
const routes = ["api", "admin", "client", "landing"];
const landing = "https://sandbox.pizzaos.app";
const sandbox = destinations.sandbox;

export const projects = routes.map(surface => ({
  surface, id: sandbox[surface], name: "pizzaos-sandbox-" + surface,
  host: (surface === "landing" ? "" : surface + ".") + "sandbox.pizzaos.app",
  directory: surface === "api" ? "services/checkout-api" : "apps/" + surface
}));
function requireProof(condition) {
  if (!condition) throw new Error("Pubblicazione demo sospesa. Verificare versione e destinazioni.");
}

export function demoSource({ sha, source, schema, binding, session }, read) {
  requireProof(typeof session === "string" && /^[0-9a-f]{64}$/.test(session));
  const operator = createHash("sha256").update(session).digest("hex");
  requireProof(/^[1-9]\d*$/.test(schema) && read("git/ref/heads/main").object.sha === sha);
  const proof = checkPromotion({ target: "sandbox", ref: "refs/heads/main", sha, runId: source, binding }, read);
  const run = read("actions/runs/" + schema);
  requireProof(String(run.id) === schema && run.path === ".github/workflows/commercial-schema.yml" &&
    run.display_title === "schema-sandbox-demo-" + source + "-" + proof.sourceAttempt + "-" + operator &&
    run.head_sha === sha && run.head_branch === "main" &&
    run.status === "in_progress" && run.conclusion === null && run.event === "workflow_dispatch" &&
    run.repository?.full_name === repository && run.head_repository?.full_name === repository &&
    Number.isSafeInteger(run.run_attempt) && run.run_attempt > 0);
  const result = read("actions/runs/" + schema + "/attempts/" + run.run_attempt + "/jobs?per_page=100");
  requireProof(result.total_count === 1 && result.jobs.length === 1 && result.jobs[0].name === "schema" &&
    result.jobs[0].head_sha === sha && result.jobs[0].status === "in_progress" &&
    result.jobs[0].steps.some(step => step.name === "Verifica database" && step.conclusion === "success") &&
    result.jobs[0].steps.some(step => step.name === "Attendi demo Sandbox" && step.status === "in_progress"));
  return { ...proof, schema, attempt: run.run_attempt, mode: "demo", projects };
}

export function checkProject(project, data) {
  requireProof(projects.includes(project) && data.id === project.id && data.name === project.name &&
    data.rootDirectory === project.directory && data.accountId === pilotTeam && data.nodeVersion === "24.x" &&
    !data.link && !data.buildCommand && !data.installCommand);
  const { surface } = project;
  const plain = { PIZZAOS_RELEASE_TARGET: "sandbox", PIZZAOS_ENVIRONMENT: "test", PIZZAOS_SANDBOX_MODE: "demo" };
  const sensitive = [];
  if (surface === "api") {
    Object.assign(plain, { PIZZAOS_EXPECTED_DATABASE_HOST: sandbox.databaseHost,
      PIZZAOS_EXPECTED_DATABASE_NAME: sandbox.database, PIZZAOS_EXPECTED_ENVIRONMENT: "test",
      PIZZAOS_DATABASE_APPLICATION_ROLE: "pizzaos_sandbox_app" });
    sensitive.push("DATABASE_URL","AUTH_SECRET");
  } else plain.PIZZAOS_SERVICE_URL = "https://api.sandbox.pizzaos.app";
  if (surface === "admin" || surface === "client") plain.PIZZAOS_APP_ORIGIN = "https://" + project.host;
  if (surface === "landing") Object.assign(plain, {
    LINK_ADMIN: "https://admin.sandbox.pizzaos.app/poc", LINK_CLIENT: "https://client.sandbox.pizzaos.app/poc"
  });
  if (surface !== "landing") sensitive.push("PIZZAOS_PROXY_SECRET");
  if (surface === "api" || surface === "landing") sensitive.push("PIZZAOS_DEMO_HANDOFF_SECRET", "PIZZAOS_SITE_PROXY_SECRET");
  const keys = new Set([...Object.keys(plain), ...sensitive]);
  for (const entry of data.env) {
    requireProof(keys.delete(entry.key) && !entry.gitBranch && entry.target.length === 1 &&
      entry.target[0] === "production" && (sensitive.includes(entry.key) ? entry.type === "sensitive"
        : entry.type === "plain" && entry.value === plain[entry.key]));
  }
  requireProof(keys.size === 0);
}

export function checkDeployment(project, data, proof) {
  requireProof(projects.includes(project) && data.projectId === project.id && /^dpl_[a-zA-Z0-9]+$/.test(data.id) &&
    (data.teamId ?? data.ownerId) === pilotTeam && data.target === "production" && data.readyState === "READY" &&
    data.meta?.githubCommitSha === proof.sha && data.meta?.pizzaosDemo === proof.schema + "-" + proof.attempt);
  return data.id;
}

export async function smokeDemo(request = fetch, release) {
  const get = async (url, init) => request(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(15000), cache: "no-store" });
  for (const { host, surface } of projects) {
    const base = "https://" + host;
    if (surface === "api") {
      const result = await get(base + "/health");
      const status = await result.json();
      if (release) requireProof(status.release === release);
      requireProof(result.status === 200 && status.target === "sandbox" && status.mode === "demo" && status.status === "ok");
      for (const route of ["/v1/site", "/v1/pilot/orders", "/api/pilot/auth/session"]) {
        requireProof([403,404].includes((await get(base + route)).status));
      }
    } else if (surface === "landing") {
      const result = await get(base + "/");
      const html = await result.text();
      if (release) requireProof(html.includes('data-sandbox-release="' + release + '"'));
      requireProof(result.status === 200 && html.includes("Scopri PizzaOS per la tua pizzeria") &&
        html.includes('id="demo-pizzeria"') && !html.includes("https://admin.pizzaos.app/registrazione"));
      const invalid = await get(base + "/api/demo-request", { method: "POST",
        headers: { origin: landing, "content-type": "application/x-www-form-urlencoded" }, body: "" });
      requireProof(invalid.status === 400 && !(await invalid.json()).demoAccess);
    } else {
      for (const path of ["/", "/poc", surface === "admin" ? "/registrazione" : "/ordina"]) {
        const response = await get(base + path);
        if (release) requireProof(response.headers.get("x-sandbox-release") === release);
        requireProof([303,307].includes(response.status) && response.headers.get("location") === landing + "/");
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, source, schema] = process.argv.slice(2);
  if (command === "wait") {
    const release = process.env.GITHUB_RUN_ID + "-" + process.env.GITHUB_RUN_ATTEMPT;
    requireProof(/^[1-9]\d*-[1-9]\d*$/.test(release));
    for (let i = 0; ; i++) {
      try { await smokeDemo(fetch, release); break; }
      catch {
        if (i >= 85) throw new Error("Pubblicazione non confermata.");
        await new Promise(resolve => setTimeout(resolve, 20000));
      }
    }
    console.log("Verificata la versione demo " + release);
  } else if (command === "smoke") {
    await smokeDemo();
    console.log("Ingressi Sandbox verificati senza registrare contatti.");
  } else {
    requireProof(command === "plan");
    const run = (binary, args) => execFileSync(binary, args, { stdio: ["ignore","pipe","pipe"], encoding: "utf8", timeout: 20000 }).trim();
    const read = path => JSON.parse(run("gh", ["api","repos/" + repository + "/" + path]));
    const binding = JSON.parse(run("gh", ["variable","get","PIZZAOS_RELEASE_BINDING","-R",repository,"--env","pizzaos-sandbox"]));
    console.log(JSON.stringify(demoSource({ sha: run("git", ["rev-parse","HEAD"]), source, schema, binding,
      session: process.env.PIZZAOS_DEMO_OPERATOR_SESSION }, read)));
  }
}
