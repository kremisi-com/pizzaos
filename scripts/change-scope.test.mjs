import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { classify, documentationOnly, scope } from "./change-scope.mjs";

const css = { mode: "100644", oldMode: "100644", status: "M",
  path: "apps/landing/src/features/showcase/showcase.css", before: " bottom: 80px;", source: " bottom: 18px;" };

test("solo il rilascio della PR #99 è superfluo, senza saltare i controlli in coda", () => {
  const base = "f3444ba01a56e263c5a49146acc4484dcd9b2fac";
  const head = "77199b9e88b9fc10411e79fa16121501154befab";
  assert.equal(documentationOnly(base, head), true);
  assert.equal(scope(base, head), "full");
  assert.equal(documentationOnly("65dabc63bc63fe415d1388fd8416483708950065", head), false);
  assert.equal(documentationOnly(head, head), false);
  assert.equal(documentationOnly(head, base), false);
});

test("il controllo documentale verifica percorsi e modalità oltre i primi 300 file", () => {
  const check = raw => documentationOnly("a".repeat(40), "b".repeat(40), () => raw);
  const changed = (path, mode = "100644") => ":100644 " + mode + " 12345 67890 M\0" + path + "\0";
  const docs = changed("docs/testing/strategy.md").repeat(301);
  assert.equal(check(docs + changed("apps/client/README.md")), true);
  for (const path of [css.path, "public/manual.md", "docs/new.sql", ".github/workflows/pilot-release.yml",
    ".agents/product-definition/mcp-coverage/guard.json", "docs/file.md\n.sql"])
    assert.equal(check(docs + changed(path)), false);
  for (const mode of ["120000", "100755", "160000"]) assert.equal(check(changed("README.md", mode)), false);
  assert.equal(check(""), false);
  assert.equal(check("bad"), false);
});
test("landing e priorità locali", () => {
  assert.equal(classify([css]), "landing");
  const priority = { ...css, path: css.path.replace("showcase.css", "comparison-priorities.json") };
  assert.equal(classify([{ ...priority, source: '[["f1"],[],[],[],[]]' }]), "landing");
  assert.equal(classify([{ ...priority, source: '[["f1"],["f1"],[],[],[]]' }]), "full");
});
test("differenze miste, sconosciute, pericolose o incerte", () => {
  for (const path of ["pnpm-lock.yaml", ".github/workflows/pilot-web.yml", "scripts/change-scope.mjs",
    "packages/domain/src/index.ts", "apps/client/src/features/checkout/checkout.module.css", "api.sql",
    "apps/landing/src/features/showcase/commercial.tsx"]) assert.equal(classify([css, { ...css, path }]), "full");
  for (const patch of [{ status: "D" }, { status: "A" }, { mode: "120000" }, { mode: "100755" },
    { source: "@import 'x';" }, { source: "background:url(x)" }, { source: "body * { pointer-events:none !important; }" }]) assert.equal(classify([{ ...css, ...patch }]), "full");
  assert.equal(scope("bad", "bad"), "full");
  assert.equal(classify([]), "full");
});
test("solo decorazioni demo isolate", () => {
  for (const app of ["admin", "client"]) {
    const demo = { ...css, path: "apps/" + app + "/src/composition/demo-banner.module.css", before: ".banner {\n  padding: 12px 12px;\n}", source: ".banner {\n  padding: 10px 12px;\n}" };
    assert.equal(classify([demo]), app);
    assert.equal(classify([{ ...demo, before: demo.before.replace(".banner", ".demoBody"),
      source: demo.source.replace(".banner", ".demoBody") }]), "full");
    assert.equal(classify([css, demo]), "full");
    assert.equal(classify([{ ...demo, source: "display: none;" }]), "full");
  }
});

test("il controllo aggregato richiede successi separati", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../.github/workflows/mcp-contract.yml", import.meta.url), "utf8");
  for (const name of ["changes", "web", "api", "dependencies"]) {
    assert.ok(source.split(/\r?\n/).some(line =>
      line.trim() === 'test "$' + '{{ needs.' + name + '.result }}" = success'));
  }
});

test("ammette solo valori di prova pertinenti, senza ridurre il numero di asserzioni", () => {
  const expected = { orders: ["Titolo A", "Titolo B", "Titolo C", "Titolo D"], delays: [1,2,3,4,5,6,7], bottom: 18, right: 18 };
  const entry = patch => ({ ...css, path: "tests/e2e/landing-expected.json", before: JSON.stringify(expected),
    source: JSON.stringify({ ...expected, ...patch }) });
  assert.equal(classify([css, entry({ bottom: 21 })]), "landing");
  for (const patch of [{ orders: [] }, { delays: [] }, { bottom: -1 }, { skip: true }])
    assert.equal(classify([css, entry(patch)]), "full");
});

test("il diff Git della PR #34 seleziona la landing, inclusa la decisione MCP", () => {
  const base = "1db40d80917d02f67a4515e1bb835e5024c7924f";
  const head = "1b1aadeafeed4e5a663adf74f034475f4dff7526";
  assert.equal(scope(base, head), "landing");
  assert.equal(scope(head, base), "full");
  const path = "apps/landing/src/features/showcase/showcase.tsx";
  const show = (rev, file) => execFileSync("git", ["show", rev + ":" + file], { encoding: "utf8" });
  const component = { ...css, path, before: show(base, path), source: show(head, path) };
  const manifest = ".agents/product-definition/mcp-coverage/landing-ai-entry.json";
  const record = { mode: "100644", oldMode: "000000", status: "A", path: manifest, source: show(head, manifest) };
  const update = source => {
    const data = JSON.parse(record.source);
    data.decisions[0].changes[0].digest = createHash("sha256").update(source).digest("hex");
    return classify([{ ...component, source }, { ...record, source: JSON.stringify(data) }]);
  };
  assert.equal(classify([component]), "full");
  assert.equal(classify([component, { ...record, source: "{}" }]), "full");
  assert.equal(classify([component, { ...record, source: record.source.replace("d6cf56a8", "00000000") }]), "full");
  assert.equal(update(component.source.replace("delay={40}", 'delay={140}')), "landing");
  for (const [from, to] of [
    ["delay={40}", "delay={fetch(url)}"], ["delay={40}", "delay={5000}"],
    ["<Content ", "<Content hidden "], ["<Content ", "<Content onClick={submit} "],
    ["? MotionReveal", "? Other"], ["onClick={() =>", "onClick={async () =>"],
    ["href={", "href={target || "], ["../home/components/motion-reveal", "./other"],
    ["const Content", "fetch(url); const Content"], ["Grow", "Altro"]
  ]) {
    assert.ok(component.source.includes(from), from);
    assert.equal(update(component.source.replace(from, to)), "full", from);
  }
  assert.equal(classify([component, record, { ...css, path: ".github/workflows/scope.yml" }]), "full");
});
