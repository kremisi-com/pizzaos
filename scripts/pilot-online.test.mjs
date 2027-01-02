import { test } from "node:test";
import assert from "node:assert/strict";
import { pilotProjects, pilotTeam } from "./pilot-release.mjs";
import { stageRelease } from "./pilot-release.mjs";
// The original ledger fixtures describe the phase before the five aliases are attached.
delete process.env.PIZZAOS_PILOT_ALIASES;
const { monitoredPublish, verifyBaseline, smoke, readLedger, recoveryLedger, snapshot } = await import("./pilot-online.mjs");
process.env.PIZZAOS_PILOT_ALIASES = "dedicated";
const dedicated = await import("./pilot-online.mjs?dedicated");
delete process.env.PIZZAOS_PILOT_ALIASES;

const sha = "a".repeat(40);
const manifest = { sha, deployments: pilotProjects.map((p, i) => ({
  id: "dpl_new" + i, teamId: pilotTeam, projectId: p.id, ready: true, target: "production",
  url: "https://candidate" + i + ".vercel.app", sha
})) };
const hosts = ["api", "admin", "client", "www"];
const pages = {
  admin: "<title>PizzaOS Admin</title>Accesso <!-- -->ristorante",
  rider: "<title>PizzaOS Rider</title>Accesso rider",
  client: "<title>PizzaOS Client</title>Carrello",
  www: "<body>Apri la demo<title>PizzaOS | home</title></body>"
};
function request(url, options) {
  assert.equal(options.redirect, "error");
  assert.equal(options.credentials, "omit");
  if (url === "https://api.pizzaos.app/health") return Response.json({ status: "ok" });
  return new Response(pages[new URL(url).hostname.split(".")[0]], { headers: { "content-type": "text/html" } });
}

function fixture() {
  const ids = pilotProjects.map((_, i) => "dpl_old" + i);
  const records = {};
  const calls = [];
  const ports = {
    request, currentSha: async () => sha, verifySchema: async () => {},
    async record(key, value) { records[key] = value; },
    async get(path) {
      const key = path.split("/").at(-1);
      const idx = pilotProjects.findIndex(p => p.id === key);
      if (idx >= 0) return { id: key, accountId: pilotTeam, rootDirectory: pilotProjects[idx].directory,
        targets: { production: { id: ids[idx] } } };
      const i = key.startsWith("rider.") ? 1 : hosts.indexOf(key.split(".")[0]);
      return { alias: key, projectId: pilotProjects[i].id, deploymentId: ids[i] };
    },
    async inspect(id) {
      const d = manifest.deployments[Number(id.at(-1))];
      return id === d.id ? d : { ...d, id, sha: "b".repeat(40) };
    },
    async promote(d) { calls.push(d.id); ids[Number(d.id.at(-1))] = d.id; }
  };
  return { calls, ports, records, run: () => monitoredPublish(manifest, ports) };
}

test("quattro target, cinque domini e schema confermati", async () => {
  const f = fixture();
  await f.run();
  assert.equal(f.records.verificata.sha, sha);
  assert.equal(f.records.precedente.deployments[0].id, "dpl_old0");
  assert.equal(f.records.precedente.deployments[0].sha, "b".repeat(40));
  assert.equal(Object.keys(f.records.dopo).length, 9);
  assert.equal(f.records.dopo["rider.pizzaos.app"], "dpl_new1");
});

