// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { defaultSiteContent } from "@pizzaos/domain";
import { readSite, serviceHeaders } from "../features/showcase/server";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("accepts an empty publication and never falls back to default pricing on outage", async () => {
  const snapshot = { revision: 15, content: { ...defaultSiteContent, sections: [] } };
  const secret = "local-demo-handoff-key-for-local-test";
  vi.stubEnv("PIZZAOS_SERVICE_URL", "http://localhost:3004");
  vi.stubEnv("PIZZAOS_DEMO_HANDOFF_SECRET", secret);
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(Response.json(snapshot))
    .mockResolvedValueOnce(new Response(null, { status: 503 })));
  expect(serviceHeaders()["x-pizzaos-proxy-secret"]).not.toBe(secret);
  expect(await readSite()).toEqual(snapshot);
  await expect(readSite()).rejects.toThrow("Listino non disponibile");
});
