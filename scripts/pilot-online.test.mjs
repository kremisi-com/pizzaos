import { test } from "node:test";
import assert from "node:assert/strict";
import { pilotProjects, pilotTeam } from "./pilot-release.mjs";
import { monitoredPublish, smoke } from "./pilot-online.mjs";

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
  assert.equal(Object.keys(f.records.dopo).length, 9);
  assert.equal(f.records.dopo["rider.pizzaos.app"], "dpl_new1");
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
  assert.equal(f.calls.length, 4);
  assert.equal(f.records.verificata, undefined);
});

test("contenuto inerte e commenti non convalidano la pagina di errore", async () => {
  const failures = await smoke((url, opts) => url.includes("admin.")
    ? new Response("<title>PizzaOS Admin</title><body>Errore<!--Accesso ristorante--><script>Accesso ristorante</script><div hidden>Accesso ristorante</div></body>",
      { headers: { "content-type": "text/html" } }) : request(url, opts));
  assert.deepEqual(failures, ["admin.pizzaos.app"]);
});
