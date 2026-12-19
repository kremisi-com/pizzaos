// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { createGoogleAddressAutocomplete, createGoogleDeliveryAddressLocation } from "./delivery-address-autocomplete";

const store = { id: "gallarate", latitude: 45.66, longitude: 8.79 };
const prediction = (placeId: string, text: string, types: string[]) => ({ placePrediction: { placeId, text: { text }, types } });
const address = (number = "5", latitude = 45.659) => ({
  formattedAddress: "Via Alessandro Manzoni, 5, 21013 Gallarate VA, Italia",
  addressComponents: [
    { longText: "Via Alessandro Manzoni", types: ["route"] },
    ...(number ? [{ longText: number, types: ["street_number"] }] : [])
  ], location: { latitude, longitude: 8.794 }
});
afterEach(() => vi.unstubAllGlobals());

it("finds Via Manzoni in Gallarate with a store bias and resolves only complete predictions", async () => {
  const fetchGoogle = vi.fn().mockResolvedValueOnce(Response.json({ suggestions: [
    prediction("street", "Via Alessandro Manzoni, Gallarate", ["route"]),
    prediction("building", "Via Alessandro Manzoni 5, Gallarate", ["street_address"]),
    prediction("building", "Duplicate", ["street_address"]),
    prediction("city", "Gallarate", ["locality"])
  ] })).mockResolvedValueOnce(Response.json(address()));
  vi.stubGlobal("fetch", fetchGoogle);
  await expect(createGoogleAddressAutocomplete("test-key").search("Via Manzoni 5 Gallarate", store)).resolves.toEqual([
    { kind: "street", text: "Via Alessandro Manzoni, Gallarate" },
    { kind: "address", text: address().formattedAddress, latitude: 45.659, longitude: 8.794, coordinatesAt: expect.any(Number) }
  ]);
  expect(fetchGoogle).toHaveBeenCalledTimes(2);
  const [url, init] = fetchGoogle.mock.calls[0];
  expect(url).toBe("https://places.googleapis.com/v1/places:autocomplete");
  expect(init.headers["X-Goog-Api-Key"]).toBe("test-key");
  expect(init.signal).toBeInstanceOf(AbortSignal);
  expect(JSON.parse(init.body)).toMatchObject({ input: "Via Manzoni 5 Gallarate", languageCode: "it",
    locationBias: { circle: { center: { latitude: 45.66, longitude: 8.79 } } } });
  const [detailsUrl, detailsInit] = fetchGoogle.mock.calls[1];
  expect(detailsUrl.pathname).toBe("/v1/places/building");
  expect(detailsInit.headers["X-Goog-FieldMask"]).toBe("formattedAddress,addressComponents,location");
  expect(detailsInit.signal).toBe(init.signal);
});

it("does not invent a civic number or accept invalid coordinates", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ suggestions: [
    prediction("missing-number", "Via Manzoni", ["premise"]),
    prediction("invalid", "Via Manzoni 5", ["street_address"])
  ] })).mockResolvedValueOnce(Response.json(address(""))).mockResolvedValueOnce(Response.json(address("5", 100))));
  await expect(createGoogleAddressAutocomplete("test-key").search("Via Manzoni", store)).resolves.toEqual([
    { kind: "street", text: address().formattedAddress }
  ]);
});

it("accepts Google's empty response as no matches", async () => {
  const fetchGoogle = vi.fn().mockResolvedValue(Response.json({}));
  vi.stubGlobal("fetch", fetchGoogle);
  await expect(createGoogleAddressAutocomplete("test-key").search("Via assente", store)).resolves.toEqual([]);
  expect(fetchGoogle).toHaveBeenCalledOnce();
});

it("surfaces quota, malformed responses and details failures without provider payloads", async () => {
  const autocomplete = createGoogleAddressAutocomplete("test-key");
  for (const response of [new Response(null, { status: 429 }), Response.json({ suggestions: null }), Response.json(null)]) {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(response));
    await expect(autocomplete.search("Via Manzoni", store)).rejects.toThrow();
  }
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ suggestions: [
    prediction("failed", "Via Manzoni 5", ["street_address"])
  ] })).mockResolvedValueOnce(new Response("secret provider error", { status: 403 })));
  await expect(autocomplete.search("Via Manzoni", store)).rejects.toThrow("Ricerca indirizzi non disponibile.");
});

it("reverse geocodes a position to a complete address and returns the civic point", async () => {
  const fetchGoogle = vi.fn().mockResolvedValueOnce(Response.json({ results: [address(""), address("5", 100), address()] }));
  vi.stubGlobal("fetch", fetchGoogle);
  const locate = createGoogleDeliveryAddressLocation("test-key");
  await expect(locate({ latitude: 45.66, longitude: 8.79 })).resolves.toEqual({
    text: address().formattedAddress, latitude: 45.659, longitude: 8.794, coordinatesAt: expect.any(Number)
  });
  const [url, init] = fetchGoogle.mock.calls[0];
  expect(url.origin + url.pathname).toBe("https://geocode.googleapis.com/v4/geocode/location");
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    "location.latitude": "45.66", "location.longitude": "8.79", languageCode: "it"
  });
  expect(init.headers["X-Goog-Api-Key"]).toBe("test-key");
  expect(url.href).not.toContain("test-key");
});

it("leaves streets without a civic number unresolved and distinguishes a provider failure", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ results: [address("")] }))
    .mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(new Response(null, { status: 403 })));
  const locate = createGoogleDeliveryAddressLocation("test-key");
  const coordinates = { latitude: 45.66, longitude: 8.79 };
  await expect(locate(coordinates)).resolves.toBeNull();
  await expect(locate(coordinates)).resolves.toBeNull();
  await expect(locate(coordinates)).rejects.toThrow();
});
