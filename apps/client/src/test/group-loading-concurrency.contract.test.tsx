import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadStripe } from "@stripe/stripe-js/pure";
import { cleanupDom, domFireEvent, domScreen, domWaitFor, domWithin, renderDom } from "@pizzaos/testing";
import type { GroupOrderingApi, GroupSnapshot, IndividualApi, IndividualStore } from "@pizzaos/domain";
import { PersistentGroupScreen } from "../features/group-order/components/persistent-group-screen";
import { savedCustomerContact } from "./fixtures/saved-customer-contact";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/ordina/carrello", useSearchParams: () => new URLSearchParams() }));
vi.mock("@stripe/stripe-js/pure", () => ({ loadStripe: vi.fn(async () => null) }));

const store: IndividualStore = {
  id: "store", name: "Sede", latitude: 45, longitude: 9, acceptingOrders: true, ingredients: [], deliveryBands: [], slots: [],
  products: [{ id: "pizza", name: "Pizza", description: "Pomodoro", priceCents: 800, available: true, ingredients: {}, allergens: [], options: [] }],
};
function snapshot(id: string, name: string): GroupSnapshot {
  return { id, name: `Cena ${id}`, storeId: store.id, status: "open", revision: 2, role: "host", participantId: "host", participants: [
    { id: "host", name, host: true, lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "Ben cotta" }] },
    { id: "other", name: "Altro partecipante", host: false, lines: [] },
  ] };
}
function deferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<Value>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
const unexpected = async (): Promise<never> => { throw new Error("Operazione non prevista dal test di concorrenza"); };
function ports(initial: GroupSnapshot) {
  const api = {
    context: vi.fn<GroupOrderingApi["context"]>().mockResolvedValue({ activeId: initial.id, groups: [initial] }),
    read: vi.fn<GroupOrderingApi["read"]>().mockResolvedValue(initial), replaceLines: vi.fn<GroupOrderingApi["replaceLines"]>(unexpected),
    create: unexpected, leave: unexpected, cancel: unexpected, join: unexpected, transfer: unexpected, rename: unexpected,
    removeParticipant: unexpected, close: unexpected, quote: unexpected, checkout: unexpected, recover: unexpected,
    payShare: unexpected, reconcileShare: unexpected, refundShare: unexpected,
  } satisfies GroupOrderingApi;
  const individualApi = {
    session: vi.fn<IndividualApi["session"]>().mockResolvedValue({ actor: { id: "host", name: "Cliente", email: "customer@example.test" }, superadmin: false, storeIds: [] }),
    catalog: vi.fn<IndividualApi["catalog"]>().mockResolvedValue(store), stores: vi.fn<IndividualApi["stores"]>().mockResolvedValue([store]), orders: vi.fn<IndividualApi["orders"]>().mockResolvedValue([]),
    quote: unexpected, checkout: unexpected, reconcile: unexpected, action: unexpected, notes: unexpected, saveStore: unexpected, invite: unexpected,
  } satisfies IndividualApi;
  return { api, individualApi };
}

afterEach(() => { cleanupDom(); localStorage.clear(); sessionStorage.clear(); vi.restoreAllMocks(); });

