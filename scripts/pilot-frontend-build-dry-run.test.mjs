import assert from "node:assert/strict";
import { test } from "node:test";
import { activeRevision, classifyFrontend, readWorkspaces } from "./pilot-frontend-build-dry-run.mjs";
import { pilotProjects, pilotTeam } from "./pilot-release.mjs";

const [admin, client, landing] = pilotProjects.filter(project => project.directory.startsWith("apps/"));
const workspaces = readWorkspaces();
const skips = (project, files, graph = workspaces) => classifyFrontend(project, files, graph).startsWith("salterebbe");

test("documentazione e collaudi esterni alle app consentono di saltare tutte le build frontend", () => {
  const files = [".agents/skills/pizzaos-import-pizzeria/SKILL.md", "apps/admin/README.md", "tests/e2e/cart.spec.ts"];
  for (const project of [admin, client, landing]) assert.ok(skips(project, files));
});

test("una modifica del Client conserva solo la sua build frontend", () => {
  const files = ["apps/client/src/features/cart/index.ts"];
  assert.ok(skips(admin, files));
  assert.match(classifyFrontend(client, files, workspaces), /modifica al frontend.*apps\/client\//);
  assert.ok(skips(landing, files));
});

test("una modifica OAuth del backend consente di saltare tutte le build frontend", () => {
  for (const project of [admin, client, landing]) assert.ok(skips(project, ["services/checkout-api/src/mcp/oauth.ts"]));
});

test("una modifica di un package condiviso conserva le build delle app che lo usano", () => {
  const files = ["packages/realtime/src/index.ts"];
  assert.ok(!skips(admin, files));
  assert.ok(!skips(client, files));
  assert.ok(skips(landing, files));
});

test("le dipendenze interne transitive conservano la build", () => {
  const graph = new Map([
    ["@pizzaos/client", { directory: "apps/client", dependencies: new Set(["@pizzaos/ui"]) }],
    ["@pizzaos/ui", { directory: "packages/ui", dependencies: new Set(["@pizzaos/brand"]) }],
    ["@pizzaos/brand", { directory: "packages/brand", dependencies: new Set() }]
  ]);
  assert.match(classifyFrontend(client, ["packages/brand/src/index.ts"], graph), /dipendenza.*packages\/brand\//);
  graph.delete("@pizzaos/brand");
  assert.throws(() => classifyFrontend(client, [], graph), /Dipendenza interna non risolta/);
});

test("lockfile, percorsi ignoti e migrazioni conservano tutte le build", () => {
  for (const project of [admin, client, landing]) {
    for (const file of ["pnpm-lock.yaml", "pnpm-workspace.yaml", "packages/removed/src/index.ts"]) {
      assert.match(classifyFrontend(project, [file], workspaces), /modifica globale/);
    }
    for (const file of ["services/checkout-api/src/schema.sql", "services/checkout-api/src/jobs/schema.sql",
      "services/checkout-api/src/database-schema/contract.ts", "services/checkout-api/src/prepare-database-release.ts"]) {
      assert.match(classifyFrontend(project, [file], workspaces), /schema o migrazione/);
    }
  }
});

test("il confronto usa il target Production attivo e scarta deployment non verificabili", async () => {
  const sha = "a".repeat(40);
  const binding = { id: client.id, accountId: pilotTeam, rootDirectory: client.directory,
    targets: { production: { id: "dpl_active" } }, latestDeployments: [{ id: "dpl_staged" }] };
  const deployment = { id: "dpl_active", projectId: client.id, ownerId: pilotTeam, target: "production",
    readyState: "READY", meta: { githubCommitSha: sha } };
  const get = async path => path === `/v9/projects/${client.id}` ? binding : { ...deployment, id: path.split("/").at(-1) };

  assert.equal(await activeRevision(client, get), sha);
  for (const overrides of [{ projectId: admin.id }, { readyState: "ERROR" }, { target: "preview" }, { meta: {} }]) {
    await assert.rejects(activeRevision(client, async path => path.startsWith("/v9/") ? binding : { ...deployment, ...overrides }), /non verificabile/);
  }
});
