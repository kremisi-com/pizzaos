// @vitest-environment node
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { cart, customer, fixture, operator, otherCustomer } from "./promotions/promotions.test-fixture";
import { createStorePromotionsService, grantMonthlyStoreOffer } from "./store-promotions";
import { registerStorePromotionRoutes } from "./store-promotions/http";
import { deriveEntityRealtimeProjection } from "./realtime/entity-projection";
import { createGroupOrderingService } from "./group/group-service";

const storeId = "store-a";
const awardId = "monthly-award";
const startsAt = "2030-01-01T12:00:00.000Z";
const endsAt = "2030-01-02T12:00:00.000Z";
const imageId = "private-photo";
const line = { productId: "a", quantity: 1, notes: "", optionIds: ["extra"] };

async function setup() {
  const f = await fixture();
  const image = { type: "image/png", bytes: Buffer.from("Immagine del premio") };
  const images = { save: async () => imageId, get: async (store: string, id: string) => store === storeId && id === imageId ? image : null };
  const offers = createStorePromotionsService({ ...f.options, storeImages: images });
  const draft = await offers.create(operator, storeId, { requestId: "create" });
  const saved = await offers.save(operator, storeId, draft.id, { changes: {
    title: { expected: "", value: "Premio pizza" },
    productId: { expected: "", value: "a" },
    offer: { expected: draft.draft.offer, value: { kind: "price", value: 800 } },
    imageId: { expected: null, value: imageId },
    audience: { expected: "public", value: "monthly-award" },
    inHome: { expected: false, value: true },
    startsAt: { expected: null, value: startsAt },
    endsAt: { expected: null, value: "2030-01-03T12:00:00.000Z" }
  } });
  const model = await offers.publish(operator, storeId, saved.id, { revision: saved.revision });
  const grant = () => f.options.repository.transact(state => grantMonthlyStoreOffer(state, {
    storeId, templateId: model.id, customerId: customer.id, awardId, startsAt, endsAt
  }), { kind: "store-offers", operation: "write", storeId });
  return { ...f, offers, model, grant, images };
}

