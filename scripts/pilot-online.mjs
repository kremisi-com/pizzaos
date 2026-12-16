import { parse } from "parse5";
import { pilotProjects, pilotTeam, publishRelease } from "./pilot-release.mjs";

const sites = [
  ["pizzaos-api", "api.pizzaos.app", "/health"],
  ["pizzaos-admin", "admin.pizzaos.app", "/", "<title>PizzaOS Admin</title>", "Accesso ristorante"],
  ["pizzaos-admin", "rider.pizzaos.app", "/", "<title>PizzaOS Rider</title>", "Accesso rider"],
  ["pizzaos-client", "client.pizzaos.app", "/", "<title>PizzaOS Client</title>", "Carrello"],
  ["pizzaos-landing", "www.pizzaos.app", "/", "<title>PizzaOS |", "Apri la demo"]
];

export async function smoke(request = fetch) {
  const failures = [];
  await Promise.all(sites.map(async ([, host, path, title, marker]) => {
    try {
      const response = await request("https://" + host + path, {
        redirect: "error", signal: AbortSignal.timeout(15000), cache: "no-store", credentials: "omit"
      });
      const type = response.headers.get("content-type") ?? "";
      const valid = response.status === 200 && (title
        ? type.startsWith("text/html") && validPage(await response.text(), title, marker)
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

function validPage(html, title, marker) {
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

export async function snapshot(get) {
  return Object.fromEntries(await Promise.all(bindings.map(async ([key, project]) => {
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

function matches(state, expected) {
  return bindings.every(([key, project]) => state[key] && state[key] === expected[project.name]);
}

export async function verifyBaseline(ports) {
  const before = await snapshot(ports.get);
  await ports.record("prima", before);
  if (!matches(before, before)) throw new Error("Riconciliare i domini prima di pubblicare.");
  const baseline = await Promise.all(pilotProjects.map(project => ports.inspect(before[project.name])));
  const previous = baseline[0].sha;
  if (!/^[a-f0-9]{40}$/.test(previous) || !baseline.every((d, i) =>
    d.id === before[pilotProjects[i].name] && d.teamId === pilotTeam && d.projectId === pilotProjects[i].id &&
    d.release === baseline[0].release && d.ready && d.target === "production" && d.sha === previous)) throw new Error("Versione precedente incoerente.");
  await ports.record("precedente", { sha: previous });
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
  await ports.record("verificata", { sha: manifest.sha });
}

if (import.meta.main) {
  const failed = await smoke();
  console.log("Domini non disponibili:", failed);
  if (failed.length) process.exitCode = 1;
}
