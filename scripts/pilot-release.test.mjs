import assert from "node:assert/strict";
import { test } from "node:test";
import { publishRelease, stageRelease } from "./pilot-release.mjs";

const sha = "a".repeat(40);
const otherSha = "b".repeat(40);
const teamId = "team_M14VXbjls2dn0dVDy6y7VSZK";
const projects = [
  { name: "pizzaos-api", id: "prj_01XINfSPgNT78cwfwq34z62SyDbg", directory: "services/checkout-api" },
  { name: "pizzaos-admin", id: "prj_KzbNoKFKlPO2c8VhzHi5pfDCxDuO", directory: "apps/admin" },
  { name: "pizzaos-client", id: "prj_0qkFSagSHGAOMNrtRIRdRlQb1GmE", directory: "apps/client" },
  { name: "pizzaos-landing", id: "prj_yyR1GmNDbfdtbR6ssqOgqUB15Te8", directory: "apps/landing" }
];
function deployment(project, index) {
  return {
    id: `dpl_release_${index}`, url: `https://${project.name}-release.vercel.app`,
    projectId: project.id, teamId, sha, target: "production", ready: true
  };
}
function manifest() { return { sha, deployments: projects.map(deployment) }; }
function fixture(overrides = {}) {
  const events = [];
  const deployments = projects.map(deployment);
  const ports = {
    async currentSha() { events.push(["currentSha"]); return sha; },
    async stage(project, candidateSha) {
      events.push(["stage", project.name, candidateSha]);
      assert.deepEqual(project, projects.find(known => known.id === project.id));
      return structuredClone(deployments.find(value => value.projectId === project.id));
    },
    async inspect(id) { events.push(["inspect", id]); return structuredClone(deployments.find(value => value.id === id)); },
    async verifySchema() { events.push(["schema"]); },
    async promote(value) { events.push(["promote", value.projectId]); },
    ...overrides
  };
  return { ports, events, deployments };
}
const promotions = events => events.filter(event => event[0] === "promote");

test("prepara esattamente i quattro progetti autorizzati della stessa SHA senza promuovere", async () => {
  const { ports, events } = fixture();
  const result = await stageRelease(sha, ports);
  assert.equal(result.sha, sha);
  assert.deepEqual(new Set(result.deployments.map(value => value.projectId)), new Set(projects.map(value => value.id)));
  assert.equal(result.deployments.length, 4);
  assert.ok(result.deployments.every(value => value.sha === sha && value.teamId === teamId && value.target === "production" && value.ready));
  assert.equal(events.filter(event => event[0] === "stage").length, 4);
  assert.deepEqual(promotions(events), []);
});

test("blocca il cambio del profilo domini tra staging e promozione", async () => {
  for (const [source, target] of [["enabled", "dedicated"], ["dedicated", "original"]]) {
    const { ports, events } = fixture({ pilotAliases: source });
    const candidate = await stageRelease(sha, ports);
    assert.equal(candidate.pilotAliases, source);
    ports.pilotAliases = target;
    await assert.rejects(() => publishRelease(candidate, ports));
    assert.deepEqual(promotions(events), []);
  }
});

for (const value of ["", "abc", "g".repeat(40), "a".repeat(39), "a".repeat(41), null, undefined]) {
  test(`rifiuta SHA di staging non valida (${String(value)}) prima dei deploy`, async () => {
    const { ports, events } = fixture();
    await assert.rejects(() => stageRelease(value, ports));
    assert.equal(events.filter(event => event[0] === "stage").length, 0);
    assert.deepEqual(promotions(events), []);
  });
}
test("non prepara deployment per una SHA che non è più HEAD di main", async () => {
  const { ports, events } = fixture({ currentSha: async () => otherSha });
  await assert.rejects(() => stageRelease(sha, ports));
  assert.equal(events.filter(event => event[0] === "stage").length, 0);
  assert.deepEqual(promotions(events), []);
});
test("un errore di staging non produce un manifest autorizzabile e non ritenta né promuove", async () => {
  let attempts = 0;
  const { ports, events } = fixture({ stage: async () => { attempts++; throw new Error("Staging non disponibile."); } });
  await assert.rejects(() => stageRelease(sha, ports));
  assert.equal(attempts, 1);
  assert.deepEqual(promotions(events), []);
});

