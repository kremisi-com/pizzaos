// @vitest-environment node
import { expect, it, vi } from "vitest";
import { checkoutRoads } from "./checkout-roads";

const a = { latitude: 41, longitude: 12 },
  b = { latitude: 42, longitude: 12 };
it("conta entrambi i versi prima delle richieste e non usa la durata inversa o di un altro mezzo", async () => {
  const query = vi.fn().mockResolvedValueOnce({ rowCount: 1 }).mockResolvedValue({ rowCount: 0 });
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json([{ condition: "ROUTE_EXISTS", duration: "150s" }]))
    .mockRejectedValueOnce(new Error("timeout"));
  const roads = checkoutRoads({ query }, "secret", 500, request);
  const leg = await roads(a, b);
  expect(query).toHaveBeenCalledWith(expect.stringContaining("ON CONFLICT"), [500]);
  expect(leg?.(a, b, "car")).toBe(2.5);
  expect(leg?.(b, a, "car")).toBeUndefined();
  expect(leg?.(a, b, "bike")).toBeUndefined();
  await expect(roads(a, b)).resolves.toBeUndefined();
  expect(request).toHaveBeenCalledTimes(2);
});
it("senza budget o autorizzazione del database non interroga il provider", async () => {
  const query = vi.fn().mockRejectedValue(new Error("offline")),
    request = vi.fn();
  for (const limit of [0, 1, NaN, 500]) await checkoutRoads({ query }, "key", limit, request)(a, b);
  expect(query).toHaveBeenCalledTimes(1);
  expect(request).not.toHaveBeenCalled();
});
