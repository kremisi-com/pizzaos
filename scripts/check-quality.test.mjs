import assert from "node:assert/strict";
import { test } from "node:test";
import { compareQuality } from "./check-quality.mjs";

const baseline = { doubleCasts: [{}], duplicateBodies: [[{}, {}]], emptyCatches: [], duplicateShapes: [], complex: [] };
const regressions = changes => compareQuality(baseline, { ...baseline, ...changes }).filter(row => row.regression);

test("preserves existing debt and reports heuristic signals separately", () => {
  assert.deepEqual(regressions({}), []);
  assert.deepEqual(regressions({ doubleCasts: [], duplicateBodies: [], complex: [{}], emptyCatches: [{}], duplicateShapes: [[{}, {}]] }), []);
});
test("rejects extra copies in an existing group as well as a new group", () => {
  assert.equal(regressions({ duplicateBodies: [[{}, {}, {}]] }).length, 1);
  assert.equal(regressions({ duplicateBodies: [[{}, {}], [{}, {}]] }).length, 1);
});
test("cannot offset a new double cast with fewer duplicates", () => {
  assert.equal(regressions({ doubleCasts: [{}, {}], duplicateBodies: [] }).length, 1);
});

test("replacing debt with different expressions at the same count fails", () => {
  const fresh = { fingerprint: "new", path: "new.ts", line: 12 };
  assert.equal(regressions({ doubleCasts: [fresh], duplicateBodies: [[fresh, fresh]] }).length, 2);
  assert.equal(regressions({ doubleCasts: [{ line: 24 }] }).length, 0);
});
