// @vitest-environment node
// Independent acceptance tests from REQUIREMENTS.md and CONTRACT_DESIGN.md only.
import { describe, expect, it } from "vitest";
import type { IndividualLine, StorePromotion, StorePromotionOffer } from "@pizzaos/domain";
import { getClientThemeStyleVariables } from "@pizzaos/brand";
import { withoutPayments } from "./payments-disabled";
import { createStorePromotionsService } from "./store-promotions";
import { createGroupOrderingService } from "./group/group-service";
import { cart, coupon, customer, fixture, operator, otherCustomer, outsider } from "./promotions/promotions.test-fixture";

const line: IndividualLine = { productId: "a", quantity: 1, optionIds: [], notes: "" };
async function setup() {
  const f = await fixture(); const offers = createStorePromotionsService(f.options);
  let sequence = 0;
  const contexts = new Map<string, Awaited<ReturnType<typeof offers.context>>>();
  async function draft(offer: StorePromotionOffer = { kind: "price", value: 800 }) {
    const created = await offers.create(operator, "store-a", { requestId: `create-${++sequence}` });
    return offers.save(operator, "store-a", created.id, { changes: {
      title: { expected: created.draft.title, value: "Offerta ai funghi" },
      caption: { expected: created.draft.caption, value: "La pizza ai funghi in offerta" },
      description: { expected: created.draft.description, value: "Descrizione completa dell’offerta" },
      productId: { expected: created.draft.productId, value: "a" },
      offer: { expected: created.draft.offer, value: offer },
      inHome: { expected: created.draft.inHome, value: true },
    } });
  }
  async function published(offer?: StorePromotionOffer) {
    const saved = await draft(offer); const result = await offers.publish(operator, "store-a", saved.id, { revision: saved.revision });
    contexts.set(result.id, await offers.context("store-a", result.id)); return result;
  }
  async function activated(promotion: StorePromotion, inputLine = line, requestId = `activate-${++sequence}`) {
    let context = contexts.get(promotion.id); if (!context) { context = await offers.context("store-a", promotion.id); contexts.set(promotion.id, context); }
    return offers.activate({ actor: customer }, "store-a", promotion.id, { requestId, expectedRevision: context.promotion.revision, expectedCatalogRevision: context.catalogRevision, line: inputLine });
  }
  return { ...f, offers, draft, published, activated };
}