test("i dieci ingressi corrispondono ai quattro progetti e il registro rifiuta divergenze", async () => {
  const f = fixture();
  await f.run();
  const after = await snapshot(async path => {
    const binding = await f.ports.get(path.replace("/pilot.", "/www.").replace(".pilot.", "."));
    return binding.alias ? { ...binding, alias: path.split("/").at(-1) } : binding;
  }, "enabled");
  assert.equal(Object.keys(after).length, 14);
  assert.equal(after["rider.pilot.pizzaos.app"], "dpl_new1");
  assert.equal(after["pilot.pizzaos.app"], "dpl_new3");
  const deployments = f.records.verificata.deployments.map(item => ({ ...item, release: "1-1" }));
  const read = () => readLedger(JSON.stringify({ phase: "dopo", values: after }) + "\n" +
    JSON.stringify({ phase: "verificata", values: { sha, deployments } }), sha, "1-1");
  assert.equal(read().sha, sha);
  after["client.pilot.pizzaos.app"] = "dpl_new1";
  assert.throws(read);
});

function dedicatedFixture() {
  const { calls, ports, records } = fixture();
  const get = ports.get;
  const seen = [];
  ports.get = async path => {
    const alias = path.split("/").at(-1);
    if (path.startsWith("/v9/projects/")) return get(path);
    assert.ok(alias === "pilot.pizzaos.app" || alias.endsWith(".pilot.pizzaos.app"));
    const binding = await get(path.replace("/pilot.", "/www.").replace(".pilot.", ".").replace("/*.", "/client."));
    return { ...binding, alias };
  };
  ports.request = (url, opts) => {
    seen.push(new URL(url).hostname);
    return request(url.replace("://pilot.", "://www.").replace(".pilot.", "."), opts);
  };
  const candidate = { sha, deployments: manifest.deployments.map(d => ({ ...d, release: "1-1" })) };
  const inspect = ports.inspect;
  ports.inspect = async id => ({ ...await inspect(id), release: "1-1" });
  return { calls, ports, records, seen, run: () => dedicated.monitoredPublish(candidate, ports) };
}

test("dedicated richiede cinque ingressi tecnici e il wildcard del Client, senza interrogare Produzione", async () => {
  const f = dedicatedFixture();
  await f.run();
  assert.deepEqual(f.seen.sort(), ["admin.pilot.pizzaos.app", "api.pilot.pizzaos.app", "client.pilot.pizzaos.app",
    "pilot.pizzaos.app", "rider.pilot.pizzaos.app"]);
  const { dopo, verificata } = f.records;
  assert.equal(Object.keys(dopo).length, 10);
  assert.equal(dopo["*.pilot.pizzaos.app"], "dpl_new2");
  assert.equal(dopo["admin.pilot.pizzaos.app"], "dpl_new1");
  const read = () => readLedger(JSON.stringify({ phase: "dopo", values: dopo }) + "\n" +
    JSON.stringify({ phase: "verificata", values: verificata }), sha, "1-1");
  assert.equal(read().dedicated, true);
  const recovery = { after: dopo, ...verificata, release: "1-1", candidate: sha, expires: 2000 };
  assert.deepEqual(recoveryLedger(JSON.stringify(recovery), "workflow_dispatch", "full", sha, 1000), read());
  for (const key of ["*.pilot.pizzaos.app", ...f.seen]) {
    const id = dopo[key];
    delete dopo[key];
    assert.throws(read);
    dopo[key] = id;
  }
  delete verificata.pilotAliases;
  assert.throws(read);
});

test("dedicated blocca riuso di deployment del profilo precedente in entrambe le direzioni", async () => {
  for (const current of [true, false]) {
    const { ports, calls } = current ? dedicatedFixture() : fixture();
    ports.plan = { app: "admin", base: sha, reuse: {} };
    ports.previous = { dedicated: !current };
    await assert.rejects(() => (current ? dedicated.verifyBaseline : verifyBaseline)(ports), /rilascio completo/);
    assert.deepEqual(calls, []);
  }
});

