// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import type { MenuImageGeneration } from "@pizzaos/domain";
import type { ImageGenerationService } from "./image-generation/contract";
import { buildOrderingApp } from "./http-app";
import { createStorePromotionsService } from "./store-promotions";
import { registerStorePromotionRoutes } from "./store-promotions/http";
import { customer, fixture, operator, otherCustomer } from "./promotions/promotions.test-fixture";

const applications: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(applications.splice(0).map(app => app.close())); });

describe("promozioni attivabili HTTP: ospiti e origine", () => {
  async function setup(generation?: ImageGenerationService) {
    const f = await fixture(); const offers = createStorePromotionsService(f.options);
    const created = await offers.create(operator, "store-a", { requestId: "public-http-promo" });
    const saved = await offers.save(operator, "store-a", created.id, { changes: {
      title: { expected: created.draft.title, value: "Promozione ospiti" },
      productId: { expected: created.draft.productId, value: "a" },
      offer: { expected: created.draft.offer, value: { kind: "price", value: 800 } },
    } });
    const published = await offers.publish(operator, "store-a", saved.id, { revision: saved.revision });
    const authenticate = async (request: { headers: Record<string, unknown> }) => [customer, otherCustomer, operator].find(actor => actor.id === request.headers["x-test-actor"]) ?? null;
    const app = buildOrderingApp({ service: f.service, authenticate, authorizeProxy: request => request.headers["x-test-proxy"] === "authorized" });
    registerStorePromotionRoutes(app, { offers, authenticate, generation }); applications.push(app); await app.ready();
    const headers = { "x-test-proxy": "authorized", origin: "http://localhost:4061", "x-pizzaos-origin": "http://localhost:4061" };
    return { ...f, app, headers, published, offers, context: await offers.context("store-a", published.id) };
  }

  it("lega la promozione ospite al cookie HttpOnly e nega il preventivo a un altro browser", async () => {
    const f = await setup(); const activation = await f.app.inject({ method: "POST", url: `/v1/pilot/stores/store-a/offers/${f.published.id}/activate`, headers: f.headers,
      payload: { expectedRevision: f.context.promotion.revision, expectedCatalogRevision: f.context.catalogRevision, requestId: "guest-activation", line: { productId: "a", quantity: 1, optionIds: [], notes: "" } } });
    expect(activation.statusCode, activation.body).toBe(200);
    const raw = activation.headers["set-cookie"]; const cookies = Array.isArray(raw) ? raw : [raw ?? ""];
    expect(cookies.join(";")).toMatch(/HttpOnly/i);
    const cookie = cookies.map(value => value.split(";")[0]).join("; ");
    const selected = { storeId: "store-a", mode: "pickup", slotId: "slot", notes: "", lines: [activation.json().line] };
    const own = await f.app.inject({ method: "POST", url: "/v1/pilot/quote", headers: { ...f.headers, cookie }, payload: { cart: selected } });
    expect(own.statusCode, own.body).toBe(200); expect(own.json().subtotalCents).toBe(800);
    const copied = await f.app.inject({ method: "POST", url: "/v1/pilot/quote", headers: f.headers, payload: { cart: selected } });
    expect(copied.statusCode).toBeGreaterThanOrEqual(400);
    const unrelated = await f.app.inject({ method: "POST", url: "/v1/pilot/quote", headers: { ...f.headers, "x-test-actor": otherCustomer.id }, payload: { cart: selected } });
    expect(unrelated.statusCode).toBeGreaterThanOrEqual(400);
  });

  it("rifiuta attivazioni cross-origin e importi forniti dal browser", async () => {
    const f = await setup(); const payload = { expectedRevision: f.context.promotion.revision, expectedCatalogRevision: f.context.catalogRevision, requestId: "unsafe", line: { productId: "a", quantity: 1, optionIds: [], notes: "" } };
    const origin = await f.app.inject({ method: "POST", url: `/v1/pilot/stores/store-a/offers/${f.published.id}/activate`, headers: { ...f.headers, origin: "https://attacker.invalid" }, payload });
    expect(origin.statusCode).toBe(403);
    const tampered = await f.app.inject({ method: "POST", url: `/v1/pilot/stores/store-a/offers/${f.published.id}/activate`, headers: { ...f.headers, "x-test-actor": customer.id }, payload: { ...payload, priceCents: 0 } });
    expect(tampered.statusCode).toBe(400);
  });

  it("recupera l’attivazione ospite dopo accesso nello stesso browser anche con promozione sospesa", async () => {
    const f = await setup(); const payload = { expectedRevision: f.context.promotion.revision, expectedCatalogRevision: f.context.catalogRevision, requestId: "guest-login-retry", line: { productId: "a", quantity: 1, optionIds: [], notes: "" } };
    const original = await f.app.inject({ method: "POST", url: `/v1/pilot/stores/store-a/offers/${f.published.id}/activate`, headers: f.headers, payload });
    expect(original.statusCode, original.body).toBe(200);
    const raw = original.headers["set-cookie"]; const cookies = Array.isArray(raw) ? raw : [raw ?? ""]; const cookie = cookies.map(value => value.split(";")[0]).join("; ");
    await f.offers.suspend(operator, "store-a", f.published.id, { revision: f.published.revision });
    const recovered = await f.app.inject({ method: "POST", url: `/v1/pilot/stores/store-a/offers/${f.published.id}/activate`, headers: { ...f.headers, cookie, "x-test-actor": customer.id }, payload });
    expect(recovered.statusCode, recovered.body).toBe(200); expect(recovered.json()).toEqual(original.json());
  });

  it("un cookie browser condiviso non autorizza un altro account a recuperare l’attivazione autenticata", async () => {
    const f = await setup(); const payload = { expectedRevision: f.context.promotion.revision, expectedCatalogRevision: f.context.catalogRevision, requestId: "signed-in-retry", line: { productId: "a", quantity: 1, optionIds: [], notes: "" } };
    const original = await f.app.inject({ method: "POST", url: `/v1/pilot/stores/store-a/offers/${f.published.id}/activate`, headers: { ...f.headers, "x-test-actor": customer.id }, payload });
    expect(original.statusCode, original.body).toBe(200);
    const raw = original.headers["set-cookie"]; const cookies = Array.isArray(raw) ? raw : [raw ?? ""]; const cookie = cookies.map(value => value.split(";")[0]).join("; ");
    const recovered = await f.app.inject({ method: "GET", url: `/v1/pilot/stores/store-a/offer-activations/${original.json().id}/context`, headers: { ...f.headers, cookie, "x-test-actor": otherCustomer.id } });
    expect(recovered.statusCode).toBeGreaterThanOrEqual(400);
    const quote = await f.app.inject({ method: "POST", url: "/v1/pilot/quote", headers: { ...f.headers, cookie, "x-test-actor": otherCustomer.id }, payload: { cart: {
      storeId: "store-a", mode: "pickup", slotId: "slot", notes: "", lines: [original.json().line],
    } } });
    expect(quote.statusCode).toBeGreaterThanOrEqual(400);
  });

  it("isola le richieste AI dalle bozze menu e restituisce l’identità della promozione dopo il recupero", async () => {
    let saved: MenuImageGeneration | null = null;
    const generation: ImageGenerationService = {
      start: vi.fn(async (_actor, _storeId, input) => {
        saved = { id: input.requestId, draftId: input.draftId, productId: input.productId, status: "succeeded", createdAt: "2030-01-01T12:00:00Z", imageId: "generated-promo" }; return saved;
      }),
      get: vi.fn(async () => { if (!saved) throw new Error("Nessun risultato di generazione"); return saved; }),
      latest: vi.fn(async () => saved), run: vi.fn(async () => {}),
    };
    const f = await setup(generation); const headers = { ...f.headers, "x-test-actor": operator.id };
    const path = "/v1/pilot/stores/store-a/offer-image-generation";
    const input = { requestId: "00000000-0000-4000-8000-000000000001", draftId: f.published.id, productId: "a", instructions: "Vista dall’alto" };
    const started = await f.app.inject({ method: "POST", url: path, headers, payload: input });
    expect([200, 202]).toContain(started.statusCode); expect(started.json()).toMatchObject({ id: input.requestId, draftId: f.published.id, productId: "a", imageId: "generated-promo" });
    const call = vi.mocked(generation.start).mock.calls[0]; expect(call[0]).toEqual(operator); expect(call[1]).toBe("store-a");
    expect(call[2].draftId).not.toBe(f.published.id); expect(call[2]).toMatchObject({ productId: "a", requestId: input.requestId, instructions: input.instructions });
    const recovered = await f.app.inject({ method: "GET", url: `${path}/${input.requestId}`, headers });
    expect(recovered.statusCode, recovered.body).toBe(200); expect(recovered.json().draftId).toBe(f.published.id);
    const latest = await f.app.inject({ method: "GET", url: `${path}/latest?draftId=${encodeURIComponent(f.published.id)}&productId=a`, headers });
    expect(latest.statusCode, latest.body).toBe(200); expect(latest.json().draftId).toBe(f.published.id);
    expect(generation.latest).toHaveBeenCalledWith(operator, "store-a", call[2].draftId, "a");
    expect((await f.offers.adminList(operator, "store-a")).items[0].draft.imageId).toBeNull();
    for (const invalid of [null, [], {}, { requestId: input.requestId, productId: "a" }, { ...input, draftId: {} }]) {
      const rejected = await f.app.inject({ method: "POST", url: path, headers: { ...headers, "content-type": "application/json" }, payload: JSON.stringify(invalid) });
      expect(rejected.statusCode, rejected.body).toBe(400); expect(rejected.json().code).toBe("invalid_input");
    }
    expect(generation.start).toHaveBeenCalledTimes(1);
    const foreign = { ...saved!, draftId: "unrelated-menu-draft" }; vi.mocked(generation.get).mockResolvedValue(foreign);
    const wrongNamespace = await f.app.inject({ method: "GET", url: `${path}/${input.requestId}`, headers });
    expect(wrongNamespace.statusCode).toBeGreaterThanOrEqual(400);
  });
});
