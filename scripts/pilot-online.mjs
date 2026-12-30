import { pilotProjects, pilotTeam, publishRelease } from "./pilot-release.mjs";

const sites = [
  ["pizzaos-api", "api.pizzaos.app", "/health"],
  ["pizzaos-admin", "admin.pizzaos.app", "/", "<title>PizzaOS Admin</title>", "Accesso ristorante"],
  ["pizzaos-admin", "rider.pizzaos.app", "/", "<title>PizzaOS Rider</title>", "Accesso rider"],
  ["pizzaos-client", "client.pizzaos.app", "/", "<title>PizzaOS Client</title>", "Carrello"],
  ["pizzaos-landing", "www.pizzaos.app", "/", "<title>PizzaOS |", "Apri la demo"]
];

const aliases = sites.map(([project, host, ...rest]) => [
  project, host === "www.pizzaos.app" ? "pilot.pizzaos.app" : host.replace(".pizzaos.app", ".pilot.pizzaos.app"), ...rest
]);
const includeAliases = process.env.PIZZAOS_PILOT_ALIASES === "enabled";

export async function smoke(request = fetch, checkAliases = includeAliases) {
  const { parse } = await import("parse5");
  const failures = [];
  const targets = checkAliases ? [...sites, ...aliases] : sites;
  await Promise.all(targets.map(async ([, host, path, title, marker]) => {
    try {
      const response = await request("https://" + host + path, {
        redirect: "error", signal: AbortSignal.timeout(15000), cache: "no-store", credentials: "omit"
      });
      const type = response.headers.get("content-type") ?? "";
      const valid = response.status === 200 && (title
        ? type.startsWith("text/html") && validPage(parse, await response.text(), title, marker)
        : type.startsWith("application/json") && (await response.json()).status === "ok");
      if (!valid) failures.push(host);
    } catch { failures.push(host); }
  }));
  return failures.sort();
}

function visibleText(node) {
  if (node.nodeName === "#text") return node.value;
  if (["style", "script", "template", "noscript"].includes(node.nodeName)
    || node.attrs?.some(attr => attr.name === "hidden")) return "";
  return (node.childNodes ?? []).map(visibleText).join("");
}

function findTitle(node) {
  if (node.tagName === "title" && node.namespaceURI === "http://www.w3.org/1999/xhtml") return node;
  for (const child of node.childNodes ?? []) {
    const title = findTitle(child);
    if (title) return title;
  }
}

function validPage(parse, html, title, marker) {
  const root = parse(html).childNodes.find(node => node.tagName === "html");
  const body = root?.childNodes.find(node => node.tagName === "body");
  const heading = findTitle(root); // Next can stream metadata after the body starts.
  return heading && body && ("<title>" + visibleText(heading) + "</title>").startsWith(title)
    && visibleText(body).includes(marker) && !html.includes('id="__next_error__"');
}

const bindings = pilotProjects.flatMap(project => [
  [project.name, project],
  ...sites.filter(([name]) => name === project.name).map(([, host]) => [host, project])
]);

const aliasBindings = aliases.map(([name, host]) => [host, pilotProjects.find(project => project.name === name)]);

export async function snapshot(get, checkAliases = includeAliases) {
  const keys = checkAliases ? [...bindings, ...aliasBindings] : bindings;
  return Object.fromEntries(await Promise.all(keys.map(async ([key, project]) => {
    try {
      const target = key === project.name;
      const data = await get(target ? "/v9/projects/" + project.id : "/v4/aliases/" + key);
      const valid = target
        ? data.id === project.id && data.accountId === pilotTeam && data.rootDirectory === project.directory
        : data.alias === key && data.projectId === project.id && !data.redirect;
      const id = target ? data.targets?.production?.id : data.deploymentId;
      if (valid && typeof id === "string" && /^dpl_[a-zA-Z0-9]+$/.test(id)) return [key, id];
    } catch { /* Continue reading all other bindings after an uncertain result. */ }
    return [key, null];
  })));
}

function matches(state, expected, checkAliases = includeAliases) {
  const keys = checkAliases ? [...bindings, ...aliasBindings] : bindings;
  return keys.every(([key, project]) => state[key] && state[key] === expected[project.name]);
}

