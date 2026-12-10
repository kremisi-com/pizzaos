import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { pilotProjects, pilotTeam } from "./pilot-release.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const frontends = pilotProjects.filter(project => project.directory.startsWith("apps/"));
const validSha = sha => typeof sha === "string" && /^[a-f0-9]{40}$/.test(sha);
const workspaceManifest = /^(apps|packages|services)\/[^/]+\/package\.json$/;
const documentation = /(?:^|\/)(?:README|AGENTS)\.md$|^\.agents\//;
const migration = /^services\/checkout-api\/(?:package\.json$|(?:.*\/)?(?:database-schema\/|migrations\/|(?:migrate|prepare-database-release|verify-database-schema)[.\-/])|.*\.sql$)/;

function git(...args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 10000 });
}

export function readWorkspaces() {
  const manifests = git("ls-files", "-z").split("\0").filter(file => workspaceManifest.test(file));
  const workspaces = new Map();
  for (const file of manifests) {
    const manifest = JSON.parse(readFileSync(join(root, file), "utf8"));
    if (!manifest.name || workspaces.has(manifest.name)) throw new Error("Workspace ambiguo.");
    workspaces.set(manifest.name, {
      directory: file.slice(0, -"/package.json".length),
      dependencies: new Set([
        ...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.devDependencies ?? {}),
        ...Object.keys(manifest.optionalDependencies ?? {}), ...Object.keys(manifest.peerDependencies ?? {})
      ])
    });
  }
  return workspaces;
}

export function classifyFrontend(project, files, workspaces) {
  const byDirectory = new Map([...workspaces.values()].map(workspace => [workspace.directory, workspace]));
  const pending = [byDirectory.get(project.directory)];
  if (!pending[0]) throw new Error("Workspace frontend mancante.");
  const dependencies = new Set();
  while (pending.length) {
    const workspace = pending.pop();
    if (dependencies.has(workspace.directory)) continue;
    dependencies.add(workspace.directory);
    for (const name of workspace.dependencies) {
      if (workspaces.has(name)) pending.push(workspaces.get(name));
      else if (name.startsWith("@pizzaos/")) throw new Error("Dipendenza interna non risolta.");
    }
  }

  const changes = files.filter(file => !documentation.test(file) && !file.startsWith("tests/e2e/"));
  for (const file of changes) {
    const quoted = JSON.stringify(file);
    if (migration.test(file)) return `build prevista per schema o migrazione: ${quoted}`;
    const directory = file.split("/", 2).join("/");
    if (!byDirectory.has(directory)) return `build prevista per modifica globale o percorso non classificato: ${quoted}`;
    if (dependencies.has(directory)) return `build prevista per una modifica al frontend o a una sua dipendenza: ${quoted}`;
  }
  return "salterebbe la build: nessuna modifica al frontend, alle sue dipendenze o ai file globali.";
}

export async function activeRevision(project, get) {
  const binding = await get(`/v9/projects/${project.id}`);
  const deploymentId = binding.targets?.production?.id;
  if (binding.id !== project.id || binding.accountId !== pilotTeam || binding.rootDirectory !== project.directory
    || typeof deploymentId !== "string" || !/^dpl_[a-z0-9]+$/i.test(deploymentId)) {
    throw new Error("Target Production non verificabile.");
  }
  const deployment = await get(`/v13/deployments/${deploymentId}`);
  const sha = deployment.meta?.githubCommitSha;
  if (deployment.id !== deploymentId || deployment.projectId !== project.id
    || (deployment.teamId ?? deployment.ownerId) !== pilotTeam || deployment.target !== "production"
    || deployment.readyState !== "READY" || !validSha(sha)) {
    throw new Error("Deployment Production non verificabile.");
  }
  return sha;
}

async function getVercel(path) {
  if (!process.env.VERCEL_TOKEN) throw new Error("Credenziale Vercel assente.");
  const response = await fetch(`https://api.vercel.com${path}?teamId=${pilotTeam}`, {
    headers: { Authorization: `Bearer ${process.env.VERCEL_TOKEN}` }, signal: AbortSignal.timeout(5000), redirect: "error"
  });
  if (!response.ok) throw new Error("Lettura Vercel fallita.");
  return response.json();
}

async function simulate(project, candidate, workspaces) {
  try {
    const base = await activeRevision(project, getVercel);
    git("merge-base", "--is-ancestor", base, candidate);
    const files = git("diff", "--name-only", "--no-renames", "-z", base, candidate, "--").split("\0").filter(Boolean);
    return `${project.name} (${base.slice(0, 7)} → ${candidate.slice(0, 7)}): ${classifyFrontend(project, files, workspaces)}`;
  } catch {
    return `${project.name}: build prevista per prudenza, confronto con il deployment attivo non verificabile.`;
  }
}

if (import.meta.main) {
  const candidate = process.env.GITHUB_SHA;
  console.log("Simulazione delle sole build frontend. Il rilascio usa il flusso ordinario.");
  try {
    if (!validSha(candidate) || git("rev-parse", "HEAD").trim() !== candidate) throw new Error("Candidata non verificabile.");
    const workspaces = readWorkspaces();
    const results = await Promise.all(frontends.map(project => simulate(project, candidate, workspaces)));
    for (const result of results) console.log(result);
  } catch {
    for (const project of frontends) console.log(`${project.name}: build prevista per prudenza, candidata o workspace non verificabile.`);
  }
}
