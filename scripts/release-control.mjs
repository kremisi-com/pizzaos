import { isDeepStrictEqual } from "node:util";
import { checkPromotion, destinations } from "./commercial-preflight.mjs";
import { pilotTeam } from "./pilot-release.mjs";

export const repository = "kremisi-com/pizzaos";
export const profileFiles = ["scripts/release-profile.json", "services/checkout-api/src/database-schema/contract.ts"];
const components = {
  api: ["services/checkout-api", "api.sandbox.pizzaos.app"],
  admin: ["apps/admin", "admin.sandbox.pizzaos.app", "rider.sandbox.pizzaos.app"],
  client: ["apps/client", "client.sandbox.pizzaos.app"],
  landing: ["apps/landing", "sandbox.pizzaos.app"]
};

export function requireValid(condition) {
  if (!condition) throw new Error("Verifica del rilascio non superata.");
}
const validSha = value => typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
const validId = value => typeof value === "string" && /^dpl_[A-Za-z0-9]+$/.test(value);

const publicHosts = {
  api: ["api.pizzaos.app"],
  admin: ["admin.pizzaos.app", "rider.pizzaos.app"],
  client: ["client.pizzaos.app", "*.pizzaos.app"],
  landing: ["www.pizzaos.app"]
};

export function publicProduction(env) {
  const mode = env.PIZZAOS_PRODUCTION_MODE;
  requireValid((!mode && env.PIZZAOS_PILOT_ALIASES !== "dedicated") ||
    (mode === "public" && env.PIZZAOS_PILOT_ALIASES === "dedicated"));
  return mode === "public";
}

export function releaseRequest(env) {
  requireValid(env.GITHUB_REPOSITORY === repository && env.GITHUB_REF === "refs/heads/main" &&
    env.GITHUB_EVENT_NAME === "workflow_dispatch" && env.GITHUB_RUN_ATTEMPT === "1" &&
    /^[1-9]\d{0,17}$/.test(env.GITHUB_RUN_ID) && validSha(env.GITHUB_SHA) &&
    ["sandbox", "production"].includes(env.TARGET) && ["publish", "restore", "verify"].includes(env.OPERATION) &&
    validSha(env.EXPECTED_SHA) && /^[1-9]\d{0,17}$/.test(env.SOURCE_RUN) &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(env.REQUEST_ID));
  return {
    ...(env.TARGET === "production" && publicProduction(env) && { publicMode: true }),
    requestId: env.REQUEST_ID, target: env.TARGET, operation: env.OPERATION, sourceRun: env.SOURCE_RUN,
    expectedSha: env.EXPECTED_SHA, runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT
  };
}

export function selectSource(command, head, { read, ancestor, blob }) {
  requireValid(validSha(head) && read("git/ref/heads/main").object.sha === head);
  const sha = read("actions/runs/" + command.sourceRun).head_sha;
  requireValid(validSha(sha) && ancestor(sha, head));
  // The source is always Pilot. This proof does not authorize commercial production.
  const proof = checkPromotion({
    target: "sandbox", binding: destinations.sandbox, ref: "refs/heads/main", sha, runId: command.sourceRun
  }, read);
  if (command.operation === "verify") return { sha: command.expectedSha, attempt: proof.sourceAttempt };
  for (const file of profileFiles) {
    const current = blob(head, file);
    requireValid(validSha(current) && current === blob(sha, file));
  }
  return { sha, attempt: proof.sourceAttempt };
}

export function verifyBinding(command, binding, role) {
  const profile = destinations[command.target];
  requireValid(profile && isDeepStrictEqual(profile, binding) && role === profile.database + "_app");
  return profile;
}

export function projectsFor(target, publicMode = false) {
  requireValid(!publicMode || target === "production");
  requireValid(["production", "sandbox"].includes(target));
  const names = target === "sandbox" || publicMode ? Object.keys(components) : ["api"];
  return names.map(name => ({
    name, id: destinations[target][name], directory: components[name][0],
    ...(publicMode && { publicMode: true }),
    hosts: publicMode ? publicHosts[name].slice() : target === "sandbox" ? components[name].slice(1) : ["pizzaos-production-api.vercel.app"]
  }));
}

export function deployment(project, raw, expectedId) {
  requireValid(validId(raw.id) && raw.id === expectedId && raw.projectId === project.id &&
    (raw.teamId ?? raw.ownerId) === pilotTeam && raw.target === "production" && raw.readyState === "READY" &&
    (project.publicMode ? raw.meta?.pizzaosProfile === "public" : raw.meta?.pizzaosProfile === undefined) &&
    validSha(raw.meta?.githubCommitSha) && /^[a-z0-9-]+\.vercel\.app$/.test(raw.url) &&
    (raw.crons == null || (Array.isArray(raw.crons) && raw.crons.length === 0)));
  return { id: raw.id, sha: raw.meta.githubCommitSha };
}