describe("promozioni attivabili: amministrazione e precondizioni", () => {
  it("ammette offerte per una sede autorizzata ai contanti solo con accesso commerciale valido", async () => {
    const f = await setup();
    const offer = await f.published();
    const menu = f.service.menu!;
    const initial = await menu.workspace(operator, "store-a");
    const visible = { ...initial.published, id: "visible" };
    const first = await menu.saveDraft(operator, "store-a", initial.revision, visible);
    await menu.publish(operator, "store-a", first.revision, visible.id);
    let open = true;
    const repository = withoutPayments({
      async transact(work, selection) {
        return f.options.repository.transact(state => {
          state.stores["store-a"].orderingSubdomain = "forno";
          state.stores["store-a"].address = "Via Roma 1";
          state.stores["store-a"].cashAuthorization = { storeId: "store-a", enabled: true, revision: "1" };
          Object.defineProperty(state, "__context", { configurable: true, value: {
            selection, loadedOrderIds: new Set(), loadedGroupIds: new Set(), createdOrderIds: new Set(), createdGroupIds: new Set(),
            restaurantAccess: { "store-a": { published: true, open, billingAllowedUntil: Date.now() + 60000 } },
            availability: { storeId: "store-a", ingredientIds: new Set(), slotIds: new Set(),
              reservedIngredients: {}, ownReservations: {}, slotOccupancy: {}, occupiedSlots: [] }
          } });
          return work(state, state.__context);
        });
      }
    }, true);
    const offers = createStorePromotionsService({ ...f.options, repository });
    let view = await offers.context("store-a", offer.id);
    expect(view.catalog.acceptingOrders).toBe(true);
    const activate = (requestId: string) => offers.activate({ actor: customer }, "store-a", offer.id, {
      requestId, line, expectedRevision: view.promotion.revision, expectedCatalogRevision: view.catalogRevision
    });
    await activate("cash");
    open = false;
    await expect(activate("expired")).rejects.toMatchObject({ code: "slot_unavailable" });
    open = true;
    const workspace = await menu.workspace(operator, "store-a");
    const draft = { ...workspace.published, id: "hidden", sections: workspace.published.sections.map(section => ({ ...section, hidden: true })) };
    const saved = await menu.saveDraft(operator, "store-a", workspace.revision, draft);
    await menu.publish(operator, "store-a", saved.revision, draft.id);
    view = await offers.context("store-a", offer.id);
    expect(view.catalog.acceptingOrders).toBe(false);
    await expect(activate("hidden")).rejects.toMatchObject({ code: "slot_unavailable" });
  });

  it("nega le nuove attivazioni a incassi sospesi e conserva la ricevuta originale", async () => {
    const f = await setup();
    const offer = await f.published();
    const previous = await f.activated(offer, line, "previous");
    const repository = withoutPayments({
      async transact(work, selection) {
        return f.options.repository.transact(state => {
          Object.defineProperty(state, "__context", { configurable: true, value: {
            selection, loadedOrderIds: new Set(), loadedGroupIds: new Set(), createdOrderIds: new Set(), createdGroupIds: new Set(),
            availability: { storeId: "store-a", ingredientIds: new Set(), slotIds: new Set(),
              reservedIngredients: {}, ownReservations: {}, slotOccupancy: {}, occupiedSlots: [] }
          } });
          return work(state, state.__context);
        });
      }
    });
    const locked = createStorePromotionsService({ ...f.options, repository });
    const view = await locked.context("store-a", offer.id);
    expect(view.catalog.acceptingOrders).toBe(false);
    const activate = (requestId: string) => locked.activate({ actor: customer }, "store-a", offer.id, {
      requestId, line, expectedRevision: view.promotion.revision, expectedCatalogRevision: view.catalogRevision
    });
    await expect(activate("previous")).resolves.toEqual(previous);
    await expect(activate("new")).rejects.toMatchObject({ code: "slot_unavailable" });
    expect((await f.offers.context("store-a", offer.id)).catalog.acceptingOrders).toBe(true);
  });

  it("il contesto AI usa la promozione salvata, il prodotto collegato e la palette canonica della sede", async () => {
    const f = await setup(); const catalog = await f.service.catalog("store-a", operator);
    await f.service.saveStore(operator, { ...catalog, clientPalette: { primary: "#112233", secondary: "#445566" },
      products: catalog.products.map(product => product.id === "a" ? { ...product, description: "Funghi e mozzarella" } : product) });
    const saved = await f.draft(); const persistedCaption = saved.draft.caption;
    saved.draft.caption = "Indicazione locale non salvata";
    const context = await f.offers.generationContext(operator, "store-a", saved.id, "a");
    const text = JSON.stringify([context.title, context.description, context.ingredients, context.details]);
    expect(text).toContain(saved.draft.title); expect(text).toContain(persistedCaption);
    expect(text).toContain("Pizza A"); expect(text).toContain("Funghi e mozzarella"); expect(text).not.toContain("Indicazione locale non salvata");
    const theme = getClientThemeStyleVariables({ primary: "#112233", secondary: "#445566" });
    expect(context.palette).toEqual({ primary: theme["--pizzaos-color-primary"], secondary: theme["--pizzaos-color-secondary"] });
    expect(context).not.toHaveProperty("stock"); expect(context).not.toHaveProperty("priceCents");
  });

  it("il contesto AI richiede permessi della sede e rifiuta un prodotto diverso dal collegamento salvato", async () => {
    const f = await setup(); const saved = await f.draft();
    for (const actor of [customer, outsider]) await expect(f.offers.generationContext(actor, "store-a", saved.id, "a")).rejects.toMatchObject({ code: "forbidden" });
    await expect(f.offers.generationContext(null, "store-a", saved.id, "a")).rejects.toMatchObject({ code: "unauthorized" });
    await expect(f.offers.generationContext(operator, "store-a", saved.id, "b")).rejects.toBeTruthy();
    await f.offers.save(operator, "store-a", saved.id, { changes: { productId: { expected: "a", value: "b" } } });
    const context = await f.offers.generationContext(operator, "store-a", saved.id, "b");
    expect(JSON.stringify([context.title, context.description, context.ingredients, context.details])).toContain("Pizza B");
  });
  it("nega letture amministrative e scritture a cliente e operatore di altra sede", async () => {
    const f = await setup();
    for (const actor of [customer, outsider]) {
      await expect(f.offers.adminList(actor, "store-a")).rejects.toMatchObject({ code: "forbidden" });
      await expect(f.offers.create(actor, "store-a", { requestId: "denied" })).rejects.toMatchObject({ code: "forbidden" });
    }
    await expect(f.offers.adminList(null, "store-a")).rejects.toMatchObject({ code: "unauthorized" });
    expect(await f.offers.list("store-a")).toEqual([]);
  });

  it("creazione idempotente e bozza non visibile fino alla pubblicazione", async () => {
    const f = await setup();
    const first = await f.offers.create(operator, "store-a", { requestId: "stable-create" });
    const recovered = await f.offers.create(operator, "store-a", { requestId: "stable-create" });
    expect(recovered.id).toBe(first.id); expect((await f.offers.adminList(operator, "store-a")).items).toHaveLength(1);
    expect(await f.offers.list("store-a")).toEqual([]);
    const saved = await f.draft(); expect(await f.offers.list("store-a")).toEqual([]);
    await f.offers.publish(operator, "store-a", saved.id, { revision: saved.revision });
    expect(await f.offers.list("store-a")).toMatchObject([{ id: saved.id, title: saved.draft.title }]);
  });

  it("le modifiche alla bozza non cambiano la versione pubblicata", async () => {
    const f = await setup(); const saved = await f.published();
    const next = await f.offers.save(operator, "store-a", saved.id, { changes: { title: { expected: saved.draft.title, value: "Nuovo nome in bozza" } } });
    expect((await f.offers.context("store-a", saved.id)).promotion.title).toBe(saved.draft.title);
    await expect(f.offers.publish(operator, "store-a", saved.id, { revision: saved.revision })).rejects.toMatchObject({ code: "revision_conflict" });
    await f.offers.publish(operator, "store-a", saved.id, { revision: next.revision });
    expect((await f.offers.context("store-a", saved.id)).promotion.title).toBe("Nuovo nome in bozza");
  });

  it("due scritture indipendenti conservano entrambe le variazioni mentre lo stesso campo va in conflitto", async () => {
    const f = await setup(); const saved = await f.draft();
    await Promise.all([
      f.offers.save(operator, "store-a", saved.id, { changes: { title: { expected: saved.draft.title, value: "Titolo aggiornato" } } }),
      f.offers.save(operator, "store-a", saved.id, { changes: { caption: { expected: saved.draft.caption, value: "Didascalia aggiornata" } } }),
    ]);
    const current = (await f.offers.adminList(operator, "store-a")).items.find(item => item.id === saved.id)!;
    expect(current.draft).toMatchObject({ title: "Titolo aggiornato", caption: "Didascalia aggiornata" });
    await expect(f.offers.save(operator, "store-a", saved.id, { changes: { title: { expected: saved.draft.title, value: "Sovrascrittura superata" } } })).rejects.toMatchObject({ code: "revision_conflict" });
    expect((await f.offers.adminList(operator, "store-a")).items.find(item => item.id === saved.id)?.draft.title).toBe("Titolo aggiornato");
  });

  it("confronta oggetti senza dipendere dall’ordine delle chiavi e null rimuove un valore", async () => {
    const f = await setup(); const saved = await f.draft();
    const next = await f.offers.save(operator, "store-a", saved.id, { changes: { imagePosition: { expected: { y: .5, x: .5 }, value: { x: .25, y: .75 } },
      endsAt: { expected: null, value: "2030-01-02T00:00:00.000Z" } } });
    const cleared = await f.offers.save(operator, "store-a", saved.id, { changes: { endsAt: { expected: next.draft.endsAt, value: null } } });
    expect(cleared.draft.imagePosition).toEqual({ x: .25, y: .75 }); expect(cleared.draft.endsAt).toBeNull();
  });

  it("un riordino con expected superato non sovrascrive un altro riordino", async () => {
    const f = await setup(); await f.published(); await f.published(); await f.published();
    const initial = await f.offers.adminList(operator, "store-a"); const reversed = [...initial.homeOrder].reverse();
    await f.offers.reorder(operator, "store-a", { expected: initial.homeOrder, value: reversed });
    await expect(f.offers.reorder(operator, "store-a", { expected: initial.homeOrder, value: initial.homeOrder })).rejects.toMatchObject({ code: "revision_conflict" });
    expect((await f.offers.adminList(operator, "store-a")).homeOrder).toEqual(reversed);
  });

  it.each([{ kind: "percent" as const, value: 10001 }, { kind: "price" as const, value: -1 }, { kind: "fixed" as const, value: 1.5 }])("rifiuta condizioni economiche non valide %j", async offer => {
    const f = await setup(); const saved = await f.draft();
    await expect(f.offers.save(operator, "store-a", saved.id, { changes: { offer: { expected: saved.draft.offer, value: offer } } })).rejects.toMatchObject({ code: "invalid_input" });
  });
});

