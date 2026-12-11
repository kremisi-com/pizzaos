// @vitest-environment node
// Independent acceptance tests derived from the approved requirements and HTTP contract.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance, FastifyRequest, LightMyRequestResponse } from "fastify";
import type {
  GroupPaymentResult, GroupQuote, GroupSnapshot, IndividualActor, IndividualAdditionQuote, IndividualCart,
  IndividualOrder, IndividualProduct, IndividualQuote, IndividualStore, MenuDraft, MenuWorkspace,
  PublicStorePromotion, StorePromotion, StorePromotionCollection,
} from "@pizzaos/domain";
import { registerGroupOrderingRoutes } from "./group/group-http";
import { createGroupOrderingService } from "./group/group-service";
import { createDiagnostics } from "./diagnostics";
import { buildOrderingApp } from "./http-app";
import type { OrderingPayments, OrderingRepository, OrderingState } from "./ordering-contract";
import { createOrderingService } from "./ordering-service";
import { createStorePromotionsService } from "./store-promotions";
import { registerStorePromotionRoutes } from "./store-promotions/http";

const customer = { id: "cliente", name: "Cliente", email: "cliente@example.test" };
const otherCustomer = { id: "altro-cliente", name: "Altro cliente", email: "altro-cliente@example.test" };
const romeOperator = { id: "operatore-roma", name: "Operatore Roma", email: "roma@example.test" };
const turinOperator = { id: "operatore-torino", name: "Operatore Torino", email: "torino@example.test" };
const base = "/v1/pilot";
const origin = "https://ordering.example.test";
const phone = "+393331234567";
const menuPath = `${base}/stores/roma/menu-admin`;
const restrictedImageId = "foto-riservata";
const restrictedImage = {
  type: "image/png",
  bytes: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOY5qYMAAJ1AQAHRHR7AAAAAElFTkSuQmCC", "base64"),
};
const enable = { expected: false, value: true };
const disable = { expected: true, value: false };
const defaults = { blacklist: false, goldenlist: false, tagIds: [] };
const classificationPath = (storeId = "roma") => `${base}/stores/${storeId}/customer-classification`;
const customerPath = (storeId = "roma", accountId = customer.id) => `${classificationPath(storeId)}/customers/${accountId}`;
const tagPath = (tagId = "abituali") => `${classificationPath()}/tags/${tagId}`;

const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });

type Classification = { blacklist: boolean; goldenlist: boolean; tagIds: string[] };
type ClassificationState = { customers: Record<string, Classification>; tags: unknown };
type Catalog = IndividualStore & { cashAllowed?: boolean };
type CheckoutResult = { order: IndividualOrder };

function success<T>(response: LightMyRequestResponse): T {
  expect(response.statusCode, response.body).toBe(200);
  return response.json<T>();
}

function rejection(response: LightMyRequestResponse, code: string) {
  expect(response.statusCode, response.body).toBeGreaterThanOrEqual(400);
  expect(response.json()).toMatchObject({ code });
}

function product(id: string, priceCents = 600): IndividualProduct {
  return {
    id, name: id, description: "", priceCents, available: true, productType: "product",
    ingredients: {}, allergens: [], options: [],
  };
}

function store(id: string, name: string): IndividualStore {
  return {
    id, name, latitude: 41.9, longitude: 12.5, acceptingOrders: true, timeZone: "Europe/Rome",
    deliveryBands: [], ingredients: [], products: [product("margherita"), product("assaggio", 0)],
    slots: [{ id: "pranzo", startsAt: "2030-01-01T13:00:00Z", capacity: 30 }],
  };
}

function cart(productId = "margherita", storeId = "roma"): IndividualCart {
  return { storeId, mode: "pickup", slotId: "pranzo", notes: "", lines: [{ productId, quantity: 1, optionIds: [], notes: "" }] };
}

