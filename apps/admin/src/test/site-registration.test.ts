import { expect, it } from "vitest";
import { registrationCallback } from "../features/restaurant-onboarding/registration-query";

it("preserves only the registration plan and attribution from the local callback on a magic-link resend", () => {
  const origin = "https://admin.example.it";
  const path = "/registrazione?plan=essential&site=abc&redirect=other";
  expect(registrationCallback(origin, origin + path)).toBe("plan=essential&site=abc");
  expect(registrationCallback(origin, "https://other.example.it" + path)).toBeUndefined();
  expect(registrationCallback(origin, origin + "/registrazione?plan=complete")).toBe("");
  expect(registrationCallback(origin, origin + "/account")).toBeUndefined();
});