describe("promozioni attivabili: prezzo, identità e durata", () => {
  it.each([
    [{ kind: "price", value: 800 }, 900], [{ kind: "percent", value: 1000 }, 1900], [{ kind: "fixed", value: 500 }, 1600],
  ] as const)("applica %j alla sola base e conserva 100 cent di extra", async (offer, expected) => {
    const f = await setup(); const published = await f.published(offer);
    const activation = await f.activated(published, { ...line, optionIds: ["extra"] });
    expect(activation.line.promotionActivationId).toBe(activation.id);
    const quote = await f.service.quote(cart({ lines: [activation.line] }), customer);
    expect(quote.subtotalCents).toBe(expected); expect(quote.totalCents).toBe(expected);
  });

  it("applica coupon dopo l’offerta e non sconta la consegna", async () => {
    const f = await setup(); const published = await f.published(); const activation = await f.activated(published);
    await f.promotions.saveCoupon(operator, "store-a", coupon({ kind: "percent", value: 1000 }));
    const quote = await f.service.quote(cart({ lines: [activation.line], mode: "delivery", address: { text: "Sede", latitude: 45, longitude: 9 },
      benefits: { couponCodes: ["SCONTO"], redeemReward: false } }), customer);
    expect(quote.subtotalCents).toBe(720); expect(quote.deliveryCents).toBe(200); expect(quote.totalCents).toBe(920);
  });

  it("la sospensione ferma nuovi acquisti ma conserva il prezzo della conferma precedente", async () => {
    const f = await setup(); const published = await f.published(); const activation = await f.activated(published);
    await f.offers.suspend(operator, "store-a", published.id, { revision: published.revision }); f.advance(48 * 60 * 60 * 1000);
    expect(await f.offers.list("store-a")).toEqual([]);
    await expect(f.activated(published)).rejects.toBeTruthy();
    const context = await f.offers.activationContext({ actor: customer }, "store-a", activation.id);
    expect(context.promotion.offer).toEqual({ kind: "price", value: 800 });
    // Slot validity is intentionally unchanged here: context/grant recovery is not a stock reservation.
    expect(context.promotion.id).toBe(published.id);
  });

  it("ripete una risposta persa senza creare una seconda attivazione e ammette una nuova attivazione esplicita", async () => {
    const f = await setup(); const published = await f.published();
    const first = await f.activated(published, line, "stable-activation"); const retry = await f.activated(published, line, "stable-activation");
    expect(retry.id).toBe(first.id); const second = await f.activated(published, line, "another-activation"); expect(second.id).not.toBe(first.id);
    const quote = await f.service.quote(cart({ lines: [first.line, second.line] }), customer); expect(quote.subtotalCents).toBe(1600);
  });

  it("nega il riuso dello stesso identificativo con prodotti o condizioni diverse", async () => {
    const f = await setup(); const published = await f.published(); await f.activated(published, line, "stable-activation");
    await expect(f.activated(published, { ...line, notes: "Richiesta diversa" }, "stable-activation")).rejects.toBeTruthy();
  });

  it("non permette di usare l’attivazione di un altro cliente o di duplicarla nella stessa richiesta", async () => {
    const f = await setup(); const published = await f.published(); const activation = await f.activated(published);
    await expect(f.offers.activationContext({ actor: otherCustomer }, "store-a", activation.id)).rejects.toBeTruthy();
    await expect(f.service.quote(cart({ lines: [activation.line] }), otherCustomer)).rejects.toBeTruthy();
    await expect(f.service.quote(cart({ lines: [activation.line, activation.line] }), customer)).rejects.toBeTruthy();
    await expect(f.service.quote(cart({ lines: [{ ...activation.line, quantity: 2 }] }), customer)).rejects.toBeTruthy();
  });

  it("una scelta aggiuntiva ammessa conserva l’offerta senza rendere gratuiti gli extra", async () => {
    const f = await setup(); const published = await f.published(); const activation = await f.activated(published);
    await f.offers.suspend(operator, "store-a", published.id, { revision: published.revision });
    const quote = await f.service.quote(cart({ lines: [{ ...activation.line, optionIds: ["extra"] }] }), customer);
    expect(quote.subtotalCents).toBe(900);
  });

  it("consuma l’attivazione con l’ordine e non duplica un checkout ritentato", async () => {
    const f = await setup(); const published = await f.published(); const activation = await f.activated(published);
    const selected = cart({ lines: [activation.line] }); const request = await f.checkoutInput(selected);
    const first = await f.service.checkout(customer, request); const retry = await f.service.checkout(customer, request);
    expect(retry.order.id).toBe(first.order.id); expect(first.order.quote.subtotalCents).toBe(800);
    await expect(f.submit(selected)).rejects.toBeTruthy();
  });

  it("non modifica il prezzo del normale prodotto senza un’attivazione", async () => {
    const f = await setup(); await f.published(); const quote = await f.service.quote(cart(), customer); expect(quote.subtotalCents).toBe(2000);
  });

  it("una bozza non invalida il contesto pubblico, una nuova pubblicazione richiede conferma e un retry già riuscito conserva i termini", async () => {
    const f = await setup(); const published = await f.published(); const originalContext = await f.offers.context("store-a", published.id);
    const draft = await f.offers.save(operator, "store-a", published.id, { changes: { offer: { expected: published.draft.offer, value: { kind: "price", value: 700 } } } });
    expect((await f.offers.context("store-a", published.id)).promotion.revision).toBe(originalContext.promotion.revision);
    const first = await f.activated(published, line, "confirmed-before-republish");
    const next = await f.offers.publish(operator, "store-a", published.id, { revision: draft.revision });
    await expect(f.activated(published, line, "new-from-outdated-context")).rejects.toMatchObject({ code: "revision_conflict" });
    const recovered = await f.activated(published, line, "confirmed-before-republish"); expect(recovered).toEqual(first);
    await f.offers.suspend(operator, "store-a", published.id, { revision: next.revision });
    expect(await f.activated(published, line, "confirmed-before-republish")).toEqual(first);
  });

  it("un listino cambiato durante la configurazione richiede rilettura invece di congelare un prezzo diverso", async () => {
    const f = await setup(); const published = await f.published({ kind: "percent", value: 1000 });
    const previous = await f.offers.context("store-a", published.id); const catalog = await f.service.catalog("store-a", operator);
    await f.service.saveStore(operator, { ...catalog, products: catalog.products.map(product => product.id === "a" ? { ...product, priceCents: 2300 } : product) });
    await expect(f.activated(published, line, "old-catalog-intention")).rejects.toMatchObject({ code: "revision_conflict" });
    const current = await f.offers.context("store-a", published.id); expect(current.catalogRevision).not.toBe(previous.catalogRevision);
  });

  it.each(["failed", "cancelled"] as const)("l’esito provider %s prima dell’invio libera l’attivazione anche con offerta sospesa", async status => {
    const f = await setup(); const published = await f.published(); const activation = await f.activated(published);
    const selected = cart({ lines: [activation.line] }); const pending = await f.submit(selected, "card");
    expect(pending.order.status).toBe("pending_payment");
    await f.offers.suspend(operator, "store-a", published.id, { revision: published.revision });
    f.payments.settle(pending.order.providerIntentId!, status);
    await f.service.reconcile(customer, pending.order.id);
    expect((await f.service.quote(selected, customer)).subtotalCents).toBe(800);
    const replacement = await f.submit(selected, "cash"); expect(replacement.order.quote.subtotalCents).toBe(800);
  });

  it("annullare un ordine già inviato non rende l’attivazione riutilizzabile", async () => {
    const f = await setup(); const published = await f.published(); const activation = await f.activated(published);
    const selected = cart({ lines: [activation.line] }); const submitted = await f.submit(selected, "cash");
    await f.service.action(customer, submitted.order.id, { action: "cancel" });
    await expect(f.submit(selected, "cash")).rejects.toBeTruthy();
  });
});

