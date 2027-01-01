import { afterEach, describe, expect, it, vi } from "vitest";
import type { GroupOrderingApi, GroupSnapshot, IndividualApi, IndividualCart, IndividualStore } from "@pizzaos/domain";
import { appendSharedCartLines, recoverSharedCartAppend, openSharedCart, readSharedCartStoreId, resetIndividualCart, SharedCartTransferConfirmation } from "../composition/shared-cart-bootstrap";
import { readIndividualDraft, writeIndividualDraft } from "../features/individual-ordering/draft";

const store: IndividualStore = { id: "store", name: "Sede", latitude: 45, longitude: 9, acceptingOrders: true, ingredients: [], products: [], slots: [], deliveryBands: [] };
const cart: IndividualCart = { storeId: "store", mode: "delivery", slotId: "evening", flexibleSlotId: "later", notes: "Citofono 3", address: { text: "Via Roma 1", latitude: 45, longitude: 9, coordinatesAt: Date.now() }, benefits: { couponCodes: ["CENA"], redeemReward: false },
  lines: [{ productId: "pizza", quantity: 2, optionIds: ["olive"], notes: "Ben cotta", selections: [{ optionId: "basil", quantity: 2 }] }] };
const group: GroupSnapshot = { id: "group", name: "Basilico Vivace", storeId: "store", role: "host", participantId: "host", revision: 1, status: "open", inviteToken: "invitation", participants: [{ id: "host", name: "Basilico Allegro", host: true, lines: cart.lines }] };
const unexpected = async (): Promise<never> => { throw new Error("Unexpected call"); };
function ports() {
  const individualApi: IndividualApi = { stores: vi.fn(async () => [store]), session: unexpected, catalog: unexpected, quote: unexpected, checkout: unexpected, orders: unexpected,
    reconcile: unexpected, action: unexpected, notes: unexpected, saveStore: unexpected, invite: unexpected };
  const api: GroupOrderingApi = { context: vi.fn(async () => ({ activeId: null, groups: [] })), transfer: vi.fn(async () => group), leave: vi.fn(async () => ({ activeId: null, groups: [] })), cancel: vi.fn(async () => ({ ...group, status: "cancelled" as const })),
    create: vi.fn(async () => group), read: vi.fn(async () => group), join: vi.fn(async groupId => ({ ...group, id: groupId, role: "participant" as const, participantId: "guest" })),
    rename: unexpected, replaceLines: unexpected, removeParticipant: unexpected, close: unexpected, quote: unexpected, checkout: unexpected, recover: unexpected,
    payShare: unexpected, reconcileShare: unexpected, refundShare: unexpected };
  return { api, individualApi };
}
afterEach(() => { localStorage.clear(); sessionStorage.clear(); vi.restoreAllMocks(); });