function fixture() {
  let serial = 0;
  let state: OrderingState = {
    stores: { roma: store("roma", "Roma"), torino: store("torino", "Torino") },
    memberships: [{ storeId: "roma", email: romeOperator.email }, { storeId: "torino", email: turinOperator.email }],
    orders: {}, idempotency: {}, events: [], cursor: 0,
  };
  let queue: Promise<unknown> = Promise.resolve();
  const repository: OrderingRepository = {
    transact(work) {
      const result = queue.then(async () => {
        const draft = structuredClone(state);
        const value = await work(draft);
        state = draft;
        return structuredClone(value);
      });
      queue = result.catch(() => undefined);
      return result;
    },
  };
  const now = () => new Date("2030-01-01T12:00:00Z");
  const id = () => `classification-${++serial}`;
  const createPayment = vi.fn(async () => ({ id: id(), status: "paid" as const }));
  const payments: OrderingPayments = {
    create: createPayment,
    read: async intentId => ({ id: intentId, status: "paid" }),
    cancel: async intentId => ({ id: intentId, status: "cancelled" }),
    refund: async () => ({ id: id(), status: "succeeded" }),
    readRefund: async refundId => ({ id: refundId, status: "succeeded" }),
  };
  const diagnostics = createDiagnostics({ level: "silent" });
  const menuImages = {
    async save() { throw new Error("Caricamento non previsto dalla fixture"); },
    async get(storeId: string, imageId: string) {
      return storeId === "roma" && imageId === restrictedImageId ? restrictedImage : null;
    },
  };
  const options = { repository, superadminEmails: [], now, id, payments, diagnostics, storeImages: menuImages };
  const service = createOrderingService(options);
  const actors = [customer, otherCustomer, romeOperator, turinOperator];
  const authenticate = async (request: FastifyRequest) => actors.find(actor => actor.id === request.headers["x-test-account"]) ?? null;
  const app = buildOrderingApp({ service, authenticate, diagnostics, menuImages });
  apps.push(app);
  const groups = createGroupOrderingService({ repository, ordering: service, payments, now, id });
  registerGroupOrderingRoutes(app, { groups, authenticate });
  const offers = createStorePromotionsService(options);
  registerStorePromotionRoutes(app, { offers, authenticate });

  const request = (method: "GET" | "POST" | "PUT" | "PATCH", url: string, actor: IndividualActor | null, payload?: object) =>
    app.inject({ method, url, payload, headers: { origin, "x-pizzaos-origin": origin, "x-test-account": actor?.id ?? "" } });
  const read = async (storeId = "roma", actor = romeOperator) =>
    success<ClassificationState>(await request("GET", classificationPath(storeId), actor));
  const quote = async (value: IndividualCart, actor = customer) =>
    success<IndividualQuote>(await request("POST", `${base}/quote`, actor, { cart: value }));
  const checkout = (
    value: IndividualCart, quoted: IndividualQuote, idempotencyKey: string,
    actor = customer, method: "cash" | "card" = "cash",
  ) => request("POST", `${base}/checkouts`, actor, { cart: value, fingerprint: quoted.fingerprint, phone, method, idempotencyKey });
  const catalog = async (actor: IndividualActor | null, storeId = "roma") =>
    success<Catalog>(await request("GET", `${base}/stores/${storeId}`, actor));

  async function connect(storeId = "roma", actor = customer) {
    const value = cart("margherita", storeId);
    const quoted = await quote(value, actor);
    const key = `collegamento-${storeId}-${actor.id}`;
    const result = await checkout(value, quoted, key, actor);
    return { order: success<CheckoutResult>(result).order, retry: () => checkout(value, quoted, key, actor) };
  }

  async function saveDraft(draft: MenuDraft) {
    const before = success<MenuWorkspace>(await request("GET", menuPath, romeOperator));
    return request("PUT", `${menuPath}/drafts`, romeOperator, {
      revision: before.revision, draft,
    });
  }

  async function publish(draft: MenuDraft) {
    const saved = success<MenuWorkspace>(await saveDraft(draft));
    return success<MenuWorkspace>(await request("POST", `${menuPath}/publish`, romeOperator, {
      revision: saved.revision, draftId: draft.id,
    }));
  }

  return { request, read, quote, checkout, catalog, connect, saveDraft, publish, createPayment };
}

function reservedDraft(): MenuDraft {
  const reserved = { ...product("riservata"), goldenOnly: true };
  return {
    id: "menu-con-prodotto-riservato", name: "Menu",
    products: [product("margherita"), reserved],
    sections: [{ id: "pizze", name: "Pizze", productIds: ["margherita", reserved.id] }],
  };
}