describe("promozioni attivabili: catalogo e carrello condiviso", () => {
  it("permette il configuratore promozionale di un prodotto nascosto senza consentirne l’acquisto diretto", async () => {
    const f = await setup(); const menu = f.service.menu!; const workspace = await menu.workspace(operator, "store-a");
    const draft = { ...workspace.published, id: "hidden-offers", sections: [
      { id: "hidden", name: "Riservati", hidden: true, productIds: ["a"] },
      { id: "visible", name: "Menu", productIds: ["b", "cent"] },
    ] };
    const saved = await menu.saveDraft(operator, "store-a", workspace.revision, draft); await menu.publish(operator, "store-a", saved.revision, draft.id);
    await expect(f.service.quote(cart(), customer)).rejects.toMatchObject({ code: "product_unavailable" });
    const published = await f.published(); const context = await f.offers.context("store-a", published.id);
    expect(context.catalog.products.some(product => product.id === "a")).toBe(true);
    const activation = await f.activated(published); expect((await f.service.quote(cart({ lines: [activation.line] }), customer)).subtotalCents).toBe(800);
  });

  it("sospende la promozione con la pubblicazione del menu che elimina il riferimento", async () => {
    const f = await setup(); const published = await f.published(); const menu = f.service.menu!;
    const workspace = await menu.workspace(operator, "store-a"); const draft = {
      ...workspace.published, id: "without-offer-product", products: workspace.published.products.filter(product => product.id !== "a"),
      sections: workspace.published.sections.map(section => ({ ...section, productIds: section.productIds.filter(id => id !== "a") })),
    };
    const saved = await menu.saveDraft(operator, "store-a", workspace.revision, draft);
    const impact = await menu.previewPublication(operator, "store-a", saved.revision, draft.id);
    expect(impact.promotions).toEqual([{ id: published.id, title: published.draft.title }]);
    await expect(menu.publish(operator, "store-a", saved.revision, draft.id)).rejects.toMatchObject({ code: "revision_conflict" });
    await menu.publish(operator, "store-a", saved.revision, draft.id, impact.promotionRevision);
    expect(await f.offers.list("store-a")).toEqual([]);
    expect((await f.offers.adminList(operator, "store-a")).items.find(item => item.id === published.id)?.suspended).toBe(true);
  });

  it("usa il configuratore Menu/Box collegato e lascia le variazioni di scelta fuori dallo sconto base", async () => {
    const f = await setup(); const catalog = await f.service.catalog("store-a", operator);
    await f.service.saveStore(operator, { ...catalog, products: [...catalog.products, {
      id: "bundle", name: "Menu pizza", productType: "meal", description: "", priceCents: 1500, available: true, allergens: [], ingredients: {}, options: [],
      meal: { steps: [{ id: "pizza-choice", name: "Pizza", alternatives: [{ productId: "b", priceCents: 200 }] }] },
    }] });
    const draft = await f.draft({ kind: "price", value: 1000 });
    const configured = await f.offers.save(operator, "store-a", draft.id, { changes: { productId: { expected: "a", value: "bundle" } } });
    const published = await f.offers.publish(operator, "store-a", draft.id, { revision: configured.revision });
    const activation = await f.activated(published, { productId: "bundle", quantity: 1, notes: "", optionIds: [], mealSelections: [
      { stepId: "pizza-choice", productId: "b", removedIngredientIds: [], notes: "" },
    ] });
    const quote = await f.service.quote(cart({ lines: [activation.line] }), customer); expect(quote.subtotalCents).toBe(1200);
  });

  it("limita lo sconto alla cifra effettiva quando una variante Menu riduce il prezzo sotto l’offerta base", async () => {
    const f = await setup(); const catalog = await f.service.catalog("store-a", operator);
    await f.service.saveStore(operator, { ...catalog, products: [...catalog.products, {
      id: "bundle", name: "Menu con alternativa", productType: "meal", description: "", priceCents: 1000, available: true, allergens: [], ingredients: {}, options: [],
      meal: { steps: [{ id: "choice", name: "Scelta", alternatives: [{ productId: "b", priceCents: -500 }] }] },
    }] });
    const draft = await f.draft({ kind: "price", value: 300 });
    const saved = await f.offers.save(operator, "store-a", draft.id, { changes: { productId: { expected: "a", value: "bundle" } } });
    const published = await f.offers.publish(operator, "store-a", saved.id, { revision: saved.revision });
    const activation = await f.activated(published, { productId: "bundle", quantity: 1, notes: "", optionIds: [], mealSelections: [
      { stepId: "choice", productId: "b", removedIngredientIds: [], notes: "" },
    ] });
    const quote = await f.service.quote(cart({ lines: [activation.line] }), customer);
    expect(quote.subtotalCents).toBe(0); expect(quote.lines[0].promotion).toMatchObject({ originalUnitCents: 500, discountCents: 500 });
    expect(quote.lines[0].promotion!.originalUnitCents - quote.lines[0].promotion!.discountCents).toBe(quote.lines[0].unitCents);
  });

  it("un checkout individuale superato non consuma l’offerta trasferita nel frattempo al gruppo", async () => {
    const f = await setup(); const published = await f.published(); const activation = await f.activated(published);
    const stale = await f.checkoutInput(cart({ lines: [activation.line] }));
    const groups = createGroupOrderingService({ ...f.options, ordering: f.service }); const host = { actor: customer };
    const group = await groups.create(host, { storeId: "store-a", lines: [activation.line], idempotencyKey: "transfer-after-quote" });
    await expect(f.service.checkout(customer, stale)).rejects.toBeTruthy();
    const closed = await groups.close(host, group.id, { revision: group.revision });
    const quote = await groups.quote(host, group.id, { revision: closed.revision, fulfillment: { mode: "pickup", slotId: "slot", notes: "" } });
    expect(quote.quote.subtotalCents).toBe(800);
  });

  it("trasferisce un’attivazione personale al gruppo e mantiene l’offerta fino al saldo finale", async () => {
    const f = await setup(); const published = await f.published(); const activation = await f.activated(published);
    const groups = createGroupOrderingService({ ...f.options, ordering: f.service });
    const access = { actor: customer }; const group = await groups.create(access, { storeId: "store-a", lines: [activation.line], idempotencyKey: "transfer-promo" });
    await f.offers.suspend(operator, "store-a", published.id, { revision: published.revision });
    const closed = await groups.close(access, group.id, { revision: group.revision });
    const quoted = await groups.quote(access, group.id, { revision: closed.revision, fulfillment: { mode: "pickup", slotId: "slot", notes: "" } });
    expect(quoted.quote.subtotalCents).toBe(800);
  });

  it("ciascun partecipante attiva la propria offerta e il saldo non ricalcola l’anticipo pagato", async () => {
    const f = await setup(); const published = await f.published(); const groups = createGroupOrderingService({ ...f.options, ordering: f.service });
    const host = { actor: customer }; const guest = { actor: otherCustomer }; const group = await groups.create(host, { storeId: "store-a", lines: [], idempotencyKey: "group-promos" });
    const joined = await groups.join(guest, group.id, { inviteToken: group.inviteToken! });
    const guestActivation = await f.offers.activate(guest, "store-a", published.id, { expectedRevision: (await f.offers.context("store-a", published.id)).promotion.revision, expectedCatalogRevision: (await f.offers.context("store-a", published.id)).catalogRevision, requestId: "guest-promo", line, groupId: group.id });
    const withGuestLine = await groups.replaceLines(guest, group.id, { participantId: joined.participantId!, revision: joined.revision, lines: [guestActivation.line] });
    f.payments.createStatus = "paid";
    const paid = await groups.payShare(guest, group.id, { revision: withGuestLine.revision, idempotencyKey: "pay-promo" });
    expect(paid.payment.amountCents).toBe(800);
    const hostActivation = await f.offers.activate(host, "store-a", published.id, { expectedRevision: (await f.offers.context("store-a", published.id)).promotion.revision, expectedCatalogRevision: (await f.offers.context("store-a", published.id)).catalogRevision, requestId: "host-promo", line, groupId: group.id });
    const withHostLine = await groups.replaceLines(host, group.id, { participantId: group.participantId!, revision: paid.group.revision, lines: [hostActivation.line] });
    await f.offers.suspend(operator, "store-a", published.id, { revision: published.revision });
    const closed = await groups.close(host, group.id, { revision: withHostLine.revision });
    const quoted = await groups.quote(host, group.id, { revision: closed.revision, fulfillment: { mode: "pickup", slotId: "slot", notes: "" } });
    expect(quoted.prepaidCents).toBe(800); expect(quoted.remainingCents).toBe(800);
  });

  it("il creatore legge il contesto congelato del partecipante senza poter riattribuire l’offerta a sé", async () => {
    const f = await setup(); const published = await f.published(); const groups = createGroupOrderingService({ ...f.options, ordering: f.service });
    const host = { actor: customer }; const guest = { actor: otherCustomer }; const group = await groups.create(host, { storeId: "store-a", lines: [], idempotencyKey: "group-edit" });
    const joined = await groups.join(guest, group.id, { inviteToken: group.inviteToken! });
    const activation = await f.offers.activate(guest, "store-a", published.id, { expectedRevision: (await f.offers.context("store-a", published.id)).promotion.revision, expectedCatalogRevision: (await f.offers.context("store-a", published.id)).catalogRevision, requestId: "guest-edit-promo", line, groupId: group.id });
    const current = await groups.replaceLines(guest, group.id, { participantId: joined.participantId!, revision: joined.revision, lines: [activation.line] });
    await f.offers.suspend(operator, "store-a", published.id, { revision: published.revision });
    const context = await f.offers.activationContext(host, "store-a", activation.id);
    expect(context.promotion.id).toBe(published.id); expect(context.promotion.offer).toEqual({ kind: "price", value: 800 });
    const edited = await groups.replaceLines(host, group.id, { participantId: joined.participantId!, revision: current.revision,
      lines: [{ ...activation.line, optionIds: ["extra"] }] });
    expect(edited.participants.find(participant => participant.id === joined.participantId)?.lines[0].optionIds).toEqual(["extra"]);
    await expect(groups.replaceLines(host, group.id, { participantId: group.participantId!, revision: edited.revision, lines: [activation.line] })).rejects.toBeTruthy();
  });
});