const malformedDeployments = [
  ["ID assente", value => ({ ...value, id: "" })],
  ["progetto diverso", value => ({ ...value, projectId: "prj_unexpected" })],
  ["team diverso", value => ({ ...value, teamId: "team_unexpected" })],
  ["SHA diversa", value => ({ ...value, sha: otherSha })],
  ["SHA assente", value => ({ ...value, sha: undefined })],
  ["target preview", value => ({ ...value, target: "preview" })],
  ["target assente", value => ({ ...value, target: null })],
  ["stato non pronto", value => ({ ...value, ready: false })],
  ["stato malformato", value => ({ ...value, ready: "READY" })],
  ["URL HTTP", value => ({ ...value, url: value.url.replace("https:", "http:") })],
  ["URL esterno", value => ({ ...value, url: "https://attacker.example" })],
  ["URL con suffisso ingannevole", value => ({ ...value, url: "https://pizzaos.vercel.app.attacker.example" })],
  ["URL con credenziali", value => ({ ...value, url: "https://user:fixture-secret@pizzaos.vercel.app" })],
  ["URL con query", value => ({ ...value, url: `${value.url}?secret=fixture-secret` })],
  ["URL con fragment", value => ({ ...value, url: `${value.url}#fixture-secret` })],
  ["URL con path", value => ({ ...value, url: `${value.url}/unexpected` })],
  ["URL malformato", value => ({ ...value, url: "not-a-url" })],
  ["deployment nullo", () => null]
];
for (const [label, change] of malformedDeployments) {
  test(`rifiuta staging con ${label}`, async () => {
    const { ports, events, deployments } = fixture();
    ports.stage = async project => change(structuredClone(deployments.find(value => value.projectId === project.id)));
    await assert.rejects(() => stageRelease(sha, ports));
    assert.deepEqual(promotions(events), []);
  });
}

test("pubblica soltanto dopo tutte le riletture e la verifica schema, nell'ordine API/admin/client/landing", async () => {
  const { ports, events } = fixture();
  const candidate = manifest();
  candidate.deployments.reverse();
  assert.equal(await publishRelease(candidate, ports), undefined);
  assert.deepEqual(promotions(events).map(event => event[1]), projects.map(project => project.id));
  const firstPromotion = events.findIndex(event => event[0] === "promote");
  const before = events.slice(0, firstPromotion);
  assert.deepEqual(new Set(before.filter(event => event[0] === "inspect").map(event => event[1])), new Set(candidate.deployments.map(value => value.id)));
  assert.ok(before.some(event => event[0] === "schema"));
  assert.ok(before.some(event => event[0] === "currentSha"));
});

const malformedManifests = [
  ["manifest nullo", () => null],
  ["SHA non valida", value => ({ ...value, sha: "invalid" })],
  ["array deployment assente", value => ({ ...value, deployments: undefined })],
  ["array deployment nullo", value => ({ ...value, deployments: null })],
  ["deployment mancante", value => ({ ...value, deployments: value.deployments.slice(0, 3) })],
  ["deployment aggiuntivo", value => ({ ...value, deployments: [...value.deployments, deployment({ id: "extra", name: "extra" }, 4)] })],
  ["progetto duplicato", value => ({ ...value, deployments: [value.deployments[0], { ...value.deployments[0], id: "dpl_duplicate" }, ...value.deployments.slice(2)] })],
  ["ID duplicato", value => ({ ...value, deployments: value.deployments.map((entry, index) => ({ ...entry, id: index === 1 ? value.deployments[0].id : entry.id })) })]
];
for (const [label, change] of malformedManifests) {
  test(`rifiuta ${label} senza pubblicare`, async () => {
    const { ports, events } = fixture();
    await assert.rejects(() => publishRelease(change(manifest()), ports));
    assert.deepEqual(promotions(events), []);
  });
}
for (const [label, change] of malformedDeployments) {
  test(`rifiuta manifest con ${label} senza pubblicare`, async () => {
    const { ports, events } = fixture();
    const candidate = manifest();
    candidate.deployments[1] = change(candidate.deployments[1]);
    await assert.rejects(() => publishRelease(candidate, ports));
    assert.deepEqual(promotions(events), []);
  });
}