export async function active(project, ports) {
  const info = await ports.project(project);
  const id = info.targets?.production?.id;
  requireValid(info.id === project.id && info.accountId === pilotTeam &&
    info.rootDirectory === project.directory && validId(id));
  const last = info.lastAliasRequest;
  requireValid(last === null || (["failed", "skipped", "succeeded"].includes(last?.jobStatus) &&
    (last.jobStatus !== "succeeded" || last.toDeploymentId === id)));
  const data = deployment(project, await ports.inspect(id), id);
  for (const host of project.hosts) {
    const alias = await ports.alias(host);
    requireValid(alias.alias === host && !alias.redirect && alias.projectId === project.id && alias.deploymentId === id);
  }
  return data;
}

// Unknown or partially switched components must not be presented as confirmed.
export async function snapshot(command, ports) {
  const rows = await Promise.all(projectsFor(command.target, command.publicMode).map(async project => {
    try { return [project.name, await active(project, ports)]; }
    catch { return null; }
  }));
  return Object.fromEntries(rows.filter(Boolean));
}

function validateSet(command, set, sha) {
  const projects = projectsFor(command.target, command.publicMode);
  requireValid(validSha(sha) && Object.keys(set).length === projects.length &&
    projects.every(({ name }) => validId(set[name]?.id) && set[name].sha === sha) &&
    new Set(Object.values(set).map(d => d.id)).size === projects.length);
}

async function confirm(command, expected, ports) {
  requireValid(isDeepStrictEqual(await snapshot(command, ports), expected));
}

export async function prepare(command, source, ports) {
  const before = await snapshot(command, ports);
  validateSet(command, before, command.expectedSha);
  await ports.record("prima", before);
  if (command.operation === "verify") {
    requireValid(command.expectedSha === source.sha);
    return { before, after: before };
  }
  const after = {};
  for (const project of projectsFor(command.target, command.publicMode)) {
    const id = await ports.stage(project, source.sha);
    const raw = await ports.inspect(id);
    after[project.name] = deployment(project, raw, id);
    requireValid(raw.meta.pizzaosRelease === command.requestId &&
      after[project.name].sha === source.sha && id !== before[project.name].id);
    if (project.name === "api") await ports.checkApi(raw.url, source.sha);
  }
  validateSet(command, after, source.sha);
  await confirm(command, before, ports);
  await ports.record("preparata", after);
  return { before, after };
}

async function promote(command, project, desired, expected, ports) {
  const raw = await ports.inspect(desired.id);
  requireValid(isDeepStrictEqual(deployment(project, raw, desired.id), desired));
  await confirm(command, expected, ports);
  // A lost response is uncertain. Only observing every project and alias in
  // the desired state can turn the operation into a confirmed promotion.
  try { await ports.promote(project, desired.id); }
  catch { /* Reconcile before any further provider write. */ }
  const next = { ...expected, [project.name]: desired };
  await ports.waitFor(() => confirm(command, next, ports));
  return next;
}

export async function activate(command, source, { before, after }, ports) {
  validateSet(command, before, command.expectedSha);
  validateSet(command, after, source.sha);
  const projects = projectsFor(command.target, command.publicMode);
  const changed = [];
  let expected = before;
  let uncertain = false;
  try {
    await confirm(command, expected, ports);
    if (command.operation === "verify") requireValid(isDeepStrictEqual(before, after));
    else {
      for (const project of projects) {
        const candidate = after[project.name];
        const raw = await ports.inspect(candidate.id);
        requireValid(raw.meta?.pizzaosRelease === command.requestId &&
          isDeepStrictEqual(deployment(project, raw, candidate.id), candidate));
      }
      for (const project of projects) {
        await ports.authorized();
        uncertain = true;
        expected = await promote(command, project, after[project.name], expected, ports);
        uncertain = false;
        changed.push(project);
      }
    }
    await ports.checkOnline(projects, source.sha);
    await ports.probe();
    await confirm(command, after, ports);
    return "success";
  } catch {
    // Roll back only the promotions we have positively observed. A timeout,
    // a third-party deployment or a split alias requires manual reconciliation.
    if (uncertain) return "uncertain";
    if (!changed.length) return "failed";
    try {
      for (const project of changed.reverse()) {
        expected = await promote(command, project, before[project.name], expected, ports);
      }
      await ports.checkOnline(projects, command.expectedSha);
      await confirm(command, before, ports);
      return "recovered";
    } catch { return "uncertain"; }
  }
}
