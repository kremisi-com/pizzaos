import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { summary } from "./pilot-diagnostics.mjs";

test("la diagnostica esclude dati di sessione anche con rapporti troncati", t => {
  const dir = mkdtempSync(join(tmpdir(), "pilot-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, "report.json");
  writeFileSync(file, "FAKE_SESSION_VALUE invalid");
  assert.deepEqual(summary(file), {});
  writeFileSync(file, JSON.stringify({ stats: { unexpected: 2, skipped: "FAKE_SESSION_VALUE", token: 123 } }));
  assert.deepEqual(summary(file), { unexpected: 2 });
});
