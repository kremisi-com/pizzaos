import { expect, test } from "vitest";
import { classifyReleaseTarget, commercialReleaseEnabled } from "./release-target";

test("only explicit compatible deployments classify, none authorize commercial operations", () => {
  for (const target of [undefined, "", "test", "pilot", "sandbox", "production"]) {
    for (const mode of [undefined, "test", "production", "live"]) {
      const result = classifyReleaseTarget({ PIZZAOS_RELEASE_TARGET: target, PIZZAOS_ENVIRONMENT: mode });
      const valid = ["pilot:test", "sandbox:test", "production:production"].includes(target + ":" + mode);
      expect(result).toBe(valid ? target : null);
      expect(commercialReleaseEnabled(result)).toBe(false);
    }
  }
});
