import assert from "node:assert/strict";
import { resolve } from "node:path";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { checkArchitecture, findBoundaryViolations } from "./check-architecture.mjs";

const workspaceRoot = resolve(import.meta.dirname, "..");

test("reports a shared package importing an app", () => {
  const file = resolve(workspaceRoot, "packages/domain/src/index.ts");
  const violations = findBoundaryViolations(file, 'import "../../../apps/client/src/app";', workspaceRoot);
  assert.match(violations.join(" "), /shared package imports application/);
});

test("reports cross-app and deep package imports", () => {
  const file = resolve(workspaceRoot, "apps/admin/src/features/orders/orders.ts");
  const source = 'import "../../../../client/src/features/cart/cart-model"; import "@pizzaos/domain/src/index";';
  const violations = findBoundaryViolations(file, source, workspaceRoot);
  assert.match(violations.join(" "), /app imports another app/);
  assert.match(violations.join(" "), /deep package import/);
});

test("allows an app composition module to coordinate its own features", () => {
  const file = resolve(workspaceRoot, "apps/admin/src/composition/admin-shell.tsx");
  const violations = findBoundaryViolations(file, 'import "../features/orders/components/orders-dashboard";', workspaceRoot);
  assert.deepEqual(violations, []);
});

test("ignores isolated Next build output while still checking application sources", () => {
  const prefix = resolve(tmpdir(), "pizzaos-architecture-");
  const root = mkdtempSync(prefix);
  try {
    for (const directory of ["apps/client/.next-menu-ordering-e2e/server", "apps/client/src", "packages", "services/checkout-api/.vercel/output/functions", "services/checkout-api/.nitro", "services/checkout-api/.output"]) {
      mkdirSync(resolve(root, directory), { recursive: true });
    }
    writeFileSync(resolve(root, "apps/client/.next-menu-ordering-e2e/server/generated.js"), 'import "services/private";');
    for (const directory of [".vercel/output/functions", ".nitro", ".output"]) writeFileSync(resolve(root, `services/checkout-api/${directory}/generated.js`), 'import "../../../apps/private";');
    assert.deepEqual(checkArchitecture(root), []);
    writeFileSync(resolve(root, "apps/client/src/source.ts"), 'import "services/private";');
    assert.match(checkArchitecture(root).join(" "), /app imports service implementation/);
  } finally {
    assert.ok(resolve(root).startsWith(prefix));
    rmSync(root, { recursive: true, force: true });
  }
});

test("uses workspace names and public exports, ignoring comments and examples", () => {
  const app = resolve(workspaceRoot, "apps/admin/src/features/orders/orders.ts");
  const check = (source) => findBoundaryViolations(app, source, workspaceRoot);
  assert.deepEqual(check(`
    import "@pizzaos/domain"; import "@pizzaos/eslint-config/base";
    // import "@pizzaos/client";
    const example = 'import "@pizzaos/checkout-api"';
  `), []);
  assert.match(check('import "src/composition/active-store";').join(), /app composition/);
  assert.match(check('import "@pizzaos/eslint-config";').join(), /root is not exported/);
  assert.match(check("import " + JSON.stringify(resolve(workspaceRoot, "apps/client/src/index.ts"))).join(), /another app/);
  const errors = check(`
    export * from "@pizzaos/client";
    const lazy = import("@pizzaos/checkout-api");
    const direct = require("../../../../../packages/domain/src/private");
    import "@/composition/private";
  `);
  assert.equal(errors.length, 4);
  assert.match(errors.join(" "), /app imports another app/);
  assert.match(errors.join(" "), /app imports service implementation/);
  assert.match(errors.join(" "), /public package entry/);
  assert.match(errors.join(" "), /admin feature imports app composition/);
  const pkg = resolve(workspaceRoot, "packages/domain/src/index.ts");
  assert.match(findBoundaryViolations(pkg, 'type T = import("@pizzaos/client").T;', workspaceRoot).join(), /shared package imports/);
  const service = resolve(workspaceRoot, "services/checkout-api/src/index.ts");
  assert.match(findBoundaryViolations(service, 'import "apps/client/src/app";', workspaceRoot).join(), /service imports app/);
});

test("follows renamed workspaces, public entry points and .js references in TS cycles", () => {
  const prefix = resolve(tmpdir(), "pizzaos-architecture-");
  const root = mkdtempSync(prefix);
  try {
    for (const directory of ["apps/a/src/features/one", "packages/b", "services"]) {
      mkdirSync(resolve(root, directory), { recursive: true });
    }
    writeFileSync(resolve(root, "apps/a/package.json"), '{"name":"@sample/web"}');
    writeFileSync(resolve(root, "apps/a/src/features/one/index.ts"), 'import "../two"; import "../two/private";');
    writeFileSync(resolve(root, "packages/b/package.json"), '{"name":"@sample/lib","exports":"./entry.ts"}');
    writeFileSync(resolve(root, "packages/b/entry.ts"), 'export * from "./other.js";');
    const other = resolve(root, "packages/b/other.ts");
    writeFileSync(other, 'import "@sample/lib";');
    mkdirSync(resolve(root, "apps/a/src/view"));
    writeFileSync(resolve(root, "apps/a/src/view/index.ts"), "export {};");
    writeFileSync(resolve(root, "apps/a/src/view.tsx"), 'import "./main";');
    writeFileSync(resolve(root, "apps/a/src/main.ts"), 'import "src/view";');
    const edges = [];
    const errors = checkArchitecture(root, edge => edges.push(edge));
    assert.equal(edges.length, 1);
    assert.match(errors.join(), /view\.tsx/);
    assert.match(edges[0], /private$/);
    assert.equal(errors.length, 2);
    writeFileSync(resolve(root, "apps/a/src/main.ts"), "export {};");
    assert.match(errors.join(), /circular dependency: .*entry.ts.*other.ts.*entry.ts/);
    writeFileSync(other, 'import "@sample/web";');
    assert.match(checkArchitecture(root).join(), /shared package imports application/);
    writeFileSync(other, "export {};");
    assert.deepEqual(checkArchitecture(root), []);
  } finally {
    assert.ok(resolve(root).startsWith(prefix));
    rmSync(root, { recursive: true, force: true });
  }
});
