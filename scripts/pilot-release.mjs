export const pilotTeam = "team_M14VXbjls2dn0dVDy6y7VSZK";
export const pilotProjects = Object.freeze([
  { name: "pizzaos-api", id: "prj_01XINfSPgNT78cwfwq34z62SyDbg", directory: "services/checkout-api" },
  { name: "pizzaos-admin", id: "prj_KzbNoKFKlPO2c8VhzHi5pfDCxDuO", directory: "apps/admin" },
  { name: "pizzaos-client", id: "prj_0qkFSagSHGAOMNrtRIRdRlQb1GmE", directory: "apps/client" },
  { name: "pizzaos-landing", id: "prj_yyR1GmNDbfdtbR6ssqOgqUB15Te8", directory: "apps/landing" }
].map(Object.freeze));

const fail = () => new Error("Rilascio pilota bloccato: candidata o verifica non conforme.");
const validSha = sha => typeof sha === "string" && /^[a-f0-9]{40}$/.test(sha);
function validateDeployment(deployment, project, sha) {
  if (!deployment || typeof deployment.id !== "string" || !deployment.id.trim()
    || deployment.projectId !== project.id || deployment.teamId !== pilotTeam || deployment.sha !== sha
    || deployment.target !== "production" || deployment.ready !== true || typeof deployment.url !== "string") throw fail();
  const url = new URL(deployment.url);
  if (url.protocol !== "https:" || !url.hostname.endsWith(".vercel.app") || url.username || url.password
    || url.port || url.search || url.hash || url.pathname !== "/") throw fail();
}
function validateManifest(manifest, plan) {
  if (plan && (!pilotProjects.some(p => p.directory === "apps/" + plan.app)
    || !validSha(plan.base) || plan.base === manifest.sha)) throw fail();
  if (!manifest || !validSha(manifest.sha) || !Array.isArray(manifest.deployments)
    || manifest.deployments.length !== pilotProjects.length) throw fail();
  const ids = new Set(); const urls = new Set();
  for (const project of pilotProjects) {
    const matches = manifest.deployments.filter(deployment => deployment?.projectId === project.id);
    if (matches.length !== 1) throw fail();
    const deployment = matches[0];
    const previous = plan && project.directory !== "apps/" + plan.app ? plan.reuse[project.name] : undefined;
    if (plan && project.directory !== "apps/" + plan.app && (!previous || !validSha(previous.sha)
      || previous.id !== deployment.id || previous.release !== deployment.release)) throw fail();
    validateDeployment(deployment, project, previous?.sha ?? manifest.sha);
    if (ids.has(deployment.id) || urls.has(deployment.url)) throw fail();
    ids.add(deployment.id); urls.add(deployment.url);
  }
}

export async function stageRelease(sha, ports) {
  try {
    if (!validSha(sha) || await ports.currentSha() !== sha) throw fail();
    const deployments = [];
    // Build one surface at a time to bound memory on the CI runner.
    for (const project of pilotProjects) {
      if (ports.plan && project.directory !== "apps/" + ports.plan.app) {
        deployments.push(ports.plan.reuse[project.name]);
        continue;
      }
      const deployment = await ports.stage(project, sha);
      validateDeployment(deployment, project, sha); deployments.push(deployment);
    }
    const manifest = { sha, deployments, pilotAliases: ports.pilotAliases };
    validateManifest(manifest, ports.plan);
    return manifest;
  } catch { throw fail(); }
}

export async function publishRelease(manifest, ports) {
  try {
    if (manifest.pilotAliases !== ports.pilotAliases) throw fail();
    validateManifest(manifest, ports.plan);
    if (await ports.currentSha() !== manifest.sha) throw fail();
    const confirmed = [];
    for (const project of pilotProjects) {
      const original = manifest.deployments.find(deployment => deployment.projectId === project.id);
      const current = await ports.inspect(original.id);
      validateDeployment(current, project, original.sha);
      if (current.release !== original.release) throw fail();
      if (current.id !== original.id || current.url !== original.url) throw fail();
      if (!ports.plan || project.directory === "apps/" + ports.plan.app) {
        if (ports.release && current.release !== ports.release) throw fail();
        confirmed.push(current);
      }
    }
    await ports.verifySchema();
    if (await ports.currentSha() !== manifest.sha) throw fail();
    if (ports.checkBaseline) await ports.checkBaseline();
    for (const deployment of confirmed) {
      if (await ports.currentSha() !== manifest.sha) throw fail();
      await ports.promote(deployment);
    }
  } catch { throw new Error("Pubblicazione interrotta. Verificare gli alias e gli esiti prima di riprendere; nessun retry automatico."); }
}