test("dedicated rifiuta wildcard errato o mancante e host esatto coperto solo dal wildcard", async () => {
  for (const after of [false, true]) for (const key of ["*.pilot.pizzaos.app", "rider.pilot.pizzaos.app"]) {
    const f = dedicatedFixture();
    const get = f.ports.get;
    f.ports.get = async path => {
      if (path.endsWith("/" + key) && Boolean(f.calls.length) === after) {
        if (after) throw new Error("alias non leggibile");
        return { ...await get(path), projectId: pilotProjects[0].id };
      }
      return get(path);
    };
    await assert.rejects(f.run);
    assert.equal(f.calls.length, after ? 4 : 0);
    assert.equal(f.records[after ? "dopo" : "prima"][key], null);
    assert.equal(f.records.verificata, undefined);
  }
});

for (let index = 0; index < 4; index++) for (const committed of [false, true]) {
  test("interruzione su " + hosts[index] + " con commit " + committed, async () => {
    const f = fixture();
    const promote = f.ports.promote;
    f.ports.promote = async d => {
      if (d.id !== "dpl_new" + index) return promote(d);
      if (committed) await promote(d);
      throw new Error("risposta persa");
    };
    await assert.rejects(f.run);
    assert.equal(f.calls.length, index + Number(committed));
    assert.equal(f.records.dopo[hosts[index] + ".pizzaos.app"], (committed ? "dpl_new" : "dpl_old") + index);
    assert.equal(f.records.verificata, undefined);
  });
}

test("alias obsoleto o illeggibile dopo la promozione", async () => {
  for (const stale of [true, false]) {
    const f = fixture();
    const get = f.ports.get;
    f.ports.get = async path => {
      if (f.calls.length && path.includes("rider.")) {
        if (!stale) throw new Error("timeout");
        return { ...await get(path), deploymentId: "dpl_old1" };
      }
      return get(path);
    };
    await assert.rejects(f.run);
    assert.equal(f.records.verificata, undefined);
    assert.equal(f.records.dopo["rider.pizzaos.app"], stale ? "dpl_old1" : null);
  }
});

test("lettura iniziale incompleta blocca tutte le promozioni", async () => {
  const f = fixture();
  f.ports.get = async () => { throw new Error("timeout"); };
  await assert.rejects(f.run);
  assert.deepEqual(f.calls, []);
});

test("schema non confermato dopo la pubblicazione", async () => {
  const f = fixture();
  f.ports.verifySchema = async () => { if (f.calls.length) throw new Error("schema"); };
  await assert.rejects(f.run);
  assert.equal(f.records.verificata, undefined);
});

test("dopo l’attivazione verifica anche le cinque origini dirette del Pilot", async () => {
  const seen = [];
  const failures = await smoke((url, opts) => {
    const host = new URL(url).hostname;
    seen.push(host);
    if (host === "rider.pilot.pizzaos.app") return Response.redirect("https://rider.pizzaos.app");
    return request(url.replace("://pilot.", "://www.").replace(".pilot.", "."), opts);
  }, "enabled");
  assert.deepEqual(failures, ["rider.pilot.pizzaos.app"]);
  assert.equal(new Set(seen).size, 10);
});

test("errore 200, redirect, accesso errato e timeout", async () => {
  const failures = await smoke((url, opts) => {
    if (url.includes("admin.")) return request("https://rider.pizzaos.app/", opts);
    if (url.includes("client.")) return Response.redirect("https://example.com");
    if (url.includes("www.")) throw new Error("timeout");
    if (url.includes("api.")) return Response.json({ status: "error" });
    return request(url, opts);
  });
  assert.deepEqual(failures, ["admin", "api", "client", "www"].map(h => h + ".pizzaos.app"));
});

test("stesso SHA ma tentativi misti bloccano la pubblicazione", async () => {
  const f = fixture();
  const inspect = f.ports.inspect;
  f.ports.inspect = async id => ({ ...await inspect(id), release: id.endsWith("1") ? "1-1" : "1-2" });
  await assert.rejects(f.run);
  assert.deepEqual(f.calls, []);
});