describe("classificazione clienti: contratto amministrativo HTTP", () => {
  it("applica aggiornamenti indipendenti, rifiuta l'intero batch obsoleto e recupera un retry", async () => {
    const f = fixture();
    await f.connect();
    const before = await f.read();
    expect(before.customers[customer.id] ?? defaults).toEqual(defaults);
    const responses = await Promise.all([
      f.request("PATCH", customerPath(), romeOperator, { blacklist: enable }),
      f.request("PATCH", customerPath(), romeOperator, { goldenlist: enable }),
    ]);
    responses.forEach(response => success(response));
    const both = { ...defaults, blacklist: true, goldenlist: true };
    expect((await f.read()).customers[customer.id]).toEqual(both);

    const stale = await f.request("PATCH", customerPath(), romeOperator, {
      blacklist: { expected: false, value: false }, goldenlist: disable,
    });
    expect(stale.statusCode, stale.body).toBe(409);
    expect((await f.read()).customers[customer.id]).toEqual(both);

    success(await f.request("PATCH", customerPath(), romeOperator, { blacklist: enable }));
    expect((await f.read()).customers[customer.id]).toEqual(both);
  });

  it("isola i permessi e lo stato per sede e rifiuta l'account senza un collegamento", async () => {
    const f = fixture();
    await f.connect("roma");
    await f.connect("torino");
    await f.connect("torino", otherCustomer);

    expect((await f.request("GET", classificationPath(), null)).statusCode).toBe(401);
    expect((await f.request("GET", classificationPath(), customer)).statusCode).toBe(403);
    expect((await f.request("GET", classificationPath("torino"), romeOperator)).statusCode).toBe(403);
    expect((await f.request("PATCH", customerPath("torino"), romeOperator, { blacklist: enable })).statusCode).toBe(403);
    expect((await f.request("PUT", tagPath(), turinOperator, { expected: null, value: "Abituali" })).statusCode).toBe(403);
    const unrelated = await f.request("PATCH", customerPath("roma", otherCustomer.id), romeOperator, { goldenlist: enable });
    expect(unrelated.statusCode, unrelated.body).toBeGreaterThanOrEqual(400);
    expect((await f.read()).customers[otherCustomer.id]).toBeUndefined();

    success(await f.request("PATCH", customerPath("roma"), romeOperator, { blacklist: enable }));
    success(await f.request("PATCH", customerPath("torino"), turinOperator, { goldenlist: enable }));
    expect((await f.read()).customers[customer.id]).toEqual({ ...defaults, blacklist: true });
    expect((await f.read("torino", turinOperator)).customers[customer.id]).toEqual({ ...defaults, goldenlist: true });
  });

  it("conserva l'associazione per ID durante la rinomina e la rimuove al momento dell'eliminazione", async () => {
    const f = fixture();
    await f.connect();
    const initialTags = (await f.read()).tags;
    const tagId = "abituali";
    const tag = (expected: string | null, value: string | null) =>
      f.request("PUT", tagPath(tagId), romeOperator, { expected, value });

    success(await tag(null, "Abituali"));
    success(await f.request("PATCH", customerPath(), romeOperator, { tags: { [tagId]: enable } }));
    const renames = await Promise.all([tag("Abituali", "Clienti fedeli"), tag("Abituali", "Clienti storici")]);
    expect(renames.map(response => response.statusCode).sort()).toEqual([200, 409]);
    const winningName = renames[0]?.statusCode === 200 ? "Clienti fedeli" : "Clienti storici";
    expect((await f.read()).customers[customer.id]).toEqual({ ...defaults, tagIds: [tagId] });

    success(await tag("Abituali", winningName));
    success(await tag(winningName, null));
    success(await tag(winningName, null));
    const after = await f.read();
    expect(after.tags).toEqual(initialTags);
    expect(after.customers[customer.id] ?? defaults).toEqual(defaults);
  });
});