for (const [label, change] of [
  ...malformedDeployments,
  ["ID cambiato", value => ({ ...value, id: "dpl_different" })],
  ["URL valido ma cambiato", value => ({ ...value, url: "https://other-candidate.vercel.app" })],
  ["progetto autorizzato diverso", value => ({ ...value, projectId: projects[1].id })]
]) {
  test(`rilettura con ${label} impedisce tutte le promozioni`, async () => {
    const { ports, events, deployments } = fixture();
    ports.inspect = async id => change(structuredClone(deployments.find(value => value.id === id)));
    await assert.rejects(() => publishRelease(manifest(), ports));
    assert.deepEqual(promotions(events), []);
  });
}
test("un errore di rilettura ferma la pubblicazione senza retry", async () => {
  let attempts = 0;
  const { ports, events } = fixture({ inspect: async () => { attempts++; throw new Error("Lettura non disponibile."); } });
  await assert.rejects(() => publishRelease(manifest(), ports));
  assert.equal(attempts, 1);
  assert.deepEqual(promotions(events), []);
});
test("schema non pronto impedisce tutte le promozioni", async () => {
  const { ports, events } = fixture({ verifySchema: async () => { throw new Error("Schema incompleto."); } });
  await assert.rejects(() => publishRelease(manifest(), ports));
  assert.deepEqual(promotions(events), []);
});
test("main avanzato impedisce la pubblicazione della candidata precedente", async () => {
  const { ports, events } = fixture({ currentSha: async () => otherSha });
  await assert.rejects(() => publishRelease(manifest(), ports));
  assert.deepEqual(promotions(events), []);
});
test("HEAD malformato non autorizza la pubblicazione", async () => {
  const { ports, events } = fixture({ currentSha: async () => null });
  await assert.rejects(() => publishRelease(manifest(), ports));
  assert.deepEqual(promotions(events), []);
});

for (const [label, failure] of [
  ["fallimento certo", new Error("Promozione rifiutata.")],
  ["risposta incerta dopo un possibile commit", new Error("Risposta persa dopo l'assegnazione.")]
]) {
  test(`la promozione con ${label} ferma i progetti restanti senza retry`, async () => {
    const { ports, events } = fixture();
    ports.promote = async value => {
      events.push(["promote", value.projectId]);
      if (value.projectId === projects[1].id) throw failure;
    };
    await assert.rejects(() => publishRelease(manifest(), ports));
    assert.deepEqual(promotions(events).map(event => event[1]), projects.slice(0, 2).map(project => project.id));
  });
}
test("errori di staging non divulgano messaggi arbitrari dei port", async () => {
  const { ports } = fixture({ stage: async () => { throw new Error("fixture-vercel-token-do-not-log"); } });
  await assert.rejects(() => stageRelease(sha, ports), error => error instanceof Error && !error.message.includes("fixture-vercel-token-do-not-log"));
});
test("errori di pubblicazione non divulgano messaggi arbitrari dei port", async () => {
  const { ports } = fixture({ verifySchema: async () => { throw new Error("postgresql://owner:fixture-password@database/pizzaos"); } });
  await assert.rejects(() => publishRelease(manifest(), ports), error => error instanceof Error && !error.message.includes("fixture-password"));
});