describe("trasferimento del carrello condiviso", () => {
  it("riprende in memoria lo stesso trasferimento se lo storage è negato e la risposta è persa", async () => {
    const { api } = ports();
    const denied = () => { throw new DOMException("Denied", "SecurityError"); };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(denied);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(denied);
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(denied);
    vi.mocked(api.transfer).mockRejectedValueOnce(new Error("Risposta persa"));
    await expect(appendSharedCartLines(api, group, cart.lines, "storage-denied")).rejects.toThrow("Risposta persa");
    await expect(recoverSharedCartAppend(api, group.storeId)).resolves.toBe(true);
    expect(vi.mocked(api.transfer).mock.calls[1]).toEqual(vi.mocked(api.transfer).mock.calls[0]);
    await expect(recoverSharedCartAppend(api, group.storeId)).resolves.toBe(false);
  });

  it("richiede di confermare i prezzi del gruppo e scarta una conferma superata", async () => {
    const { api, individualApi } = ports();
    const token = "1b67718a-26cb-4fa9-afea-e1d9cff38967";
    const draft: IndividualCart = { ...cart, priceToken: token, lines: [{ productId: "pizza", optionIds: [], quantity: 2, notes: "Ben cotta" }] };
    const priced = (priceCents: number): IndividualStore => ({ ...store, products: [{ id: "pizza", name: "Margherita", description: "",
      priceCents, available: true, allergens: [], ingredients: {}, options: [] }] });
    const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
    individualApi.catalog = vi.fn(async () => priced(1000));
    individualApi.cartPrices = vi.fn(async () => ({ catalog: priced(800), revision: "source", expiresAt, canExtend: true, reviewRequired: false, changes: [] }));
    writeIndividualDraft(localStorage, draft);
    const invited = (amount: number): GroupSnapshot => ({ ...group, role: "visitor", participantId: null,
      prices: { catalog: priced(amount), revision: String(amount), expiresAt, canExtend: true, reviewRequired: false, changes: [] } });
    vi.mocked(api.read).mockResolvedValue(invited(1000));
    const first = await openSharedCart(api, individualApi, group.id, "invitation").catch((failure: unknown) => failure);
    expect(first).toBeInstanceOf(SharedCartTransferConfirmation);
    if (!(first instanceof SharedCartTransferConfirmation)) return;
    expect(first.review?.prices).toEqual([{ lineIndex: 0, name: "Margherita", before: 800, after: 1000 }]);
    expect(api.join).not.toHaveBeenCalled();
    vi.mocked(api.read).mockResolvedValue(invited(1100));
    const second = await openSharedCart(api, individualApi, group.id, "invitation", first).catch((failure: unknown) => failure);
    expect(second).toBeInstanceOf(SharedCartTransferConfirmation);
    if (!(second instanceof SharedCartTransferConfirmation)) return;
    await openSharedCart(api, individualApi, group.id, "invitation", second);
    expect(api.join).toHaveBeenCalledWith(group.id, expect.objectContaining({ priceRevision: "1100", expectedPrices: [1100], lines: draft.lines }));
    expect(vi.mocked(api.join).mock.calls[0]?.[1]).not.toHaveProperty("priceToken");
  });

  it("prepara prima la sessione privata e trasferisce tutte le scelte senza nome o scadenza", async () => {
    const { api, individualApi } = ports();
    writeIndividualDraft(localStorage, cart);
    await openSharedCart(api, individualApi);
    expect(api.context).toHaveBeenCalledWith("store");
    expect(api.create).toHaveBeenCalledWith({ storeId: "store", lines: cart.lines, fulfillment: { mode: "delivery", slotId: "evening", flexibleSlotId: "later", notes: "Citofono 3", address: cart.address, benefits: cart.benefits }, idempotencyKey: expect.any(String) });
    expect(vi.mocked(api.context).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(api.create).mock.invocationCallOrder[0]);
    expect(localStorage.getItem("pizzaos.group-active.store")).toBe("group");
    expect(readIndividualDraft(localStorage)).toBeNull();
  });

  it("deduplica due aperture contemporanee", async () => {
    const { api, individualApi } = ports();
    writeIndividualDraft(localStorage, cart);
    const first = openSharedCart(api, individualApi);
    const second = openSharedCart(api, individualApi);
    expect(second).toBe(first);
    await Promise.all([first, second]);
    expect(api.create).toHaveBeenCalledOnce();
  });

  it("riprende la creazione già committata con risposta persa e riconosce il trasferimento", async () => {
    const { api, individualApi } = ports();
    writeIndividualDraft(localStorage, cart);
    vi.mocked(api.create).mockRejectedValueOnce(new Error("Risposta persa"));
    await expect(openSharedCart(api, individualApi)).rejects.toThrow("Risposta persa");
    expect(readIndividualDraft(localStorage)).toEqual(cart);
    vi.mocked(api.context).mockResolvedValue({ activeId: "group", groups: [group] });
    await openSharedCart(api, individualApi);
    expect(api.create).toHaveBeenCalledTimes(2);
    expect(vi.mocked(api.create).mock.calls[1][0]).toEqual(vi.mocked(api.create).mock.calls[0][0]);
    expect(readIndividualDraft(localStorage)).toBeNull();
  });

  it("ritenta la richiesta originale e blocca nuove scritture durante il trasferimento incerto", async () => {
    const { api, individualApi } = ports();
    writeIndividualDraft(localStorage, cart);
    vi.mocked(api.create).mockRejectedValueOnce(new Error("Risposta persa"));
    await expect(openSharedCart(api, individualApi)).rejects.toThrow();
    const updated = { ...cart, lines: [{ ...cart.lines[0], quantity: 3 }] };
    expect(() => writeIndividualDraft(localStorage, updated)).toThrow(/trasferimento/);
    vi.mocked(api.context).mockResolvedValue({ activeId: "group", groups: [group] });
    await openSharedCart(api, individualApi);
    expect(vi.mocked(api.create).mock.calls[1][0].lines).toEqual(cart.lines);
    expect(readIndividualDraft(localStorage)).toBeNull();
  });

  it("ritenta il join originale dopo una risposta persa anche se risulta già partecipante", async () => {
    const { api, individualApi } = ports();
    const visitor: GroupSnapshot = { ...group, id: "invited", role: "visitor", participantId: null };
    writeIndividualDraft(localStorage, cart);
    vi.mocked(api.read).mockResolvedValue(visitor);
    vi.mocked(api.join).mockRejectedValueOnce(new Error("Join committato, risposta persa"));
    await expect(openSharedCart(api, individualApi, "invited", "invitation", true)).rejects.toThrow();
    vi.mocked(api.read).mockResolvedValue({ ...visitor, role: "participant", participantId: "guest" });
    await openSharedCart(api, individualApi, "invited", "invitation", true);
    expect(api.join).toHaveBeenCalledTimes(2);
    expect(vi.mocked(api.join).mock.calls[1]).toEqual(vi.mocked(api.join).mock.calls[0]);
    expect(readIndividualDraft(localStorage)).toBeNull();
  });

  it("conserva il carrello di un’altra sede entrando in un invito", async () => {
    const { api, individualApi } = ports();
    const other = { ...cart, storeId: "other" };
    writeIndividualDraft(localStorage, other);
    vi.mocked(api.read).mockResolvedValue({ ...group, id: "other-invite", role: "visitor", participantId: null });
    await openSharedCart(api, individualApi, "other-invite", "invitation");
    expect(api.join).toHaveBeenCalledWith("other-invite", expect.objectContaining({ lines: [] }));
    expect(readIndividualDraft(localStorage)).toEqual(other);
  });

  it("riconosce il gruppo attivo e chiede conferma per riconciliare un draft locale", async () => {
    const { api, individualApi } = ports();
    vi.mocked(api.context).mockResolvedValue({ activeId: "group", groups: [group] });
    writeIndividualDraft(localStorage, cart);
    await expect(openSharedCart(api, individualApi)).rejects.toBeInstanceOf(SharedCartTransferConfirmation);
    expect(api.create).not.toHaveBeenCalled();
    expect(api.transfer).not.toHaveBeenCalled();
    expect(readIndividualDraft(localStorage)).toEqual(cart);
    await openSharedCart(api, individualApi, undefined, undefined, true);
    expect(api.transfer).toHaveBeenCalledWith(group.id, { revision: group.revision, lines: cart.lines, idempotencyKey: expect.any(String) });
    expect(readIndividualDraft(localStorage)).toBeNull();
  });

  it("conserva la sede corrente dopo aver trasferito e rimosso il draft", async () => {
    const { api, individualApi } = ports();
    const otherGroup: GroupSnapshot = { ...group, storeId: "other" };
    vi.mocked(individualApi.stores).mockResolvedValue([store, { ...store, id: "other" }]);
    vi.mocked(api.create).mockResolvedValue(otherGroup);
    writeIndividualDraft(localStorage, { ...cart, storeId: "other" });
    await openSharedCart(api, individualApi);
    expect(readIndividualDraft(localStorage)).toBeNull();
    expect(readSharedCartStoreId()).toBe("other");
    vi.mocked(api.context).mockResolvedValue({ activeId: "group", groups: [otherGroup] });
    await openSharedCart(api, individualApi);
    expect(api.context).toHaveBeenLastCalledWith("other");
    expect(api.create).toHaveBeenCalledOnce();
  });

  it("riparte vuoto dopo uscita autorevole senza toccare il draft di altra sede", async () => {
    resetIndividualCart("other");
    expect(readIndividualDraft(localStorage)).toMatchObject({ storeId: "other", lines: [] });
    writeIndividualDraft(localStorage, cart);
    resetIndividualCart("other");
    expect(readIndividualDraft(localStorage)).toEqual(cart);
  });
  it("richiede conferma prima di trasferire prodotti entrando da un invito", async () => {
    const { api, individualApi } = ports();
    const invited = { ...group, role: "visitor" as const, participantId: null };
    vi.mocked(api.read).mockResolvedValue(invited);
    writeIndividualDraft(localStorage, cart);
    await expect(openSharedCart(api, individualApi, group.id, "invitation")).rejects.toBeInstanceOf(SharedCartTransferConfirmation);
    expect(api.join).not.toHaveBeenCalled();
    expect(readIndividualDraft(localStorage)).toEqual(cart);
    await openSharedCart(api, individualApi, group.id, "invitation", true);
    expect(api.join).toHaveBeenCalledWith(group.id, expect.objectContaining({ lines: cart.lines }));
    expect(readIndividualDraft(localStorage)).toBeNull();
  });

  it("ripete il trasferimento nel gruppo corrente con lo stesso payload dopo risposta persa", async () => {
    const { api, individualApi } = ports();
    vi.mocked(api.context).mockResolvedValue({ activeId: group.id, groups: [group] });
    writeIndividualDraft(localStorage, cart);
    vi.mocked(api.transfer).mockRejectedValueOnce(new Error("Risposta persa"));
    await expect(openSharedCart(api, individualApi, group.id, undefined, true)).rejects.toThrow("Risposta persa");
    expect(readIndividualDraft(localStorage)).toEqual(cart);
    await openSharedCart(api, individualApi, group.id, undefined, true);
    expect(api.transfer).toHaveBeenCalledTimes(2);
    expect(vi.mocked(api.transfer).mock.calls[1]).toEqual(vi.mocked(api.transfer).mock.calls[0]);
    expect(readIndividualDraft(localStorage)).toBeNull();
  });

  it("una revisione obsoleta ritira il tentativo ma conserva le scelte per una nuova conferma", async () => {
    const { api, individualApi } = ports();
    vi.mocked(api.context).mockResolvedValue({ activeId: group.id, groups: [group] });
    writeIndividualDraft(localStorage, cart);
    vi.mocked(api.transfer).mockRejectedValueOnce(Object.assign(new Error("Gruppo cambiato"), { code: "revision_conflict" }));
    await expect(openSharedCart(api, individualApi, group.id, undefined, true)).rejects.toHaveProperty("code", "revision_conflict");
    expect(localStorage.getItem("pizzaos.cart-transition.store")).toBeNull();
    expect(readIndividualDraft(localStorage)).toEqual(cart);
    vi.mocked(api.read).mockResolvedValue({ ...group, revision: 9 });
    await openSharedCart(api, individualApi, group.id, undefined, true);
    expect(vi.mocked(api.transfer).mock.calls[1][1].revision).toBe(9);
    expect(vi.mocked(api.transfer).mock.calls[1][1].idempotencyKey).not.toBe(vi.mocked(api.transfer).mock.calls[0][1].idempotencyKey);
  });
  it("il reset autorevole elimina anche i journal di un trasferimento incerto", async () => {
    const { api, individualApi } = ports();
    writeIndividualDraft(localStorage, cart);
    vi.mocked(api.create).mockRejectedValueOnce(new Error("Risposta persa"));
    await expect(openSharedCart(api, individualApi)).rejects.toThrow();
    const original = vi.mocked(api.create).mock.calls[0][0].idempotencyKey;
    resetIndividualCart(cart.storeId);
    await openSharedCart(api, individualApi);
    expect(vi.mocked(api.create).mock.calls[1][0].idempotencyKey).not.toBe(original);
    expect(vi.mocked(api.create).mock.calls[1][0].lines).toEqual([]);
  });
  it("riconosce il join committato anche dopo riapertura senza frammento invito", async () => {
    const { api, individualApi } = ports();
    const invited = { ...group, role: "visitor" as const, participantId: null };
    vi.mocked(api.read).mockResolvedValue(invited);
    writeIndividualDraft(localStorage, cart);
    vi.mocked(api.join).mockRejectedValueOnce(new Error("Risposta persa"));
    await expect(openSharedCart(api, individualApi, group.id, "invitation", true)).rejects.toThrow();
    vi.mocked(api.read).mockResolvedValue({ ...group, role: "participant", participantId: "guest" });
    await openSharedCart(api, individualApi, group.id, undefined, true);
    expect(vi.mocked(api.join).mock.calls[1]).toEqual(vi.mocked(api.join).mock.calls[0]);
    expect(api.transfer).not.toHaveBeenCalled();
    expect(readIndividualDraft(localStorage)).toBeNull();
  });
  it("recupera il journal della stessa sede anche entrando da un'altra route", async () => {
    const { api, individualApi } = ports();
    vi.mocked(api.context).mockResolvedValue({ activeId: group.id, groups: [group] });
    writeIndividualDraft(localStorage, cart);
    vi.mocked(api.transfer).mockRejectedValueOnce(new Error("Risposta persa"));
    await expect(openSharedCart(api, individualApi, undefined, undefined, true)).rejects.toThrow();
    await openSharedCart(api, individualApi, group.id, undefined, true);
    expect(vi.mocked(api.transfer).mock.calls[1]).toEqual(vi.mocked(api.transfer).mock.calls[0]);
    expect(readIndividualDraft(localStorage)).toBeNull();
  });

  it.each(["creazione", "invito"])("un tentativo checkout individuale incerto blocca la %s senza trasferire prodotti", async entry => {
    const { api, individualApi } = ports();
    writeIndividualDraft(localStorage, cart);
    localStorage.setItem("pizzaos.individual-checkout.v1", JSON.stringify({ key: "cash-response-lost" }));
    vi.mocked(api.read).mockResolvedValue({ ...group, role: "visitor", participantId: null });
    await expect(entry === "invito" ? openSharedCart(api, individualApi, group.id, "invitation", true) : openSharedCart(api, individualApi)).rejects.toThrow(/tentativo ordine/);
    expect(api.create).not.toHaveBeenCalled(); expect(api.join).not.toHaveBeenCalled(); expect(api.transfer).not.toHaveBeenCalled();
    expect(readIndividualDraft(localStorage)).toEqual(cart);
    expect(localStorage.getItem("pizzaos.individual-checkout.v1")).toContain("cash-response-lost");
  });

});
