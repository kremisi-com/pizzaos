import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { withPreservedNextConfiguration } from "./next-type-state.mjs";

for (const failing of [false, true]) {
  test(`restores temporary Next type paths after ${failing ? "failure" : "success"}`, async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "pizzaos-next-types-"));
    const root = pathToFileURL(`${directory}${path.sep}`);
    const target = new URL("apps/client/tsconfig.json", root);
    try {
      for (const app of ["landing", "client", "admin"]) {
        await mkdir(new URL(`apps/${app}/`, root), { recursive: true });
        for (const name of ["tsconfig.json", "next-env.d.ts"]) await writeFile(new URL(`apps/${app}/${name}`, root), "original\r\n");
      }
      const run = () => withPreservedNextConfiguration(async () => {
        await writeFile(target, "temporary build paths\n");
        if (failing) throw new Error("build failed");
        return "passed";
      }, root);
      if (failing) await assert.rejects(run, /build failed/);
      else assert.equal(await run(), "passed");
      assert.equal(await readFile(target, "utf8"), "original\r\n");
    } finally {
      assert.equal(path.dirname(directory), path.resolve(tmpdir()));
      assert.ok(path.basename(directory).startsWith("pizzaos-next-types-"));
      await rm(directory, { recursive: true, force: true });
    }
  });
}
