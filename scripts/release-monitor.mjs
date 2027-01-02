import { pathToFileURL } from "node:url";
import { projectsFor, publicProduction, repository, requireValid, snapshot } from "./release-control.mjs";
import { checkApi, checkPublic, checkProductionAlias, checkWeb, readProvider } from "./release-provider.mjs";

const pilot = {
  "api.pilot.pizzaos.app": null,
  "admin.pilot.pizzaos.app": "PizzaOS Admin",
  "rider.pilot.pizzaos.app": "PizzaOS Rider",
  "client.pilot.pizzaos.app": "PizzaOS Client",
  "pilot.pizzaos.app": "PizzaOS |"
};

// A workflow can be successful even with the backup job skipped.
// Check both the daily copy and the independent restore-material check.
export async function checkBackup(read, now) {
  const { workflow_runs: runs } = await read(
    "actions/workflows/pilot-backup.yml/runs?branch=main&event=schedule&status=completed&per_page=6");
  const expected = new Set(["Run python scripts/pilot-backup/backup.py", "Run python scripts/pilot-backup/backup.py --check"]);
  for (const run of runs) {
    const age = now - Date.parse(run.created_at);
    if (!(age >= 0 && age <= 30 * 3600000)) continue;
    requireValid(run.path === ".github/workflows/pilot-backup.yml" && run.head_branch === "main" &&
      run.repository?.full_name === repository && run.head_repository?.full_name === repository &&
      run.event === "schedule" && run.conclusion === "success" && Number.isSafeInteger(run.id) &&
      Number.isSafeInteger(run.run_attempt));
    const { jobs } = await read("actions/runs/" + run.id + "/attempts/" + run.run_attempt + "/jobs?per_page=100");
    const backup = jobs.filter(job => job.name === "backup" && job.conclusion === "success" && job.head_sha === run.head_sha);
    requireValid(backup.length === 1);
    for (const step of backup[0].steps) if (step.conclusion === "success") expected.delete(step.name);
    if (expected.size === 0) return;
  }
  throw new Error("Prove di backup incomplete.");
}

async function checkPilot(host, title, request) {
  const response = await request("https://" + host + (title ? "/" : "/health"), {
    signal: AbortSignal.timeout(20000), redirect: "error", cache: "no-store"
  });
  requireValid(response.status === 200);
  if (!title) return requireValid((await response.json()).status === "ok");
  const html = await response.text();
  requireValid(response.headers.get("content-type")?.includes("text/html") &&
    html.includes("<title>" + title) && !html.includes('id="__next_error__"'));
}

export async function observe(ports, read, request = fetch, now = Date.now(), productionBypass, live = false) {
  const warnings = [];
  const deployments = {};
  async function check(message, action) {
    try { await action(); } catch { warnings.push(message); }
  }
  await Promise.all([
    check("Pilot · Backup giornaliero e controllo di integrità non confermati nelle ultime 30 ore.",
      () => checkBackup(read, now)),
    ...Object.entries(pilot).map(([host, title]) =>
      check("Pilot · Verifica online non riuscita per " + host, () => checkPilot(host, title, request))),
    ...["sandbox", "production"].map(async target => {
      const publicMode = live && target === "production";
      const projects = projectsFor(target, publicMode);
      const label = target === "sandbox" ? "Sandbox" : "Produzione";
      const observed = await snapshot({ target, publicMode }, ports);
      deployments[target] = observed;
      if (new Set(Object.values(observed).map(item => item.sha)).size > 1)
        warnings.push(label + " · I componenti attivi riportano revisioni diverse.");
      for (const p of projects) if (!observed[p.name])
        warnings.push(label + " · Progetto, deployment o domini da verificare per " + p.name + ".");
      await Promise.all(projects.flatMap(p => p.hosts.filter(host => !host.startsWith("*.")).map(host =>
        check(label + " · Verifica online non riuscita per " + host, () => publicMode
          ? checkPublic(p.name, host, observed[p.name]?.sha, request) : target === "production"
          ? checkProductionAlias(ports, productionBypass, request) : p.name === "api"
          ? checkApi(target, host, "", request) : checkWeb(p, host, request)))));
    })
  ]);
  return { date: new Date(now).toISOString(), deployments, warnings: warnings.sort() };
}

export async function monitor(env, request = fetch) {
  requireValid(env.GITHUB_REPOSITORY === repository && env.GITHUB_REF === "refs/heads/main" &&
    ["schedule", "workflow_dispatch", "workflow_run"].includes(env.GITHUB_EVENT_NAME) &&
    env.PIZZAOS_RELEASE_MONITOR_AUTH?.length >= 40 && env.GH_TOKEN);
  const read = async path => {
    const response = await request("https://api.github.com/repos/" + repository + "/" + path, {
      headers: { authorization: "Bearer " + env.GH_TOKEN }, redirect: "error", signal: AbortSignal.timeout(15000)
    });
    requireValid(response.ok);
    return response.json();
  };
  const report = await observe(readProvider(env, request), read, request, Date.now(), env.VERCEL_BYPASS_PRODUCTION_API, publicProduction(env));
  const response = await request("https://api.pilot.pizzaos.app/v1/internal/releases/monitor", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(60000),
    headers: { authorization: "Bearer " + env.PIZZAOS_RELEASE_MONITOR_AUTH, "content-type": "application/json" },
    body: JSON.stringify(report)
  });
  requireValid(response.status === 200 && (await response.json()).ok === true);
  console.log("Controllo registrato. Avvisi rilevati dal workflow: " + report.warnings.length);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await monitor(process.env); }
  catch {
    console.error("Monitoraggio non confermato. Verificare la data dell'ultima osservazione nel pannello.");
    process.exitCode = 1;
  }
}
