import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GroupOrderingApi, GroupSnapshot, IndividualApi, IndividualCart, IndividualOrder, IndividualSession, IndividualStore } from "@pizzaos/domain";
import { cleanupDom, domFireEvent, domScreen, domWaitFor, renderDom } from "@pizzaos/testing";
import { IndividualOrderingScreen } from "../features/individual-ordering/components/individual-ordering-screen";
import { PersistentGroupScreen } from "../features/group-order/components/persistent-group-screen";
import { OperationalOrdersScreen } from "../features/orders";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/ordina/carrello", useSearchParams: () => new URLSearchParams() }));
vi.mock("@stripe/stripe-js/pure", () => ({ loadStripe: vi.fn(async () => null) }));

const session: IndividualSession = { actor: { id: "customer", name: "Cliente", email: "customer@example.test" }, superadmin: false, storeIds: [] };
const store: IndividualStore = {
  id: "store", name: "Sede", latitude: 45, longitude: 9, acceptingOrders: true, ingredients: [], deliveryBands: [], slots: [],
  products: [{ id: "pizza", name: "Margherita", description: "Pomodoro", priceCents: 800, available: true, ingredients: {}, allergens: [], options: [] }],
};
const cart: IndividualCart = { storeId: store.id, mode: "pickup", slotId: null, notes: "", lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "Nota da conservare" }] };
const draftKey = "pizzaos.individual-cart.v1";
const unexpected = async (): Promise<never> => { throw new Error("Scrittura non prevista dal contratto di caricamento"); };

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>(done => { resolve = done; });
  return { promise, resolve };
}
function ports() {
  return {
    session: vi.fn<IndividualApi["session"]>().mockResolvedValue(session), stores: vi.fn<IndividualApi["stores"]>().mockResolvedValue([store]),
    catalog: vi.fn<IndividualApi["catalog"]>().mockResolvedValue(store), orders: vi.fn<IndividualApi["orders"]>().mockResolvedValue([]),
    quote: vi.fn<IndividualApi["quote"]>(unexpected), checkout: vi.fn<IndividualApi["checkout"]>(unexpected),
    reconcile: unexpected, action: unexpected, notes: unexpected, saveStore: unexpected, invite: unexpected,
  } satisfies IndividualApi;
}
function seed() { localStorage.setItem(draftKey, JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart })); }
function expectInitialPageOnly() {
  expect(domScreen.getAllByRole("status")).toHaveLength(1);
  expect(domScreen.queryAllByRole("heading")).toHaveLength(0);
  expect(domScreen.queryByText(/Carrello vuoto|Il carrello è vuoto|Menu non ancora disponibile/i)).toBeNull();
  expect(domScreen.queryByText(/Connessione agli aggiornamenti in corso/i)).toBeNull();
  expect(domScreen.queryByRole("button", { name: /Aggiungi Margherita/ })).toBeNull();
}

beforeEach(() => { cleanupDom(); localStorage.clear(); sessionStorage.clear(); vi.clearAllMocks(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); });
afterEach(() => { cleanupDom(); vi.unstubAllGlobals(); });

