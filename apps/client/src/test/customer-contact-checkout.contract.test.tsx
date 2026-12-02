// Independent acceptance tests derived only from the public contact requirements and contracts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CustomerContact, CustomerContactApi, GroupOrderingApi, GroupSnapshot, IndividualApi, IndividualCart, IndividualQuote, IndividualStore } from "@pizzaos/domain";
import { cleanupDom, domFireEvent as fireEvent, domScreen as screen, domWaitFor as waitFor, renderDom } from "@pizzaos/testing";
import { IndividualOrderingScreen } from "../features/individual-ordering/components/individual-ordering-screen";
import { PersistentGroupScreen } from "../features/group-order/components/persistent-group-screen";

vi.mock("@stripe/stripe-js/pure", () => ({ loadStripe: vi.fn(async () => null) }));
const store: IndividualStore = {
  id: "contact-store", name: "Sede Centro", latitude: 45, longitude: 9, acceptingOrders: true,
  ingredients: [], deliveryBands: [], timeZone: "Europe/Rome",
  products: [{ id: "pizza", name: "Margherita", description: "Pomodoro e mozzarella", priceCents: 800, available: true, allergens: [], ingredients: {}, options: [] }],
  slots: [{ id: "sera", startsAt: "2030-01-01T18:00:00.000Z", capacity: 20 }]
};
const cart: IndividualCart = { storeId: store.id, lines: [{ productId: "pizza", quantity: 1, notes: "", optionIds: [] }], mode: "pickup", slotId: null, notes: "" };
const quote: IndividualQuote = { fingerprint: "verified", subtotalCents: 800, deliveryCents: 0, totalCents: 800, slotId: "sera", slotStartsAt: "2030-01-01T18:00:00.000Z", lines: [{ productId: "pizza", name: "Margherita", quantity: 1, unitCents: 800, notes: "", optionIds: [] }] };
const unused = async (): Promise<never> => { throw new Error("Operation not provided"); };
const group: GroupSnapshot = { id: "contact-group", name: "Basilico Vivace", storeId: store.id, status: "open", revision: 1,
  participants: [{ id: "alice", name: "Alice", host: true, lines: cart.lines }], role: "host", participantId: "alice" };
function groupFixture() {
  const f = fixture();
  const groupApi: GroupOrderingApi = {
    context: async () => ({ activeId: group.id, groups: [group] }), create: async () => group, read: async () => group, join: async () => group,
    transfer: async () => group, leave: async () => ({ activeId: null, groups: [] }), cancel: async () => group,
    rename: async () => group, replaceLines: async () => group, removeParticipant: async () => group, close: async () => group,
    quote: async () => ({ revision: 1, quote, prepaidCents: 0, remainingCents: 800 }),
    checkout: vi.fn(unused), recover: unused, payShare: unused, reconcileShare: unused, refundShare: unused
  };
  return { ...f, groupApi };
}
function fixture() {
  const checkout = vi.fn<IndividualApi["checkout"]>(unused);
  const api: IndividualApi = {
    session: async () => ({ actor: { id: "alice", name: "Alice", email: "alice@example.test" }, superadmin: false, storeIds: [] }),
    stores: async () => [store], catalog: async () => store, orders: async () => [], quote: vi.fn(async () => quote), checkout,
    reconcile: unused, action: unused, notes: unused, saveStore: unused, invite: unused
  };
  const contactApi: CustomerContactApi = { get: vi.fn(async () => ({ phone: "3331111111" })), save: vi.fn(async contact => contact) };
  return { api, contactApi, checkout };
}
function deferred<Value>() {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>(done => { resolve = done; });
  return { promise, resolve };
}
async function open(f: ReturnType<typeof fixture>) {
  window.localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart }));
  renderDom(<IndividualOrderingScreen api={f.api} contactApi={f.contactApi} view="checkout" />);
  return screen.findByLabelText<HTMLInputElement>(/Telefono/);
}
async function verify() {
  fireEvent.click(screen.getByRole("button", { name: "Verifica disponibilità e totale" }));
  return screen.findByRole<HTMLButtonElement>("button", { name: "Conferma e invia ordine" });
}
beforeEach(() => { cleanupDom(); window.localStorage.clear(); });
afterEach(cleanupDom);