test("main superato dopo la prima promozione non riceve la conferma", async () => {
  const f = fixture();
  f.ports.currentSha = async () => f.calls.length ? "b".repeat(40) : sha;
  await assert.rejects(f.run);
  assert.equal(f.calls.length, 1);
  assert.equal(f.records.verificata, undefined);
});

test("contenuto inerte e commenti non convalidano la pagina di errore", async () => {
  const failures = await smoke((url, opts) => url.includes("admin.")
    ? new Response("<title>PizzaOS Admin</title><body>Errore<!--Accesso ristorante--><script>Accesso ristorante</script><div hidden>Accesso ristorante</div></body>",
      { headers: { "content-type": "text/html" } }) : request(url, opts));
  assert.deepEqual(failures, ["admin.pizzaos.app"]);
});

for (const app of ["landing", "admin", "client"]) {
  test("promozione selettiva e successiva riconciliazione " + app, async () => {
    const { ports, calls } = fixture();
    const previous = { sha: "b".repeat(40), release: "10-1" };
    const plan = { app, base: previous.sha, reuse: {} };
    const inspect = ports.inspect;
    const project = pilotProjects.find(p => p.directory === "apps/" + app);
    const index = pilotProjects.indexOf(project);
    const after = Object.fromEntries(pilotProjects.flatMap((p, i) =>
      [[p.name, "dpl_old" + i], [hosts[i] + ".pizzaos.app", "dpl_old" + i]]));
    after["rider.pizzaos.app"] = after["pizzaos-admin"];
    const ledger = (values, ids) => JSON.stringify({ phase: "dopo", values: ids }) + "\n" +
      JSON.stringify({ phase: "verificata", values });
    const first = readLedger(ledger({ sha: previous.sha }, after), previous.sha, previous.release);
    assert.throws(() => readLedger("{}", previous.sha, previous.release));
    const recovery = JSON.stringify({ candidate: sha, expires: 2000, ...previous, after, deployments: first.deployments });
    assert.deepEqual(recoveryLedger(recovery, "workflow_dispatch", "full", sha, 1000), first);
    assert.throws(() => recoveryLedger(recovery, "push", "full", sha, 1000));
    assert.throws(() => recoveryLedger(recovery, "workflow_dispatch", app, sha, 1000));
    assert.throws(() => recoveryLedger(recovery, "workflow_dispatch", "full", sha, 2001));
    assert.throws(() => recoveryLedger(recovery, "workflow_dispatch", "full", previous.sha, 1000));
    ports.inspect = async id => ({ ...await inspect(id), release: id.startsWith("dpl_old") ? "10-1" : "11-1" });
    Object.assign(ports, { plan, previous: first, stage: async p => {
      assert.equal(p, project);
      return ports.inspect("dpl_new" + index);
    } });
    await verifyBaseline(ports);
    const next = await stageRelease(sha, ports);
    ports.release = "11-2";
    await assert.rejects(() => monitoredPublish(next, ports));
    assert.deepEqual(calls, []);
    ports.release = "11-1";
    const wrong = structuredClone(next);
    wrong.deployments[0].sha = sha;
    await assert.rejects(() => monitoredPublish(wrong, ports));
    assert.deepEqual(calls, []);
    await monitoredPublish(next, ports);
    assert.deepEqual(calls, ["dpl_new" + index]);
    after[project.name] = after[hosts[index] + ".pizzaos.app"] = "dpl_new" + index;
    after["rider.pizzaos.app"] = after["pizzaos-admin"];
    ports.previous = readLedger(ledger({ sha, deployments: next.deployments }, after), sha, "11-1");
    const mixed = JSON.stringify({ candidate: sha, expires: 2000, sha, release: "11-1", after, deployments: next.deployments });
    assert.throws(() => recoveryLedger(mixed, "workflow_dispatch", "full", sha, 1000));
    delete ports.plan;
    await verifyBaseline(ports);
    ports.previous.deployments[0].id = "dpl_other";
    await assert.rejects(() => verifyBaseline(ports));
  });
}
