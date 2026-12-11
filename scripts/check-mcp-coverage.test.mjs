import assert from "node:assert/strict";
import { test } from "node:test";
import { changeDigest, isProductChange, uncoveredChanges, validateDecisions } from "./check-mcp-coverage.mjs";

const path = "services/checkout-api/src/ordering-service.ts";
const digest = changeDigest("updated");
const change = { path, digest };
const decision = {
  feature: "Configurazione sede", coverage: "exposed", tools: ["store_create"],
  reason: "Il tool usa il contratto di creazione del pannello.", changes: [change],
};
const document = { schemaVersion: 1, decisions: [decision] };

test("intercetta anche percorsi di prodotto nuovi e distingue test e documentazione", () => {
  for (const product of [path, "apps/admin/app/nuova/route.ts", "packages/domain/src/new.ts", "services/checkout-api/package.json"]) {
    assert.equal(isProductChange(product), true, product);
  }
  for (const support of ["services/checkout-api/src/activity.contract.test.ts", "apps/client/src/test/helper.ts", "apps/admin/src/features/README.md"]) {
    assert.equal(isProductChange(support), false, support);
  }
});

test("richiede una decisione sulla versione effettiva di ogni modifica", () => {
  assert.deepEqual(uncoveredChanges([change], validateDecisions("test", document)), []);
  const revised = { path, digest: changeDigest("revised") };
  assert.deepEqual(uncoveredChanges([revised], [decision]), [revised]);
  const removed = { path, digest: "deleted" };
  assert.deepEqual(uncoveredChanges([removed], [decision]), [removed]);
  assert.equal(changeDigest("a\r\nb"), changeDigest("a\nb"));
});

test("una decisione dichiarata deve citare tool esistenti, caso o motivazione", () => {
  for (const invalid of [{ tools: ["missing"] }, { coverage: "deferred" }, { reason: "" }, { changes: [{ path }] }]) {
    assert.throws(() => validateDecisions("test", { ...document, decisions: [{ ...decision, ...invalid }] }), /dichiarare/);
  }
  assert.equal(validateDecisions("test", { ...document, decisions: [{ ...decision, coverage: "panel", tools: [] }] }).length, 1);
  const nextRoute = { path: "apps/admin/app/oauth/mcp/[...path]/route.ts", digest };
  assert.equal(validateDecisions("test", { ...document, decisions: [{ ...decision, changes: [nextRoute] }] }).length, 1);
  assert.equal(validateDecisions("test", { ...document, decisions: [{ ...decision, tools: ["prepare_cart"] }] }).length, 1);
});