describe("telefono account nel checkout: contratto indipendente", () => {
  it("precompila il numero persistente senza scriverlo nel draft del carrello", async () => {
    const f = fixture();
    const phone = await open(f);
    await waitFor(() => expect(phone.value).toBe("3331111111"));
    expect(f.contactApi.get).toHaveBeenCalled();
    expect(window.localStorage.getItem("pizzaos.individual-cart.v1")).not.toContain("3331111111");
  });

  it("una risposta tardiva non cancella il numero già digitato", async () => {
    const f = fixture();
    const pending = deferred<CustomerContact>();
    vi.mocked(f.contactApi.get).mockReturnValue(pending.promise);
    const phone = await open(f);
    fireEvent.change(phone, { target: { value: "3332222222" } });
    pending.resolve({ phone: "3331111111" });
    await waitFor(() => expect(f.contactApi.get).toHaveBeenCalled());
    await Promise.resolve();
    expect(phone.value).toBe("3332222222");
  });

  it("il cambio account rimuove il numero precedente mentre legge il nuovo contatto", async () => {
    const f = fixture();
    const pending = deferred<CustomerContact>();
    vi.mocked(f.contactApi.get).mockResolvedValueOnce({ phone: "3331111111" }).mockReturnValueOnce(pending.promise);
    window.localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart }));
    const mounted = renderDom(<IndividualOrderingScreen api={f.api} contactApi={f.contactApi} view="checkout" />);
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>(/Telefono/).value).toBe("3331111111"));
    const otherApi: IndividualApi = { ...f.api, session: async () => ({ actor: { id: "bob", name: "Bob", email: "bob@example.test" }, superadmin: false, storeIds: [] }) };
    mounted.rerender(<IndividualOrderingScreen api={otherApi} contactApi={f.contactApi} view="checkout" />);
    await waitFor(() => expect(f.contactApi.get).toHaveBeenCalledTimes(2));
    expect(screen.getByLabelText<HTMLInputElement>(/Telefono/).value).toBe("");
    pending.resolve({ phone: "3339999999" });
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>(/Telefono/).value).toBe("3339999999"));
  });

  it("attende il salvataggio del numero prima di creare il tentativo ordine", async () => {
    const f = fixture();
    const pending = deferred<CustomerContact>();
    vi.mocked(f.contactApi.save).mockReturnValue(pending.promise);
    const phone = await open(f);
    await waitFor(() => expect(phone.value).toBe("3331111111"));
    fireEvent.change(phone, { target: { value: "3332222222" } });
    fireEvent.click(await verify());
    await waitFor(() => expect(f.contactApi.save).toHaveBeenCalledWith({ phone: "3332222222" }));
    expect(f.checkout).not.toHaveBeenCalled();
    pending.resolve({ phone: "3332222222" });
    await waitFor(() => expect(f.checkout).toHaveBeenCalledTimes(1));
    expect(vi.mocked(f.checkout).mock.calls[0]?.[0].phone).toBe("3332222222");
  });

  it("un errore salvataggio lascia il numero correggibile senza inviare ordini", async () => {
    const f = fixture();
    vi.mocked(f.contactApi.save).mockRejectedValue(new Error("Offline"));
    const phone = await open(f);
    await waitFor(() => expect(phone.value).toBe("3331111111"));
    fireEvent.click(await verify());
    await waitFor(() => expect(f.contactApi.save).toHaveBeenCalled());
    await waitFor(() => expect(phone.disabled).toBe(false));
    expect(f.checkout).not.toHaveBeenCalled();
    expect(screen.getByTestId("checkout-dock").textContent).toMatch(/non|errore|impossibile|riprova/i);
    expect(screen.queryByRole("button", { name: "Recupera tentativo ordine" })).toBeNull();
  });
});

describe("telefono account nel checkout gruppo: contratto indipendente", () => {
  it("precompila il numero dell'organizzatore anche nel checkout condiviso", async () => {
    const f = groupFixture();
    renderDom(<PersistentGroupScreen api={f.groupApi} individualApi={f.api} contactApi={f.contactApi} initialGroup={group} groupId={group.id} view="checkout" />);
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>(/Telefono/).value).toBe("3331111111"));
  });

  it("attende il salvataggio prima dell'invio del gruppo", async () => {
    const f = groupFixture();
    const pending = deferred<CustomerContact>();
    vi.mocked(f.contactApi.save).mockReturnValue(pending.promise);
    renderDom(<PersistentGroupScreen api={f.groupApi} individualApi={f.api} contactApi={f.contactApi} initialGroup={group} groupId={group.id} view="checkout" />);
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>(/Telefono/).value).toBe("3331111111"));
    const verifyGroup = await screen.findByRole<HTMLButtonElement>("button", { name: "Verifica totale gruppo" });
    await waitFor(() => expect(verifyGroup.disabled).toBe(false));
    fireEvent.click(verifyGroup);
    const confirm = await screen.findByRole<HTMLButtonElement>("button", { name: "Conferma ordine di gruppo" });
    await waitFor(() => expect(confirm.disabled).toBe(false));
    fireEvent.click(confirm);
    await waitFor(() => expect(f.contactApi.save).toHaveBeenCalledWith({ phone: "3331111111" }));
    expect(f.groupApi.checkout).not.toHaveBeenCalled();
    pending.resolve({ phone: "3331111111" });
    await waitFor(() => expect(f.groupApi.checkout).toHaveBeenCalledTimes(1));
  });

  it("un errore salvataggio non invia il gruppo e non obbliga al recupero di un ordine inesistente", async () => {
    const f = groupFixture();
    vi.mocked(f.contactApi.save).mockRejectedValue(new Error("Offline"));
    renderDom(<PersistentGroupScreen api={f.groupApi} individualApi={f.api} contactApi={f.contactApi} initialGroup={group} groupId={group.id} view="checkout" />);
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>(/Telefono/).value).toBe("3331111111"));
    const verifyGroup = await screen.findByRole<HTMLButtonElement>("button", { name: "Verifica totale gruppo" });
    await waitFor(() => expect(verifyGroup.disabled).toBe(false));
    fireEvent.click(verifyGroup);
    fireEvent.click(await screen.findByRole("button", { name: "Conferma ordine di gruppo" }));
    await waitFor(() => expect(f.contactApi.save).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>(/Telefono/).disabled).toBe(false));
    expect(f.groupApi.checkout).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Recupera tentativo gruppo" })).toBeNull();
  });
});
