import { assertPilot, pilotLandingArgs } from "./release-isolation.mjs";
import { releaseTargets, checkTargets } from "./sentry-gate.mjs";
import { scope } from "./change-scope.mjs";
import { spawn } from "node:child_process";
import { monitoredPublish, verifyBaseline, smoke, readLedger, recoveryLedger } from "./pilot-online.mjs";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { pilotProjects, pilotTeam, stageRelease } from "./pilot-release.mjs";

const release = `${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`;
const root = fileURLToPath(new URL("../", import.meta.url));
const manifestPath = path.join(root, ".codex/pilot-release.json");
function run(command, args, { cwd = root, env = process.env } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, shell: false, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", data => { output += data.toString(); });
    // CLI output may include private configuration: never relay it to CI logs.
    child.stderr.resume();
    child.on("error", () => reject(new Error("Comando di rilascio non disponibile.")));
    child.on("close", code => code === 0 ? resolve(output.trim()) : reject(new Error("Comando di rilascio fallito.")));
  });
}
async function vercel(args, project) {
  const environment = { ...process.env, VERCEL_ORG_ID: pilotTeam, VERCEL_PROJECT_ID: project.id };
  delete environment.DATABASE_URL; delete environment.GH_TOKEN;
  return run("vercel", ["--scope", pilotTeam, ...args], { cwd: root, env: environment });
}
async function inspect(id) {
  const response = await fetch(`https://api.vercel.com/v13/deployments/${encodeURIComponent(id)}?teamId=${pilotTeam}`, {
    headers: { Authorization: `Bearer ${process.env.VERCEL_TOKEN}` }, signal: AbortSignal.timeout(30000), redirect: "error"
  });
  if (!response.ok) throw new Error("Deployment non verificabile.");
  const data = await response.json();
  return { id: data.id, url: typeof data.url === "string" ? `https://${data.url}` : null,
    projectId: data.projectId, teamId: data.teamId ?? data.ownerId, sha: data.meta?.githubCommitSha, release: data.meta?.pizzaosRelease,
    target: data.target, ready: data.readyState === "READY" };
}
async function bindProject(project) {
  // The CLI applies the project's rootDirectory itself. Building from that
  // subdirectory would apply it twice; bind each project at the repository root.
  await mkdir(path.join(root, ".vercel"), { recursive: true });
  await writeFile(path.join(root, ".vercel/project.json"), JSON.stringify({ projectId: project.id, orgId: pilotTeam }));
  const response = await fetch(`https://api.vercel.com/v9/projects/${project.id}?teamId=${pilotTeam}`, {
    headers: { Authorization: `Bearer ${process.env.VERCEL_TOKEN}` }, signal: AbortSignal.timeout(30000), redirect: "error"
  });
  if (!response.ok) throw new Error("Progetto non verificabile.");
  const binding = await response.json();
  if (binding.id !== project.id || binding.accountId !== pilotTeam || binding.rootDirectory !== project.directory) throw new Error("Progetto collegato errato.");
}
const ports = {
  release,
  async get(pathname) {
    const response = await fetch(`https://api.vercel.com${pathname}?teamId=${pilotTeam}`, {
      headers: { Authorization: `Bearer ${process.env.VERCEL_TOKEN}` }, signal: AbortSignal.timeout(15000), redirect: "error"
    });
    if (!response.ok) throw new Error("Binding Vercel non disponibile.");
    return response.json();
  },
  async record(phase, values) {
    const row = JSON.stringify({ phase, values });
    await appendFile(path.join(root, ".codex/release.jsonl"), row + "\n");
    await appendFile(process.env.GITHUB_STEP_SUMMARY, "    " + row + "\n\n");
  },
  async currentSha() {
    return run("gh", ["api", "repos/kremisi-com/pizzaos/git/ref/heads/main", "--jq", ".object.sha"]);
  },
  async stage(project, sha) {
    process.stdout.write(`${project.name}: preparazione senza assegnazione domini.\n`);
    await bindProject(project);
    const buildEnvironment = project.name === "pizzaos-api" ? [
      "--build-env", `PIZZAOS_DATABASE_APPLICATION_ROLE=${process.env.PIZZAOS_DATABASE_APPLICATION_ROLE ?? ""}`,
      "--build-env", `PIZZAOS_EXPECTED_DATABASE_HOST=${process.env.PIZZAOS_EXPECTED_DATABASE_HOST ?? ""}`,
      "--build-env", `PIZZAOS_EXPECTED_DATABASE_NAME=${process.env.PIZZAOS_EXPECTED_DATABASE_NAME ?? ""}`,
      "--build-env", `PIZZAOS_EXPECTED_ENVIRONMENT=${process.env.PIZZAOS_EXPECTED_ENVIRONMENT ?? ""}`
    ] : project.name === "pizzaos-admin" || project.name === "pizzaos-client"
      ? ["--build-env", "PIZZAOS_RELEASE_TARGET=pilot", "--build-env", "PIZZAOS_ENVIRONMENT=test", "--env", "PIZZAOS_ENVIRONMENT=test"] : [];
    const runtimeEnvironment = project.name === "pizzaos-api" && process.env.PIZZAOS_EXPECTED_ENVIRONMENT === "test" ? [
      "--env", "PIZZAOS_MCP_ENABLED=true",
      "--env", "PIZZAOS_MCP_ORIGIN=https://api.pizzaos.app",
      "--env", "PIZZAOS_MCP_CUSTOMER_STORE_IDS=*",
      "--env", "PIZZAOS_RELEASE_SHA=" + sha
    ] : [];
    // Secret variables are intentionally non-exportable. Build remotely with
    // Vercel's real runtime credentials; the API build verifies its own schema.
    await checkTargets(ports.sentry);
    const output = await vercel(["deploy", "--prod", "--skip-domain", "--yes", "--force", "--with-cache", "--archive=tgz", "--project", project.id,
      "--meta", `pizzaosRelease=${release}`, "--meta", `githubCommitSha=${sha}`, "--meta", "githubCommitRef=main", "--meta", "githubCommitOrg=kremisi-com",
      "--meta", "githubCommitRepo=pizzaos",
      ...(project.name === "pizzaos-landing" ? pilotLandingArgs() : ["--env", "PIZZAOS_RELEASE_TARGET=pilot"]),
      ...buildEnvironment, ...runtimeEnvironment], project);
    const lines = output.split(/\r?\n/); const url = lines.findLast(line => /^https:\/\/[^/\s]+\.vercel\.app\/?$/.test(line));
    if (!url) throw new Error("URL deployment non disponibile.");
    const staged = await inspect(new URL(url).hostname);
    if (staged.release !== release) throw new Error("Identificativo di rilascio errato.");
    return staged;
  },
  inspect,
  async verifySchema() { await run("pnpm", ["--filter", "@pizzaos/checkout-api", "schema:verify"]); },
  async promote(deployment) {
    const project = pilotProjects.find(value => value.id === deployment.projectId);
    process.stdout.write(`${project.name}: pubblicazione candidata verificata.\n`);
    await checkTargets(ports.sentry);
    await vercel(["promote", deployment.id, "--yes"], project);
    // Confirm the project now names this production deployment, without forcing a promotion.
    const response = await fetch(`https://api.vercel.com/v9/projects/${project.id}?teamId=${pilotTeam}`, {
      headers: { Authorization: `Bearer ${process.env.VERCEL_TOKEN}` }, signal: AbortSignal.timeout(30000), redirect: "error"
    });
    if (!response.ok || (await response.json()).targets?.production?.id !== deployment.id) throw new Error("Promozione non confermata.");
  }
};