describe("offerta privata del Cliente del mese", () => {
  it("espone solo il beneficio assegnato nell'account vincitore e protegge le immagini", async () => {
    const f = await setup();
    const app = Fastify();
    registerStorePromotionRoutes(app, {
      offers: f.offers, images: f.images,
      authenticate: async request => request.headers.authorization === "winner" ? customer : request.headers.authorization === "other" ? otherCustomer : null,
    });
    const base = `/v1/pilot/stores/${storeId}`;
    const winner = { authorization: "winner" };
    const other = { authorization: "other" };
    try {
      expect(await f.grant()).toMatchObject({ id: awardId, endsAt, available: true, activationId: null });
      expect((await app.inject(`${base}/offers`)).json()).toEqual([]);
      expect((await app.inject(`${base}/offers/schedule`)).json()).toMatchObject({ items: [], nextChangeAt: null });
      expect((await f.offers.adminList(operator, storeId)).homeOrder).toEqual([]);
      expect((await f.offers.adminList(operator, storeId, "public")).items).toEqual([]);
      await expect(f.offers.create(operator, storeId, { requestId: "create" }, "public")).rejects.toMatchObject({ code: "not_found" });
      await expect(f.offers.publish(operator, storeId, f.model.id, { revision: f.model.revision }, "public")).rejects.toMatchObject({ code: "not_found" });
      expect((await app.inject({ url: `${base}/offers/${f.model.id}/context`, headers: winner })).statusCode).toBe(404);
      expect((await app.inject({ url: `${base}/offers/${awardId}/context`, headers: other })).statusCode).toBe(404);
      expect((await app.inject({ url: `${base}/offers/${awardId}/context`, headers: winner })).json().promotion).toMatchObject({ id: awardId, endsAt, inHome: false });
      expect((await app.inject({ url: `${base}/offers/awards`, headers: other })).json()).toEqual([]);
      expect((await app.inject({ url: `${base}/offers/awards`, headers: winner })).json()).toMatchObject([{ id: awardId }]);
      expect((await app.inject({ url: `${base}/offer-images/${imageId}`, headers: other })).statusCode).toBeGreaterThanOrEqual(400);
      expect((await app.inject({ url: `${base}/offer-images/${imageId}`, headers: winner })).statusCode).toBe(200);
      expect(await f.offers.awards(customer, "store-b")).toEqual([]);
    } finally { await app.close(); }
  });

  it("recupera l'unità confermata, conserva le condizioni e la riserva a un solo acquisto", async () => {
    const f = await setup();
    await f.grant();
    await f.offers.suspend(operator, storeId, f.model.id, { revision: f.model.revision });
    const context = await f.offers.context(storeId, awardId, customer);
    const input = { requestId: "one", line, expectedRevision: context.promotion.revision, expectedCatalogRevision: context.catalogRevision };
    await expect(f.offers.activate({ actor: otherCustomer }, storeId, awardId, input)).rejects.toMatchObject({ code: "not_found" });
    const first = await f.offers.activate({ actor: customer }, storeId, awardId, input);
    await expect(f.offers.activate({ actor: customer }, storeId, awardId, { ...input, requestId: "two" })).rejects.toMatchObject({ code: "idempotency_conflict" });
    const draft = cart({ lines: [first.line] });
    const quotes = await f.checkoutInput(draft);
    const results = await Promise.allSettled([
      f.service.checkout(customer, quotes), f.service.checkout(customer, { ...quotes, idempotencyKey: "other-checkout" })
    ]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect((await f.service.orders(customer))[0].quote.subtotalCents).toBe(900);
    expect(await f.offers.activate({ actor: customer }, storeId, awardId, input)).toEqual(first);
    expect(await f.offers.awards(customer, storeId)).toMatchObject([{ id: awardId, available: false, activationId: first.id }]);
  });

  it("mantiene recuperabile il beneficio confermato dopo la scadenza", async () => {
    const f = await setup();
    await f.grant();
    const context = await f.offers.context(storeId, awardId, customer);
    const input = { requestId: "one", line, expectedRevision: context.promotion.revision, expectedCatalogRevision: context.catalogRevision };
    const activation = await f.offers.activate({ actor: customer }, storeId, awardId, input);
    f.advance(48 * 60 * 60 * 1000);
    expect((await f.offers.context(storeId, awardId, customer)).recoveredActivation).toEqual(activation);
    expect(await f.offers.awards(customer, storeId)).toMatchObject([{ id: awardId, available: true, activationId: activation.id }]);
  });

  it("libera l'unica attivazione dopo l'annullamento del gruppo senza pagamenti", async () => {
    const f = await setup();
    await f.grant();
    const context = await f.offers.context(storeId, awardId, customer);
    const winner = { actor: customer };
    const input = { requestId: "one", line, expectedRevision: context.promotion.revision, expectedCatalogRevision: context.catalogRevision };
    const activation = await f.offers.activate(winner, storeId, awardId, input);
    const groups = createGroupOrderingService({ ...f.options, ordering: f.service });
    const group = await groups.create(winner, { storeId, lines: [activation.line], idempotencyKey: "create-group" });
    expect((await f.offers.context(storeId, awardId, customer)).recoveredGroupId).toBe(group.id);
    await groups.cancel(winner, group.id, { revision: group.revision, idempotencyKey: "cancel-group" });
    expect(await f.offers.context(storeId, awardId, customer)).not.toHaveProperty("recoveredGroupId");
    const submitted = await f.submit(cart({ lines: [activation.line] }));
    expect(submitted.order.quote.subtotalCents).toBe(900);
  });

  it("invalida la vista del destinatario senza cambiare la revisione del catalogo pubblico", async () => {
    const f = await setup();
    const storeOffers = () => f.options.repository.transact(state => deriveEntityRealtimeProjection(state as unknown as Record<string, unknown>));
    const before = await storeOffers();
    await f.grant();
    const after = await storeOffers();
    const catalog = ({ revisions }: typeof before) => revisions.filter(row => row.scopeKind === "public-store" && row.topic === "catalog");
    expect(catalog(before)).toEqual(catalog(after));
    expect(after.revisions.filter(row => row.sourceKind === "monthly-store-offer")).toMatchObject([{ sourceId: awardId, scopeKind: "customer", scopeId: customer.id, topic: "wallet" }]);
  });
});
