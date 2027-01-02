import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { IndividualOrder, IndividualQuote, IndividualStore, OperatorOrderInput } from "@pizzaos/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { OperationalBoardShell } from "../composition/operational-board-shell";
import { AdminToastProvider } from "../composition/admin-toast";
import { OrderComposer, type OrderComposerApi } from "../features/orders";

vi.mock("../composition/use-pilot-updates", () => ({ usePilotUpdates: () => "live" }));
const methods = Object.getOwnPropertyDescriptors(HTMLDialogElement.prototype);
beforeAll(() => Object.defineProperties(HTMLDialogElement.prototype, {
  showModal: { configurable: true, value(this: HTMLDialogElement) { this.setAttribute("open", ""); } },
  close: { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute("open"); } }
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
afterAll(() => {
  for (const name of ["showModal", "close"]) {
    if (methods[name]) Object.defineProperty(HTMLDialogElement.prototype, name, methods[name]);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, name);
  }
});

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
function setup(surface: "board" | "orders", edit = false) {
  const startsAt = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
  const store: IndividualStore = {
    id: "store", timeZone: "Europe/Rome", acceptingOrders: true, name: "Test", latitude: 0, longitude: 0, deliveryBands: [], ingredients: [],
    slots: [{ id: "a", startsAt: startsAt(0), endsAt: startsAt(0.01), capacity: 5 },
      { id: "b", startsAt: startsAt(1), endsAt: startsAt(1.01), capacity: 5 }],
    products: [{ id: "pizza", name: "Margherita", description: "", priceCents: 750, allergens: [], options: [], ingredients: {}, available: true }]
  };
  const quote: IndividualQuote = { slotId: "a", slotStartsAt: startsAt(0), lines: [], deliveryCents: 0, subtotalCents: 750, totalCents: 750, fingerprint: "abc" };
  const previewOperatorOrder = vi.fn<OrderComposerApi["previewOperatorOrder"]>(async () => quote);
  const createOperatorOrder = vi.fn<OrderComposerApi["createOperatorOrder"]>();
  const readOperatorOrder = vi.fn<OrderComposerApi["readOperatorOrder"]>(async () => null);
  const operatorContact = vi.fn<OrderComposerApi["operatorContact"]>(async () => null);
  const api: OrderComposerApi = { operatorContact, previewOperatorOrder, createOperatorOrder, readOperatorOrder, searchDeliveryAddresses: vi.fn() };
  const onCreated = vi.fn();
  const result = (input: OperatorOrderInput): IndividualOrder => ({
    id: "order", storeId: store.id, customerId: "guest:order", status: "accepted", cart: input.cart, quote,
    contact: { name: "", phone: "", email: "" }, payment: "cash_due", method: "cash", notes: "", createdAt: startsAt(0),
    submittedAt: startsAt(0), acceptanceDeadline: null, reservationExpiresAt: null, reservationReleased: false, unavailableProductIds: [],
    providerIntentId: null, refundId: null, refundAttempt: 0, revision: 1
  });
  const editing: IndividualOrder | undefined = edit ? {
    ...result({ surface, channel: "phone", fingerprint: "old", idempotencyKey: "original",
      cart: { storeId: store.id, mode: "pickup", notes: "", slotId: "old", lines: [{ productId: "pizza", notes: "", quantity: 1, optionIds: [] }] } }),
    revision: 5, status: "preparing", method: "card", payment: "paid",
    fulfillmentWindow: { slotId: "a", slotStartsAt: startsAt(0) }
  } : undefined;
  const editor = (value: IndividualStore) => <OrderComposer store={value} api={api} disabled={false} surface={surface} onCreated={onCreated} editing={editing} />;
  const view = render(editor(store));
  const cashOnly = () => view.rerender(editor({ ...store, cashOnly: true }));
  if (!edit) {
    click("Nuovo ordine");
    click(/Margherita/);
  }
  return { cashOnly, operatorContact, quote, previewOperatorOrder, createOperatorOrder, readOperatorOrder, onCreated, result };
}
async function selectSlot(id: string) {
  fireEvent.change(screen.getByLabelText("Orario"), { target: { value: id } });
  await waitFor(() => expect(screen.getByRole("button", { name: "Conferma ordine" }).hasAttribute("disabled")).toBe(false));
}
describe("Creazione operatore", () => {
  it("integra la bacheca, il trasporto HTTP e la riapertura di una comanda già accettata", async () => {
    const now = new Date().toISOString();
    const item = { id: "pizza", name: "Margherita", description: "", priceCents: 750, allergens: [], options: [], ingredients: {}, available: true };
    const catalog = { id: "seat", products: [item], ingredients: [], timeZone: "Europe/Rome",
      slots: [{ id: "a", startsAt: now, endsAt: new Date(Date.now() + 600000).toISOString(), capacity: 2 }] };
    const quote = { slotId: "a", slotStartsAt: now, subtotalCents: 750, deliveryCents: 0, totalCents: 750, fingerprint: "stamp",
      lines: [{ productId: "pizza", name: item.name, quantity: 1, unitCents: 750, notes: "", optionIds: [] }] };
    let saved: IndividualOrder | undefined;
    const writes: OperatorOrderInput[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const route = url.replace("/api/pilot/v1/pilot", "");
      if (route === "/stores/seat") return Response.json(catalog);
      if (route === "/stores/seat/operational-board/settings") return Response.json({ settings: { departments: [] } });
      if (route === "/stores/seat/operational-board") return Response.json({
        version: "v", serverTime: now, timeZone: catalog.timeZone, runs: [],
        orders: saved ? [{ order: saved, work: [], risk: null }] : []
      });
      if (route === "/operator/quote") return Response.json(quote);
      if (route === "/operator/orders" && init.method === "POST") {
        const input: OperatorOrderInput = JSON.parse(String(init.body));
        writes.push(input);
        saved = {
          id: "test1234", storeId: catalog.id, customerId: "guest:test1234", status: "accepted",
          operator: { actorId: "staff", channel: input.channel }, cart: input.cart, quote,
          contact: { name: "", phone: "", email: "" }, payment: "cash_due", method: "cash", notes: input.cart.notes,
          createdAt: now, submittedAt: now, acceptanceDeadline: null, reservationExpiresAt: null, reservationReleased: false,
          unavailableProductIds: [], providerIntentId: null, refundId: null, refundAttempt: 0, revision: writes.length
        };
        return Response.json(saved);
      }
      throw new Error(route);
    });
    render(<AdminToastProvider><OperationalBoardShell storeId="seat" rules={false} superadmin={false} /></AdminToastProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Nuovo ordine" }));
    click(/Margherita/);
    await selectSlot("a");
    click("Conferma ordine");
    fireEvent.click(await screen.findByRole("button", { name: /Ritiro.*Telefono/ }));
    click("Modifica ordine");
    fireEvent.change(screen.getByLabelText("Note ordine"), { target: { value: "Ben cotta" } });
    await waitFor(() => expect(screen.getByRole("button", { name: "Conferma ordine" }).hasAttribute("disabled")).toBe(false));
    click("Conferma ordine");
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]).toMatchObject({ edit: { orderId: "test1234", expectedRevision: 1 }, cart: { notes: "Ben cotta" } });
  });

  it("conserva la revisione e richiede conferma di lavorazioni e differenza prima di modificare", async () => {
    const f = setup("orders", true);
    expect(screen.getByRole("dialog", { name: "Modifica ordine" })).toBeTruthy();
    expect(screen.queryByLabelText("Telefono")).toBeNull();
    f.previewOperatorOrder.mockResolvedValue({ ...f.quote,
      editImpact: { differenceCents: 750, settlementRequired: true, started: ["Forno"] } });
    f.createOperatorOrder.mockImplementationOnce(async input => f.result(input));
    click("+");
    await screen.findByText("Preparazione già iniziata.");
    expect(screen.getByRole("button", { name: "Conferma ordine" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByLabelText(/Differenza incassata/));
    click("Conferma ordine");
    expect(f.createOperatorOrder).not.toHaveBeenCalled();
    click("Conferma comunque");
    await waitFor(() => expect(f.onCreated).toHaveBeenCalledTimes(1));
    expect(f.createOperatorOrder.mock.calls[0][0]).toMatchObject({
      channel: "online", edit: { orderId: "order", expectedRevision: 5 },
      cart: { slotId: "a", lines: [{ quantity: 2 }] }, confirmWork: true, settledDifferenceCents: 750
    });
  });
  it("riconosce il cliente della sede alla fine della digitazione e svuota gli indirizzi al cambio di numero", async () => {
    const f = setup("board");
    const phone = screen.getByLabelText("Telefono");
    fireEvent.change(phone, { target: { value: "111" } });
    fireEvent.blur(phone);
    expect(f.operatorContact).not.toHaveBeenCalled();
    const address = { text: "Via di prova 1", latitude: 45, longitude: 9 };
    f.operatorContact.mockResolvedValueOnce({ name: "Mario", addresses: [address] });
    fireEvent.change(phone, { target: { value: "1111111111" } });
    fireEvent.blur(phone);
    expect(f.operatorContact).toHaveBeenCalledWith("store", "1111111111");
    await screen.findByDisplayValue("Mario");
    click("Consegna");
    click(address.text);
    await selectSlot("a");
    expect(f.previewOperatorOrder.mock.calls[0][0].cart.address).toEqual(address);
    fireEvent.change(phone, { target: { value: "2222222222" } });
    expect(screen.queryByDisplayValue("Mario")).toBeNull();
    expect(screen.queryByText(address.text)).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>("Indirizzo di consegna").value).toBe("");
  });
  it("richiede una conferma distinta e la perde appena cambia la comanda", async () => {
    const f = setup("board");
    f.previewOperatorOrder.mockResolvedValueOnce({ ...f.quote,
      operatorWarning: { kitchen: true, riders: false, ovenUnits: 1 } });
    await selectSlot("a");
    expect(screen.getByText("Capacità della cucina superata.")).toBeTruthy();
    click("Conferma ordine");
    expect(f.createOperatorOrder).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Conferma comunque" })).toBeTruthy();
    f.previewOperatorOrder.mockResolvedValueOnce({ ...f.quote, fingerprint: "updated",
      operatorWarning: { kitchen: true, riders: false, ovenUnits: 2 } });
    click("+");
    expect(screen.queryByRole("button", { name: "Conferma comunque" })).toBeNull();
    await screen.findByText(/Posti forno richiesti: 2/);
    f.createOperatorOrder.mockImplementationOnce(async input => f.result(input));
    click("Conferma ordine");
    click("Conferma comunque");
    await waitFor(() => expect(f.onCreated).toHaveBeenCalledTimes(1));
    expect(f.createOperatorOrder.mock.calls[0][0]).toMatchObject({ fingerprint: "updated", confirmOverride: true });
  });
  it("limita la bacheca a oggi e riconcilia la risposta persa senza duplicare la comanda", async () => {
    const f = setup("board");
    expect(screen.queryByLabelText("Data")).toBeNull();
    expect(screen.getByLabelText("Orario").querySelector('[value="b"]')).toBeNull();
    click("Banco");
    await selectSlot("a");
    expect(f.createOperatorOrder).not.toHaveBeenCalled();
    f.createOperatorOrder.mockImplementationOnce(async input => {
      f.readOperatorOrder.mockResolvedValueOnce(f.result(input));
      throw new Error("offline");
    });
    click("Conferma ordine");
    await waitFor(() => expect(f.onCreated).toHaveBeenCalledTimes(1));
    expect(f.createOperatorOrder).toHaveBeenCalledTimes(1);
    const input = f.createOperatorOrder.mock.calls[0][0];
    expect(input).toMatchObject({ channel: "counter", surface: "board", fingerprint: "abc", cart: { slotId: "a" } });
    expect(input.phone).toBeUndefined();
    expect(input.collectedExternally).toBeUndefined();
    expect(f.readOperatorOrder).toHaveBeenCalledWith("store", input.idempotencyKey);
  });
  it("richiede di deselezionare l’incasso esterno se la sede passa ai soli contanti", async () => {
    const f = setup("board");
    click("Banco");
    await selectSlot("a");
    fireEvent.click(screen.getByLabelText("Pagamento elettronico esterno"));
    f.cashOnly();
    expect(screen.getByRole("button", { name: "Conferma ordine" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByLabelText("Pagamento elettronico esterno"));
    expect(screen.queryByLabelText("Pagamento elettronico esterno")).toBeNull();
    expect(f.createOperatorOrder).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Conferma ordine" }).hasAttribute("disabled")).toBe(false);
  });
  it("consente un ordine futuro e conserva chiave e composizione dopo un errore incerto", async () => {
    const f = setup("orders");
    const day = screen.getByLabelText<HTMLSelectElement>("Data");
    fireEvent.change(day, { target: { value: day.options[1].value } });
    fireEvent.click(screen.getByLabelText("Pagamento elettronico esterno"));
    await selectSlot("b");
    f.createOperatorOrder.mockRejectedValueOnce(new Error("offline")).mockImplementationOnce(async input => f.result(input));
    click("Conferma ordine");
    await screen.findByRole("button", { name: "Riprova" });
    click("Riprova");
    await waitFor(() => expect(f.onCreated).toHaveBeenCalledTimes(1));
    expect(f.createOperatorOrder.mock.calls[0][0]).toMatchObject({ surface: "orders", collectedExternally: true, cart: { slotId: "b" } });
    expect(f.createOperatorOrder.mock.calls[1][0]).toEqual(f.createOperatorOrder.mock.calls[0][0]);
    expect(f.readOperatorOrder).toHaveBeenCalledTimes(2);
  });
});