describe("classificazione clienti: contratto HTTP di ordinazione", () => {
  it("rivalida il contante dopo il preventivo, preserva i retry e conferma un totale a zero", async () => {
    const f = fixture();
    const { order: admitted, retry } = await f.connect();
    const value = cart();
    const quoted = await f.quote(value);
    const staleAddition = success<IndividualAdditionQuote>(await f.request(
      "POST", `${base}/orders/${admitted.id}/additions/quote`, customer, { lines: value.lines },
    ));

    success(await f.request("PATCH", customerPath(), romeOperator, { blacklist: enable }));
    expect((await f.catalog(customer)).cashAllowed).toBe(false);
    expect((await f.catalog(otherCustomer)).cashAllowed).not.toBe(false);
    expect((await f.catalog(customer, "torino")).cashAllowed).not.toBe(false);
    rejection(await f.checkout(value, quoted, "contanti-dopo-preventivo"), "online_payment_required");
    rejection(await f.request("POST", `${base}/orders/${admitted.id}/additions`, customer, {
      lines: value.lines, fingerprint: staleAddition.fingerprint, idempotencyKey: "aggiunte-dopo-preventivo",
    }), "online_payment_required");
    const replay = success<CheckoutResult>(await retry());
    expect(replay.order.id).toBe(admitted.id);

    const free = cart("assaggio");
    const freeQuote = await f.quote(free);
    expect(freeQuote.totalCents).toBe(0);
    const freeOrder = success<CheckoutResult>(await f.checkout(free, freeQuote, "totale-zero")).order;
    expect(freeOrder.providerIntentId).toBeNull();
    expect(f.createPayment).not.toHaveBeenCalled();

    const card = success<CheckoutResult>(await f.checkout(value, await f.quote(value), "carta", customer, "card"));
    expect(card.order.method).toBe("card");
    expect(f.createPayment).toHaveBeenCalledOnce();
  });

  it("mostra e vende il prodotto pubblicato soltanto a Goldenlist, poi conserva il checkout già ammesso", async () => {
    const f = fixture();
    await f.connect();
    await f.publish(reservedDraft());
    const value = cart("riservata");
    for (const actor of [null, customer, otherCustomer]) {
      const catalog = await f.catalog(actor);
      expect(catalog.products.map(item => item.id)).toEqual(["margherita"]);
      expect(catalog.menu?.sections.flatMap(section => section.productIds)).toEqual(["margherita"]);
      rejection(await f.request("POST", `${base}/quote`, actor, { cart: value }), "product_unavailable");
    }

    success(await f.request("PATCH", customerPath(), romeOperator, { goldenlist: enable }));
    const allowed = await f.catalog(customer);
    expect(allowed.products.map(item => item.id)).toContain("riservata");
    expect(allowed.menu?.sections.flatMap(section => section.productIds)).toContain("riservata");
    const quoted = await f.quote(value);
    const admitted = success<CheckoutResult>(await f.checkout(value, quoted, "ordine-riservato")).order;
    expect(admitted.cart.lines).toEqual(value.lines);
    success(await f.request("PATCH", customerPath(), romeOperator, { goldenlist: disable }));

    rejection(await f.checkout(value, quoted, "ordine-riservato-nuovo"), "product_unavailable");
    const replay = success<CheckoutResult>(await f.checkout(value, quoted, "ordine-riservato")).order;
    expect(replay.id).toBe(admitted.id);
    expect(replay.cart.lines).toEqual(value.lines);
  });

  it("applica la Goldenlist anche a foto, abbinamenti e componenti selezionati", async () => {
    const f = fixture();
    await f.connect();
    const draft = reservedDraft();
    const suggested = { ...draft.products[0]!, pairingProductIds: ["riservata"] };
    const reserved = { ...draft.products[1]!, imageId: restrictedImageId };
    const meal: IndividualProduct = {
      ...product("menu-pranzo"), goldenOnly: true, productType: "meal", meal: { steps: [{
        id: "portata", name: "Portata",
        alternatives: [{ productId: suggested.id, priceCents: 0 }, { productId: reserved.id, priceCents: 0 }],
      }] },
    };
    const sections = [{ id: "pizze", name: "Pizze", productIds: [suggested.id, reserved.id, meal.id] }];
    const invalidDraft = { ...draft, id: "menu-con-riferimento-inaccessibile", sections, products: [
      suggested, reserved, { ...meal, goldenOnly: false },
    ] };
    const saveInvalid = await f.saveDraft(invalidDraft);
    const denied = saveInvalid.statusCode < 400
      ? await f.request("POST", `${menuPath}/publish`, romeOperator, {
        revision: success<MenuWorkspace>(saveInvalid).revision, draftId: invalidDraft.id,
      })
      : saveInvalid;
    expect(denied.statusCode, denied.body).toBe(400);
    expect((await f.catalog(null)).products.map(item => item.id)).not.toContain(meal.id);
    await f.publish({
      ...draft, products: [suggested, reserved, meal], sections,
    });
    const imagePath = `${base}/stores/roma/menu-images/${restrictedImageId}`;
    const value = cart("menu-pranzo");
    value.lines[0]!.mealSelections = [{ stepId: "portata", productId: reserved.id, removedIngredientIds: [], notes: "" }];

    for (const actor of [null, customer, otherCustomer]) {
      expect(JSON.stringify(await f.catalog(actor))).not.toContain(reserved.id);
      expect([401, 403, 404]).toContain((await f.request("GET", imagePath, actor)).statusCode);
      rejection(await f.request("POST", `${base}/quote`, actor, { cart: value }), "product_unavailable");
    }

    success(await f.request("PATCH", customerPath(), romeOperator, { goldenlist: enable }));
    const image = await f.request("GET", imagePath, customer);
    expect(image.statusCode, image.body).toBe(200);
    expect(image.rawPayload).toEqual(restrictedImage.bytes);
    expect(image.headers["cache-control"]).toMatch(/private|no-store/i);
    expect((await f.quote(value)).lines[0]?.composition?.mealSteps).toEqual(
      expect.arrayContaining([expect.objectContaining({ productId: reserved.id })]),
    );
    success(await f.request("PATCH", customerPath(), romeOperator, { goldenlist: disable }));
    expect([401, 403, 404]).toContain((await f.request("GET", imagePath, customer)).statusCode);
  });

  it("sospende l'offerta pubblica quando il prodotto diventa riservato e ne impedisce la ripubblicazione", async () => {
    const f = fixture();
    await f.connect();
    const draft = reservedDraft();
    await f.publish({ ...draft, id: "menu-pubblico", products: [product("margherita"), product("riservata")] });
    const offersPath = `${base}/stores/roma/offers`;
    const title = "Offerta in vetrina";
    const created = success<StorePromotion>(await f.request("POST", `${offersPath}/admin`, romeOperator, {
      requestId: "offerta-in-vetrina",
    }));
    const saved = success<StorePromotion>(await f.request("PATCH", `${offersPath}/${created.id}/admin`, romeOperator, {
      changes: {
        title: { expected: created.draft.title, value: title },
        productId: { expected: created.draft.productId, value: "riservata" },
        offer: { expected: created.draft.offer, value: { kind: "price", value: 500 } },
      },
    }));
    const publishPath = `${offersPath}/${saved.id}/publish`;
    success(await f.request("POST", publishPath, romeOperator, { revision: saved.revision }));
    const publicOffers = async (actor: IndividualActor | null) =>
      success<PublicStorePromotion[]>(await f.request("GET", offersPath, actor));
    expect(await publicOffers(null)).toContainEqual(expect.objectContaining({ id: saved.id }));

    success(await f.request("PATCH", customerPath(), romeOperator, { goldenlist: enable }));
    const menu = success<MenuWorkspace>(await f.saveDraft(draft));
    const publish = { revision: menu.revision, draftId: draft.id };
    const impact = success<{ promotions: Array<{ id: string; title: string }>; promotionRevision: string }>(
      await f.request("POST", `${menuPath}/publication-preview`, romeOperator, publish),
    );
    expect(impact.promotions).toEqual([{ id: saved.id, title }]);
    expect((await f.request("POST", `${menuPath}/publish`, romeOperator, publish)).statusCode).toBe(409);
    expect(await publicOffers(null)).toContainEqual(expect.objectContaining({ id: saved.id }));
    success(await f.request("POST", `${menuPath}/publish`, romeOperator, { ...publish, promotionRevision: impact.promotionRevision }));

    for (const actor of [null, customer, otherCustomer]) {
      expect((await publicOffers(actor)).map(offer => offer.id)).not.toContain(saved.id);
      expect((await f.request("GET", `${offersPath}/${saved.id}/context`, actor)).statusCode).toBeGreaterThanOrEqual(400);
    }
    const administration = success<StorePromotionCollection>(await f.request("GET", `${offersPath}/admin`, romeOperator));
    const suspended = administration.items.find(offer => offer.id === saved.id);
    expect(suspended).toMatchObject({ suspended: true, published: { productId: "riservata" } });
    expect((await f.request("POST", publishPath, romeOperator, { revision: suspended?.revision })).statusCode).toBe(400);
  });

  it("rifiuta il prodotto riservato nel gruppo anche quando l'organizzatore è in Goldenlist", async () => {
    const f = fixture();
    await f.connect();
    await f.publish(reservedDraft());
    success(await f.request("PATCH", customerPath(), romeOperator, { goldenlist: enable }));
    const value = cart("riservata");
    const created = await f.request("POST", `${base}/groups`, customer, {
      storeId: value.storeId, lines: value.lines, idempotencyKey: "gruppo-riservato",
    });
    if (created.statusCode >= 400) {
      rejection(created, "product_unavailable");
      return;
    }
    const group = success<GroupSnapshot>(created);
    const closedResponse = await f.request("POST", `${base}/groups/${group.id}/close`, customer, { revision: group.revision });
    if (closedResponse.statusCode >= 400) {
      rejection(closedResponse, "product_unavailable");
      return;
    }
    const closed = success<GroupSnapshot>(closedResponse);
    const fulfillment = { mode: "pickup", slotId: value.slotId, notes: "" };
    const quotedResponse = await f.request("POST", `${base}/groups/${group.id}/quote`, customer, { revision: closed.revision, fulfillment });
    if (quotedResponse.statusCode >= 400) {
      rejection(quotedResponse, "product_unavailable");
      return;
    }
    const quoted = success<GroupQuote>(quotedResponse);
    rejection(await f.request("POST", `${base}/groups/${group.id}/checkout`, customer, {
      revision: quoted.revision, fingerprint: quoted.quote.fingerprint, fulfillment, phone, method: "cash", idempotencyKey: "checkout-gruppo-riservato",
    }), "product_unavailable");
  });

  it.each([
    { title: "organizzatore", restricted: customer, prepaid: false, allowed: false },
    { title: "partecipante con quota scoperta", restricted: otherCustomer, prepaid: false, allowed: false },
    { title: "partecipante con quota pagata", restricted: otherCustomer, prepaid: true, allowed: true },
  ])("applica la regola del contante al saldo gruppo con $title in Blacklist", async ({ restricted, prepaid, allowed }) => {
    const f = fixture();
    await f.connect("roma", restricted);
    const value = cart();
    const created = success<GroupSnapshot>(await f.request("POST", `${base}/groups`, customer, {
      storeId: value.storeId, lines: value.lines, idempotencyKey: "gruppo-contanti",
    }));
    const groupPath = `${base}/groups/${created.id}`;
    const joined = success<GroupSnapshot>(await f.request("POST", `${groupPath}/join`, otherCustomer, {
      inviteToken: created.inviteToken, lines: value.lines, idempotencyKey: "partecipa-contanti",
    }));
    let revision = joined.revision;
    if (prepaid) {
      const paid = success<GroupPaymentResult>(await f.request("POST", `${groupPath}/pay-share`, otherCustomer, {
        revision, idempotencyKey: "anticipo-carta",
      }));
      expect(paid.payment).toMatchObject({ status: "paid", amountCents: 600 });
      revision = paid.group.revision;
    }

    const closed = success<GroupSnapshot>(await f.request("POST", `${groupPath}/close`, customer, { revision }));
    const fulfillment = { mode: "pickup", slotId: value.slotId, notes: "" };
    const quoted = success<GroupQuote>(await f.request("POST", `${groupPath}/quote`, customer, {
      revision: closed.revision, fulfillment,
    }));
    success(await f.request("PATCH", customerPath("roma", restricted.id), romeOperator, { blacklist: enable }));
    const response = await f.request("POST", `${groupPath}/checkout`, customer, {
      revision: quoted.revision, fingerprint: quoted.quote.fingerprint, fulfillment, phone, method: "cash",
      idempotencyKey: "saldo-contanti",
    });
    if (allowed) {
      const { order } = success<CheckoutResult>(response);
      expect(order.settlement).toMatchObject({ prepaidCents: 600, cashDueCents: 600 });
      expect(f.createPayment).toHaveBeenCalledOnce();
    } else {
      rejection(response, "online_payment_required");
      expect(f.createPayment).not.toHaveBeenCalled();
    }
  });
});
