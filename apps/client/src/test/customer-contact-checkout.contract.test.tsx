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
  return renderDom(<IndividualOrderingScreen api={f.api} contactApi={f.contactApi} view="checkout" />);
}
async function verify() {
  const button = await screen.findByRole<HTMLButtonElement>("button", { name: "Verifica disponibilità e totale" });
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
  return screen.findByRole<HTMLButtonElement>("button", { name: "Conferma e invia ordine" });
}
beforeEach(() => { cleanupDom(); window.localStorage.clear(); });
afterEach(cleanupDom);

describe("telefono account nel checkout", () => {
  it("dopo un coupon non valido verifica di nuovo e usa il telefono salvato", async () => {
    const f = fixture();
    vi.mocked(f.api.quote).mockRejectedValueOnce({ code: "coupon_unavailable" });
    await open(f);
    await screen.findByText(/3331111111/);
    fireEvent.click(await screen.findByRole("button", { name: "Verifica disponibilità e totale" }));
    await waitFor(() => expect(screen.getByTestId("checkout-dock").textContent).toMatch(/coupon/i));
    fireEvent.click(await verify());
    await waitFor(() => expect(f.checkout).toHaveBeenCalledTimes(1));
    expect(vi.mocked(f.checkout).mock.calls[0]?.[0].phone).toBe("3331111111");
    expect(f.contactApi.save).not.toHaveBeenCalled();
  });

  it("usa il numero persistente senza risalvarlo o copiarlo nel draft", async () => {
    const f = fixture();
    vi.mocked(f.contactApi.save).mockRejectedValue(new Error("Offline"));
    await open(f);
    await screen.findByText(/3331111111/);
    expect(screen.queryByRole("textbox", { name: /Telefono/ })).toBeNull();
    fireEvent.click(await verify());
    await waitFor(() => expect(f.checkout).toHaveBeenCalledTimes(1));
    expect(vi.mocked(f.checkout).mock.calls[0]?.[0].phone).toBe("3331111111");
    expect(f.contactApi.save).not.toHaveBeenCalled();
    expect(window.localStorage.getItem("pizzaos.individual-cart.v1")).not.toContain("3331111111");
  });

  it("senza numero collega al completamento dopo accesso e non crea tentativi", async () => {
    const f = fixture();
    vi.mocked(f.contactApi.get).mockResolvedValue({ phone: "" });
    await open(f);
    expect((await screen.findByRole("link", { name: "Telefono per l'ordine" })).getAttribute("href"))
      .toBe("/accesso/telefono?ritorno=%2Fordina%2Fcheckout");
    expect((await verify()).disabled).toBe(true);
    expect(f.checkout).not.toHaveBeenCalled();
    expect(f.contactApi.save).not.toHaveBeenCalled();
  });

  it("il cambio account rimuove il numero precedente durante la nuova lettura", async () => {
    const f = fixture();
    const pending = deferred<CustomerContact>();
    vi.mocked(f.contactApi.get).mockResolvedValueOnce({ phone: "3331111111" }).mockReturnValueOnce(pending.promise);
    const mounted = await open(f);
    await screen.findByText(/3331111111/);
    const otherApi: IndividualApi = { ...f.api, session: async () => ({ actor: { id: "bob", name: "Bob", email: "bob@example.test" }, superadmin: false, storeIds: [] }) };
    mounted.rerender(<IndividualOrderingScreen api={otherApi} contactApi={f.contactApi} view="checkout" />);
    await waitFor(() => expect(f.contactApi.get).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(/3331111111/)).toBeNull();
    pending.resolve({ phone: "3339999999" });
    await screen.findByText(/3339999999/);
  });

  it("un errore di lettura non permette di inviare un ordine senza contatto", async () => {
    const f = fixture();
    vi.mocked(f.contactApi.get).mockRejectedValue(new Error("Offline"));
    await open(f);
    expect((await verify()).disabled).toBe(true);
    expect(screen.getByTestId("checkout-dock").textContent).toContain("Telefono salvato non disponibile");
    expect(f.checkout).not.toHaveBeenCalled();
  });
});

describe("telefono account nel checkout gruppo", () => {
  it("usa il contatto salvato senza modificarlo prima del pagamento", async () => {
    const f = groupFixture();
    vi.mocked(f.contactApi.save).mockRejectedValue(new Error("Offline"));
    renderDom(<PersistentGroupScreen api={f.groupApi} individualApi={f.api} contactApi={f.contactApi} initialGroup={group} groupId={group.id} view="checkout" />);
    await screen.findByText(/3331111111/);
    expect(screen.queryByRole("textbox", { name: /Telefono/ })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Verifica totale gruppo" }));
    const confirm = await screen.findByRole<HTMLButtonElement>("button", { name: "Conferma ordine di gruppo" });
    await waitFor(() => expect(confirm.disabled).toBe(false));
    fireEvent.click(confirm);
    await waitFor(() => expect(f.groupApi.checkout).toHaveBeenCalledTimes(1));
    expect(f.groupApi.checkout).toHaveBeenCalledWith(group.id, expect.objectContaining({ phone: "3331111111" }));
    expect(f.contactApi.save).not.toHaveBeenCalled();
  });
});