describe("carrello condiviso: invalidazioni e letture concorrenti", () => {
  it("attende il catalogo delle righe non pagate senza esporre ID o false rimozioni dal menu", async () => {
    const technicalId = "internal-product-not-for-display";
    const initial = snapshot("A", "Alice");
    initial.participants[0].lines = [{ productId: technicalId, quantity: 1, optionIds: [], notes: "Nota da conservare" }];
    const { api, individualApi } = ports(initial); const pending = deferred<IndividualStore>(); individualApi.catalog.mockReturnValue(pending.promise);
    renderDom(<PersistentGroupScreen api={api} individualApi={individualApi} groupId="A" initialGroup={initial} view="cart" />);
    await domWaitFor(() => expect(individualApi.catalog).toHaveBeenCalled());
    expect(domScreen.getAllByText(/Caricamento/i).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toContain(technicalId); expect(domScreen.queryByText(/Prodotto non più nel menu/i)).toBeNull();
    expect(api.replaceLines).not.toHaveBeenCalled();
    await act(async () => { pending.resolve({ ...store, products: [{ ...store.products[0]!, id: technicalId, name: "Pizza corrente" }] }); });
    expect(await domScreen.findByLabelText("Note per Pizza corrente di Alice")).toHaveProperty("value", "Nota da conservare");
    expect(document.body.textContent).not.toContain(technicalId); expect(domScreen.queryByText(/Prodotto non più nel menu/i)).toBeNull();
    expect(api.replaceLines).not.toHaveBeenCalled();
  });

  it("mantiene nome e importi autorevoli della quota pagata durante e dopo il caricamento catalogo", async () => {
    const initial = snapshot("A", "Alice");
    initial.participants[0] = { ...initial.participants[0]!, payment: { id: "paid-share", participantId: "host", amountCents: 700, status: "paid", own: true },
      quotedLines: [{ productId: "pizza", name: "Pizza acquistata", quantity: 1, unitCents: 700, optionIds: [], notes: "Ben cotta" }] };
    const { api, individualApi } = ports(initial); const pending = deferred<IndividualStore>(); individualApi.catalog.mockReturnValue(pending.promise);
    const quote = vi.fn<GroupOrderingApi["quote"]>(unexpected); const service = { ...api, quote } satisfies GroupOrderingApi;
    renderDom(<PersistentGroupScreen api={service} individualApi={individualApi} groupId="A" initialGroup={initial} view="cart" />);
    const own = domWithin(await domScreen.findByLabelText("Le mie scelte"));
    expect(own.getByText("1 × Pizza acquistata")).toBeTruthy(); expect(own.getAllByText(/7,00\s*€/).length).toBeGreaterThan(0);
    expect(own.queryByRole("button", { name: /Modifica/ })).toBeNull(); expect(quote).not.toHaveBeenCalled();
    await act(async () => { pending.resolve({ ...store, products: [{ ...store.products[0]!, name: "Pizza rinominata", priceCents: 9900 }] }); });
    expect(own.getByText("1 × Pizza acquistata")).toBeTruthy(); expect(own.getAllByText(/7,00\s*€/).length).toBeGreaterThan(0);
    expect(own.queryByText(/Pizza rinominata|99,00/)).toBeNull(); expect(quote).not.toHaveBeenCalled(); expect(api.replaceLines).not.toHaveBeenCalled();
  });

  it("riconcilia il refresh ricevuto durante la scrittura e usa l'ultima revisione senza ripetere la mutazione", async () => {
    const initial = snapshot("A", "Alice"); const { api, individualApi } = ports(initial);
    const saving = deferred<GroupSnapshot>(); api.replaceLines.mockReturnValueOnce(saving.promise);
    const view = renderDom(<PersistentGroupScreen api={api} individualApi={individualApi} groupId="A" initialGroup={initial} refreshVersion={0} view="cart" />);
    const note = await domScreen.findByLabelText("Note per Pizza di Alice");
    domFireEvent.change(note, { target: { value: "Nota locale salvata" } }); domFireEvent.blur(note);
    await domWaitFor(() => expect(api.replaceLines).toHaveBeenCalledTimes(1));
    expect(api.replaceLines).toHaveBeenCalledWith("A", { participantId: "host", revision: 2, lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "Nota locale salvata" }] });
    const committed: GroupSnapshot = { ...initial, revision: 3, participants: initial.participants.map(person => person.host ? { ...person, lines: person.lines.map(line => ({ ...line, notes: "Nota locale salvata" })) } : person) };
    const remote: GroupSnapshot = { ...committed, revision: 4, participants: committed.participants.map(person => person.host ? person : { ...person, name: "Partecipante aggiornato da remoto" }) };
    api.read.mockResolvedValue(remote);
    view.rerender(<PersistentGroupScreen api={api} individualApi={individualApi} groupId="A" initialGroup={initial} refreshVersion={1} view="cart" />);
    await act(async () => { saving.resolve(committed); });
    await domScreen.findByText("Partecipante aggiornato da remoto");
    expect(domScreen.getByLabelText("Note per Pizza di Alice")).toHaveProperty("value", "Nota locale salvata");
    expect(api.replaceLines).toHaveBeenCalledTimes(1);
    // Una nuova modifica esplicita prova quale revisione è divenuta autorevole per la UI.
    api.replaceLines.mockImplementationOnce(async (_id, input) => ({ ...remote, revision: 5, participants: remote.participants.map(person => person.id === input.participantId ? { ...person, lines: input.lines } : person) }));
    const currentNote = domScreen.getByLabelText("Note per Pizza di Alice");
    domFireEvent.change(currentNote, { target: { value: "Seconda modifica esplicita" } }); domFireEvent.blur(currentNote);
    await domWaitFor(() => expect(api.replaceLines).toHaveBeenCalledTimes(2));
    expect(api.replaceLines).toHaveBeenLastCalledWith("A", expect.objectContaining({ participantId: "host", revision: 4, lines: [expect.objectContaining({ notes: "Seconda modifica esplicita" })] }));
    expect(domScreen.getByText("Partecipante aggiornato da remoto")).toBeTruthy();
  });

  it("non ripristina A quando read(A) termina dopo che groupId B è già visibile", async () => {
    const a = snapshot("A", "Cliente A"); const b = snapshot("B", "Cliente B"); const { api, individualApi } = ports(a);
    const old = deferred<GroupSnapshot>(); api.read.mockImplementation(id => id === "A" ? old.promise : Promise.resolve(b));
    const view = renderDom(<PersistentGroupScreen api={api} individualApi={individualApi} groupId="A" view="cart" />);
    await domWaitFor(() => expect(api.read).toHaveBeenCalledWith("A", undefined));
    view.rerender(<PersistentGroupScreen api={api} individualApi={individualApi} groupId="B" view="cart" />);
    await domScreen.findByLabelText("Note per Pizza di Cliente B");
    await act(async () => { old.resolve(a); });
    expect(domScreen.getByLabelText("Note per Pizza di Cliente B")).toBeTruthy();
    expect(domScreen.queryByLabelText("Note per Pizza di Cliente A")).toBeNull();
    expect(api.replaceLines).not.toHaveBeenCalled();
  });

  it("una lettura tardiva del catalogo non sostituisce la versione ricevuta dopo l'invalidazione", async () => {
    const initial = snapshot("A", "Alice");
    const { api, individualApi } = ports(initial);
    const pending = deferred<IndividualStore>();
    individualApi.catalog.mockReturnValueOnce(pending.promise);
    const props = { api, individualApi, groupId: "A", initialGroup: initial };
    const screen = renderDom(<PersistentGroupScreen {...props} view="cart" />);
    await domWaitFor(() => expect(individualApi.catalog).toHaveBeenCalledTimes(1));
    screen.rerender(<PersistentGroupScreen {...props} view="cart" refreshVersion={1} />);
    expect(await domScreen.findByLabelText("Note per Pizza di Alice")).toHaveProperty("value", "Ben cotta");
    await act(async () => {
      pending.resolve({ ...store, products: [{ ...store.products[0]!, name: "Pizza precedente" }] });
    });
    expect(domScreen.getByLabelText("Note per Pizza di Alice")).toHaveProperty("value", "Ben cotta");
    expect(api.replaceLines).not.toHaveBeenCalled();
  });

  it("ignora il guasto di una lettura superata al ritorno sulla scheda e segnala quello corrente", async () => {
    const initial = snapshot("A", "Alice");
    initial.prices = { revision: "r", expiresAt: null, reviewRequired: true, canExtend: false, changes: [] };
    const { api, individualApi } = ports(initial);
    renderDom(<PersistentGroupScreen api={api} individualApi={individualApi} groupId="A" initialGroup={initial} view="cart" />);
    await domScreen.findByLabelText("Note per Pizza di Alice");
    const old = deferred<GroupSnapshot>();
    api.read.mockReturnValueOnce(old.promise);
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    await act(async () => { old.reject(new Error("offline")); });
    const warning = /Non è stato possibile aggiornare i prezzi del gruppo/;
    expect(domScreen.queryByText(warning)).toBeNull();
    api.read.mockRejectedValueOnce(new Error("offline"));
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(domScreen.getByText(warning)).toBeTruthy();
  });

  it("attende il preventivo carta con CTA generica disabilitata e distingue il successivo zero autorevole", async () => {
    const closed: GroupSnapshot = { ...snapshot("A", "Alice"), status: "closed", fulfillment: { mode: "pickup", slotId: "slot", notes: "" } };
    const { api, individualApi } = ports(closed);
    individualApi.catalog.mockResolvedValue({ ...store, slots: [{ id: "slot", startsAt: "2030-12-05T18:00:00.000Z", capacity: 20 }] });
    const pending = deferred<Awaited<ReturnType<GroupOrderingApi["quote"]>>>();
    const quote = vi.fn<GroupOrderingApi["quote"]>().mockReturnValue(pending.promise);
    const service = { ...api, quote } satisfies GroupOrderingApi;
    renderDom(<PersistentGroupScreen api={service} individualApi={individualApi} contactApi={savedCustomerContact} groupId="A" initialGroup={closed} view="checkout" />);
    domFireEvent.click(await domScreen.findByRole("radio", { name: "Carta" }));
    await domWaitFor(() => expect(quote).toHaveBeenCalled());
    const confirm = domScreen.getByRole<HTMLButtonElement>("button", { name: /^Conferma e paga/ });
    expect(confirm.disabled).toBe(true); expect(confirm.textContent?.trim()).toBe("Conferma e paga");
    expect(confirm.textContent).not.toMatch(/0,00/); expect(loadStripe).not.toHaveBeenCalled();
    await act(async () => { pending.resolve({ revision: closed.revision, prepaidCents: 0, remainingCents: 0, quote: {
      fingerprint: "zero-gruppo-autorevole", subtotalCents: 0, deliveryCents: 0, totalCents: 0, slotId: "slot", slotStartsAt: "2030-12-05T18:00:00.000Z",
      lines: [{ productId: "pizza", name: "Pizza", quantity: 1, unitCents: 0, optionIds: [], notes: "Ben cotta" }],
    } }); });
    await domWaitFor(() => expect(domScreen.getByRole<HTMLButtonElement>("button", { name: /^Conferma e paga/ }).disabled).toBe(false));
    expect(loadStripe).not.toHaveBeenCalled(); expect(api.replaceLines).not.toHaveBeenCalled();
  });
});