// Source is the immutable artifact of the exact successful Actions run/attempt.
export function readLedger(text, sha, release) {
  const rows = text.trim().split("\n").map(line => JSON.parse(line));
  const last = rows.at(-1);
  const after = rows.findLast(row => row.phase === "dopo")?.values;
  // Ledgers produced before the five new aliases were bound have only the original entries.
  if (last?.phase !== "verificata" || last.values.sha !== sha || !after ||
    !matches(after, after, aliasBindings.some(([host]) => Object.hasOwn(after, host))))
    throw new Error("Registro di rilascio incompleto.");
  // Pre-selective releases recorded all nine IDs with a single SHA and attempt.
  const deployments = last.values.deployments ?? pilotProjects.map(p => ({
    projectId: p.id, id: after[p.name], sha, release
  }));
  if (deployments.length !== pilotProjects.length || !deployments.some(d => d.sha === sha && d.release === release) ||
    !pilotProjects.every(p => deployments.some(d => d.projectId === p.id && d.id === after[p.name]
      && /^dpl_[a-zA-Z0-9]+$/.test(d.id) && /^[a-f0-9]{40}$/.test(d.sha) && /^\d+-\d+$/.test(d.release))))
    throw new Error("Registro di rilascio non valido.");
  return { sha, deployments };
}

// Recovery must explicitly identify a reconciled baseline, destination and expiry.
// It cannot authorize scoped deployments, partial releases or a changed main.
export function recoveryLedger(raw, event, scope, head, now = Date.now()) {
  const { candidate, expires, sha, release, after, deployments } = JSON.parse(raw);
  if (event !== "workflow_dispatch" || scope !== "full" || head !== candidate ||
    !Number.isSafeInteger(expires) || expires <= now || expires > now + 3600000 ||
    !Array.isArray(deployments) || !deployments.every(d => d.sha === sha && d.release === release))
    throw new Error("Recupero non autorizzato.");
  return readLedger(JSON.stringify({ phase: "dopo", values: after }) + "\n" +
    JSON.stringify({ phase: "verificata", values: { sha, deployments } }), sha, release);
}

export async function verifyBaseline(ports) {
  const before = await snapshot(ports.get);
  await ports.record("prima", before);
  if (!matches(before, before)) throw new Error("Riconciliare i domini prima di pubblicare.");
  const baseline = await Promise.all(pilotProjects.map(project => ports.inspect(before[project.name])));
  const previous = ports.previous?.sha ?? baseline[0].sha;
  if (!/^[a-f0-9]{40}$/.test(previous) || !baseline.every((d, i) => {
    const project = pilotProjects[i];
    const expected = ports.previous?.deployments.find(item => item.projectId === project.id);
    return d.id === before[project.name] && d.teamId === pilotTeam && d.projectId === project.id &&
      d.ready && d.target === "production" && /^[a-f0-9]{40}$/.test(d.sha) &&
      (ports.previous ? expected && expected.id === d.id && expected.sha === d.sha && expected.release === d.release
        : d.release === baseline[0].release && d.sha === previous);
  })) throw new Error("Versione precedente incoerente.");
  if (ports.plan) {
    if (ports.plan.base !== previous) throw new Error("Base non verificata.");
    for (const [i, project] of pilotProjects.entries()) {
      if (project.directory === "apps/" + ports.plan.app) continue;
      const saved = ports.plan.reuse[project.name];
      if (saved && saved.id !== baseline[i].id) throw new Error("Deployment cambiato.");
      ports.plan.reuse[project.name] = baseline[i];
    }
  }
  await ports.record("precedente", { sha: previous,
    deployments: baseline.map(({ projectId, id, sha, release }) => ({ projectId, id, sha, release })) });
  return before;
}

export async function monitoredPublish(manifest, ports) {
  const candidate = Object.fromEntries(pilotProjects.map(project =>
    [project.name, manifest.deployments.find(d => d.projectId === project.id)?.id]));
  await ports.record("candidata", candidate);
  await verifyBaseline(ports);
  try {
    await publishRelease(manifest, ports);
    await ports.verifySchema();
    const failures = await smoke(ports.request);
    await ports.record("dominiNonDisponibili", failures);
    if (failures.length) throw new Error("Smoke fallito.");
  } finally {
    const after = await snapshot(ports.get);
    await ports.record("dopo", after);
    if (!matches(after, candidate)) throw new Error("Pubblicazione incompleta.");
  }
  if (await ports.currentSha() !== manifest.sha) throw new Error("Main avanzato durante la promozione.");
  await ports.record("verificata", { sha: manifest.sha,
    deployments: manifest.deployments.map(({ projectId, id, sha, release }) => ({ projectId, id, sha, release })) });
}

if (import.meta.main) {
  const failed = await smoke();
  console.log("Domini non disponibili:", failed);
  if (failed.length) process.exitCode = 1;
}
