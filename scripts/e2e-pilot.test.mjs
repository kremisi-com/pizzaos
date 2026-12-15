import assert from "node:assert/strict";
import test from "node:test";
import { verifyPilotReport } from "./run-pnpm-commands.mjs";

function report(expectedStatus = "passed", statuses = ["passed"]) {
  const tests = [{ expectedStatus, results: statuses.map(status => ({ status })) }];
  const specs = [{ tags: ["pilot-pickup"], tests }];
  return { stats: { expected: 1 }, suites: [{ suites: [{ specs }] }] };
}

test("accepts a nested scenario that passed on the first attempt", () => {
  verifyPilotReport(report(), "pilot-pickup");
});

test("a successful unrelated scenario cannot replace the required journey", () => {
  assert.throws(() => verifyPilotReport(report(), "pilot-delivery"), /assente/);
});

test("a failure marked as expected by Playwright still blocks release", () => {
  assert.throws(() => verifyPilotReport(report("failed", ["failed"]), "pilot-pickup"), /successo effettivo/);
});

for (const statuses of [[], ["skipped"], ["failed", "passed"], ["timedOut"], ["interrupted"]]) {
  test(`rejects an incomplete or retried run: ${JSON.stringify(statuses)}`, () => {
    assert.throws(() => verifyPilotReport(report("passed", statuses), "pilot-pickup"), /successo effettivo/);
  });
}