async function lastVerified(phase) {
  const previous = JSON.parse(await run("gh", ["api",
    "repos/kremisi-com/pizzaos/actions/workflows/pilot-release.yml/runs?branch=main&status=success&per_page=1",
    "--jq", ".workflow_runs[0] | {id,run_attempt,head_sha}"]));
  if (!previous.id || !previous.run_attempt || !/^[a-f0-9]{40}$/.test(previous.head_sha)) throw new Error("Base assente.");
  const attempt = previous.id + "-" + previous.run_attempt;
  const destination = path.join(process.env.RUNNER_TEMP, "ledger-" + phase);
  await run("gh", ["run", "download", String(previous.id), "--repo", "kremisi-com/pizzaos",
    "--name", "release-" + attempt, "--dir", destination], { env: {
    PATH: process.env.PATH, GH_TOKEN: process.env.GH_TOKEN, HOME: process.env.HOME
  } });
  return readLedger(await readFile(path.join(destination, "release.jsonl"), "utf8"), previous.head_sha, attempt);
}

try {
  if (!process.env.VERCEL_TOKEN || !process.env.GH_TOKEN || !process.env.GITHUB_SHA
    || process.env.GITHUB_REF !== "refs/heads/main") throw new Error("Configurazione CI mancante.");
  assertPilot(process.env);
  const phase = process.argv[2];
  const app = process.env.RELEASE_SCOPE;
  ports.previous = process.env.RECONCILED_BASELINE && process.env.GITHUB_EVENT_NAME === "workflow_dispatch"
    ? recoveryLedger(process.env.RECONCILED_BASELINE, process.env.GITHUB_EVENT_NAME, app, process.env.GITHUB_SHA)
    : await lastVerified(phase);
  if (app !== "full") {
    if (ports.previous.sha !== process.env.RELEASE_BASE || scope(ports.previous.sha, process.env.GITHUB_SHA) !== app)
      throw new Error("Serve un rilascio completo.");
    ports.plan = { app, base: ports.previous.sha, reuse: {} };
  }
  ports.checkBaseline = () => verifyBaseline(ports);
  if (phase === "preflight") {
    await mkdir(path.dirname(manifestPath), { recursive: true });
    await verifyBaseline(ports);
    const failures = await smoke();
    await ports.record("dominiNonDisponibili", failures);
    if (failures.length) throw new Error("Verificare il pilota prima di migrare.");
  } else if (phase === "stage") {
    if (await run("git", ["rev-parse", "HEAD"]) !== process.env.GITHUB_SHA) throw new Error("Checkout errato.");
    await verifyBaseline(ports);
    ports.sentry = releaseTargets(process.env.GITHUB_SHA);
    const manifest = await stageRelease(process.env.GITHUB_SHA, ports);
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  } else if (phase === "publish") {
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    if (manifest.sha !== process.env.GITHUB_SHA) throw new Error("Manifest errato.");
    ports.sentry = releaseTargets(process.env.GITHUB_SHA);
    await monitoredPublish(manifest, ports);
  } else throw new Error("Fase non valida.");
  process.stdout.write("Fase di rilascio completata.\n");
} catch {
  process.stderr.write("Rilascio pilota interrotto. Verificare schema, credenziali CI e deployment; non riprovare promozioni incerte senza rilettura.\n");
  process.exitCode = 1;
}