describe("presentazione iniziale unificata attraverso i port pubblici", () => {
  it.each(["menu", "cart", "checkout"] as const)("%s non espone header o stato vuoto tra metadata e catalogo", async view => {
    const api = ports(); const metadata = deferred<IndividualSession>(); const catalog = deferred<IndividualStore>();
    api.session.mockReturnValue(metadata.promise); api.catalog.mockReturnValue(catalog.promise);
    renderDom(<IndividualOrderingScreen api={api} view={view} />);
    await domWaitFor(() => expect(api.session).toHaveBeenCalled());
    expectInitialPageOnly();
    await act(async () => { metadata.resolve(session); });
    await domWaitFor(() => expect(api.catalog).toHaveBeenCalledWith(store.id));
    expectInitialPageOnly();
    await act(async () => { catalog.resolve(store); });
    if (view === "menu") await domScreen.findByRole("button", { name: "Aggiungi Margherita" });
    else await domScreen.findByText(/Carrello vuoto|Il carrello è vuoto/i);
    expect(api.checkout).not.toHaveBeenCalled(); expect(api.quote).not.toHaveBeenCalled();
  });

  it("un errore iniziale del catalogo espone retry e conserva il draft senza fingere un carrello vuoto", async () => {
    const api = ports(); seed(); const draft = localStorage.getItem(draftKey);
    api.catalog.mockRejectedValueOnce(new Error("Catalogo temporaneamente indisponibile"));
    renderDom(<IndividualOrderingScreen api={api} view="cart" />);
    await domScreen.findByRole("alert");
    expect(domScreen.queryByText(/Carrello vuoto|Il carrello è vuoto|Menu non ancora disponibile/i)).toBeNull();
    expect(localStorage.getItem(draftKey)).toBe(draft);
    domFireEvent.click(domScreen.getByRole("button", { name: /Riprova/i }));
    await domScreen.findByLabelText("Note per Margherita");
    expect(api.catalog).toHaveBeenCalledTimes(2);
    expect(domScreen.getByLabelText("Note per Margherita")).toHaveProperty("value", "Nota da conservare");
    expect(domScreen.queryByRole("alert")).toBeNull();
    expect(api.checkout).not.toHaveBeenCalled(); expect(api.quote).not.toHaveBeenCalled();
  });

  it("il refresh con catalogo valido conserva il campo modificato e non aggiunge una pizza di caricamento", async () => {
    const api = ports(); seed();
    const mounted = renderDom(<IndividualOrderingScreen api={api} view="cart" refreshVersion={0} />);
    const note = await domScreen.findByLabelText("Note per Margherita");
    domFireEvent.change(note, { target: { value: "Modifica locale durante refresh" } });
    const catalog = deferred<IndividualStore>(); api.catalog.mockReturnValue(catalog.promise);
    mounted.rerender(<IndividualOrderingScreen api={api} view="cart" refreshVersion={1} />);
    await domWaitFor(() => expect(api.catalog).toHaveBeenCalledTimes(2));
    expect(domScreen.getByLabelText("Note per Margherita")).toBe(note);
    expect(note).toHaveProperty("value", "Modifica locale durante refresh");
    expect(domScreen.queryByRole("status")).toBeNull();
    expect(domScreen.queryByText(/Connessione agli aggiornamenti in corso/i)).toBeNull();
    await act(async () => { catalog.resolve(store); });
    expect(domScreen.getByLabelText("Note per Margherita")).toBe(note);
    expect(note).toHaveProperty("value", "Modifica locale durante refresh");
    expect(api.checkout).not.toHaveBeenCalled(); expect(api.quote).not.toHaveBeenCalled();
  });

  it("lo storico attende sessione e ordini senza mostrare prima il proprio header", async () => {
    const api = ports(); const metadata = deferred<IndividualSession>(); const orders = deferred<IndividualOrder[]>();
    api.session.mockReturnValue(metadata.promise); api.orders.mockReturnValue(orders.promise);
    renderDom(<OperationalOrdersScreen api={api} onReorder={async () => undefined} />);
    await domWaitFor(() => expect(api.session).toHaveBeenCalled());
    expectInitialPageOnly();
    await act(async () => { metadata.resolve(session); });
    await domWaitFor(() => expect(api.orders).toHaveBeenCalled());
    expectInitialPageOnly();
    await act(async () => { orders.resolve([]); });
    await domScreen.findByRole("heading", { name: "Ordini passati" });
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it("il gruppo con righe non pagate attende il catalogo prima di esporre header e scelte", async () => {
    const individualApi = ports(); const catalog = deferred<IndividualStore>(); individualApi.catalog.mockReturnValue(catalog.promise);
    const group: GroupSnapshot = { id: "group", name: "Basilico Vivace", storeId: store.id, status: "open", revision: 1, role: "host", participantId: "customer", participants: [{ id: "customer", name: "Cliente", host: true, lines: cart.lines }] };
    const api = {
      context: vi.fn<GroupOrderingApi["context"]>().mockResolvedValue({ activeId: group.id, groups: [group] }), read: vi.fn<GroupOrderingApi["read"]>().mockResolvedValue(group),
      replaceLines: vi.fn<GroupOrderingApi["replaceLines"]>(unexpected), create: unexpected, leave: unexpected, cancel: unexpected, join: unexpected,
      transfer: unexpected, rename: unexpected, removeParticipant: unexpected, close: unexpected, quote: unexpected, checkout: unexpected,
      recover: unexpected, payShare: unexpected, reconcileShare: unexpected, refundShare: unexpected,
    } satisfies GroupOrderingApi;
    renderDom(<PersistentGroupScreen api={api} individualApi={individualApi} groupId={group.id} initialGroup={group} view="cart" />);
    await domWaitFor(() => expect(individualApi.catalog).toHaveBeenCalled());
    expectInitialPageOnly();
    expect(domScreen.queryByLabelText("Note per Margherita di Cliente")).toBeNull();
    await act(async () => { catalog.resolve(store); });
    await domScreen.findByLabelText("Note per Margherita di Cliente");
    expect(api.replaceLines).not.toHaveBeenCalled(); expect(individualApi.checkout).not.toHaveBeenCalled();
  });
});
