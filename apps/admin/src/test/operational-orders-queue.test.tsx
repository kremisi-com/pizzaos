import { afterEach, describe, expect, it, vi } from "vitest";
import type { GroupOperationalOrder, GroupSharePayment, IndividualOrder, IndividualProduct } from "@pizzaos/domain";
import { cleanupDom, domFireEvent, domScreen, domWithin, renderDom } from "@pizzaos/testing";
import { OperationalOrders } from "../features/orders";

afterEach(cleanupDom);

const products: IndividualProduct[] = [{
  id: "pizza", name: "Pizza Margherita", description: "", priceCents: 800,
  available: true, allergens: [], ingredients: {}, options: [],
}];
const paid: GroupSharePayment = { id: "share-giulia", participantId: "giulia", amountCents: 1600, status: "paid" };
function group(payment: GroupSharePayment = paid): GroupOperationalOrder {
  return {
    id: "group-1", storeId: "store-1", revision: 1, status: "open", payments: [payment],
    participants: [
      { id: "host", name: "Andrea", host: true, lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "" }] },
      { id: "giulia", name: "Giulia", host: false, lines: [{ productId: "pizza", quantity: 2, optionIds: [], notes: "Ben cotte" }], payment },
    ],
  };
}

function canonicalOrder(): IndividualOrder {
  return {
    id: "order-1", storeId: "store-1", customerId: "host", revision: 1,
    cart: { storeId: "store-1", mode: "pickup", slotId: "evening", notes: "", lines: [{ productId: "pizza", quantity: 3, optionIds: [], notes: "" }] },
    quote: { fingerprint: "quote", subtotalCents: 2400, deliveryCents: 0, totalCents: 2400, slotId: "evening", slotStartsAt: "2026-11-27T20:00:00.000Z", lines: [{ productId: "pizza", name: "Pizza Margherita", quantity: 3, unitCents: 800, optionIds: [], notes: "" }] },
    contact: { name: "Andrea", email: "host@example.test", phone: "3331234567" },
    status: "pending_payment", payment: "requires_action", method: "card", notes: "",
    createdAt: "2026-11-27T18:00:00.000Z", submittedAt: null, acceptanceDeadline: null,
    reservationExpiresAt: "2026-11-27T18:15:00.000Z", reservationReleased: false,
    unavailableProductIds: [], providerIntentId: "provider-1", refundId: null, refundAttempt: 0,
    settlement: { groupId: "group-1", prepaidCents: 1600, remainingCents: 800, paidCents: 1600, cashDueCents: 0, refundedCents: 0, refundPendingCents: 0, refundFailedCents: 0 },
  };
}

const props = { products, busy: false, onRefresh: vi.fn(), onAction: vi.fn(async () => undefined), onRefund: vi.fn(async () => undefined) };
const confirmed = (): IndividualOrder => ({ ...canonicalOrder(), submittedAt: "2026-11-27T18:05:00.000Z", status: "accepted", payment: "paid" });
const individual = (): IndividualOrder => ({ ...confirmed(), id: "individual-1", settlement: undefined, contact: { name: "Cliente singolo", email: "single@example.test", phone: "3339876543" } });
const table = () => domWithin(domScreen.getByRole("table"));
const details = () => domWithin(domScreen.getByRole("complementary"));
const links = () => table().getAllByRole("button").map(button => button.textContent);

function openGroup(id = "group-1") {
  domFireEvent.click(table().getByRole("button", { name: new RegExp(`Apri ordine di gruppo ${id} `) }));
}

describe("unified operational orders queue", () => {
  it("requires explicit return of the external payment and binds the amount to the current revision", () => {
    const order: IndividualOrder = { ...individual(), operator: { channel: "phone", actorId: "op" }, providerIntentId: null, method: "external" };
    const onAction = vi.fn(async () => undefined);
    const view = (value: IndividualOrder) => <OperationalOrders {...props} orders={[value]} groups={[]} onAction={onAction} />;
    const { rerender } = renderDom(view(order));
    domFireEvent.click(table().getAllByRole("button")[0]);
    expect(details().getByText(/Pagamento elettronico esterno.*Incassato/)).toBeTruthy();
    domFireEvent.click(details().getByText("Annulla ordine"));
    domFireEvent.click(details().getByText("Conferma annullamento"));
    expect(onAction).not.toHaveBeenCalled();
    domFireEvent.click(details().getByLabelText(/Ho già restituito 24,00/));
    rerender(view({ ...order, revision: 2 }));
    domFireEvent.click(details().getByText("Annulla ordine"));
    domFireEvent.click(details().getByText("Conferma annullamento"));
    expect(onAction).not.toHaveBeenCalled();
    domFireEvent.click(details().getByLabelText(/Ho già restituito 24,00/));
    domFireEvent.click(details().getByText("Conferma annullamento"));
    expect(onAction).toHaveBeenCalledWith(order.id, { action: "cancel", externalReturn: { confirmed: true, amountCents: 2400, expectedRevision: 2 } });
  });

  it("puts partial-paid groups among individual orders, with details only in the selected side panel", () => {
    renderDom(<OperationalOrders {...props} orders={[individual()]} groups={[group()]} />);
    expect(links()).toEqual(["#individu", "#group-1"]);
    expect(domWithin(domScreen.getAllByRole("article").find(article => domWithin(article).queryByText("Da accettare"))!).getByText("0")).toBeTruthy();
    expect(domWithin(domScreen.getByText("Ordini in corso").closest("article")!).getByText("1")).toBeTruthy();
    expect(domScreen.queryByRole("region", { name: "Ordini di gruppo ancora in corso" })).toBeNull();
    expect(domScreen.queryByText("Giulia")).toBeNull();
    openGroup();
    expect(details().getByText("Giulia")).toBeTruthy();
    expect(details().getByText(/Ben cotte/)).toBeTruthy();
    expect(details().queryByRole("button", { name: /accetta|prepara/i })).toBeNull();
    expect(details().getByRole("button", { name: /Rimborsa quota Giulia/ })).toBeTruthy();
    const row = table().getByRole("button", { name: /Apri ordine di gruppo/ }).closest("tr")!;
    expect(domWithin(row).getAllByText("—")).toHaveLength(2);
    expect(domWithin(row).getByText(/16,00/)).toBeTruthy();
    expect(domWithin(row).getAllByText("Pagato")).toHaveLength(2);
  });

  it("orders mixed rows newest first, resolves ties by ID and keeps undated groups last", () => {
    const newer = { ...group(), id: "new-group", createdAt: "2026-11-27T19:00:00.000Z" };
    renderDom(<OperationalOrders {...props} orders={[individual()]} groups={[{ ...group(), id: "z-legacy" }, newer, { ...group(), id: "a-legacy" }, { ...group(), id: "z-tie", createdAt: individual().createdAt }]} />);
    expect(links()).toEqual(["#new-grou", "#individu", "#z-tie", "#a-legacy", "#z-legacy"]);
  });

  it("searches participant names and IDs, filters groups and cancelled entries, and clears stale details", () => {
    renderDom(<OperationalOrders {...props} orders={[individual()]} groups={[group(), { ...group(), id: "cancelled-group", status: "cancelled" }]} />);
    const search = domScreen.getByRole("textbox");
    domFireEvent.change(search, { target: { value: "Giulia" } });
    expect(links()).toEqual(["#cancelle", "#group-1"]);
    domFireEvent.change(domScreen.getByRole("combobox"), { target: { value: "group_in_progress" } });
    expect(links()).toEqual(["#group-1"]);
    domFireEvent.change(domScreen.getByRole("combobox"), { target: { value: "cancelled" } });
    expect(links()).toEqual(["#cancelle"]);
    expect(details().getByText("Annullato")).toBeTruthy();
    domFireEvent.change(search, { target: { value: "individual-1" } });
    expect(domScreen.queryByRole("complementary")).toBeNull();
    expect(domScreen.getByText("Nessun ordine trovato.")).toBeTruthy();
    domFireEvent.change(domScreen.getByRole("combobox"), { target: { value: "" } });
    expect(links()).toEqual(["#individu"]);
  });

  it("paginates one mixed dataset and selects the first visible entry when changing pages", () => {
    const groups = Array.from({ length: 11 }, (_, index) => ({ ...group(), id: `group-${String(index).padStart(2, "0")}` }));
    renderDom(<OperationalOrders {...props} orders={[individual()]} groups={groups} />);
    expect(links()).toHaveLength(10);
    openGroup("group-00");
    domFireEvent.click(domScreen.getByRole("button", { name: "Pagina successiva" }));
    expect(links()).toEqual(["#group-09", "#group-10"]);
    expect(details().getByRole("article", { name: "Ordine di gruppo group-09" })).toBeTruthy();
    expect(domScreen.getByText("Mostra 11–12 di 12 ordini")).toBeTruthy();
  });

  it.each(["order-first", "group-first"])("keeps one selected entry when submission reads arrive %s", sequence => {
    const draft = { ...group(), orderId: "order-1" };
    const view = renderDom(<OperationalOrders {...props} orders={[individual(), canonicalOrder()]} groups={[draft]} />);
    openGroup();
    view.rerender(<OperationalOrders {...props} orders={[individual(), sequence === "order-first" ? confirmed() : canonicalOrder()]} groups={[{ ...draft, status: sequence === "group-first" ? "submitted" : "open" }]} />);
    expect(links()).toHaveLength(2);
    expect(table().getAllByRole("button", { pressed: true })).toHaveLength(1);
    expect(details().getByRole("button", { name: /Rimborsa quota Giulia/ })).toBeTruthy();
    view.rerender(<OperationalOrders {...props} orders={[individual(), confirmed()]} groups={[{ ...draft, status: "submitted" }]} />);
    expect(links()).toHaveLength(2);
    expect(table().getByRole("button", { name: /Apri ordine order-1/, pressed: true })).toBeTruthy();
    expect(details().getByText("Accettato")).toBeTruthy();
    expect(details().getByRole("button", { name: "Inizia preparazione" })).toBeTruthy();
  });

  it("retains selection when canonical creation moves the group to another page", () => {
    const groups = Array.from({ length: 11 }, (_, index) => ({ ...group(), id: `old-${String(index).padStart(2, "0")}`, createdAt: "2026-11-27T17:00:00.000Z" }));
    const draft = { ...group(), orderId: "order-1" };
    const view = renderDom(<OperationalOrders {...props} orders={[]} groups={[...groups, draft]} />);
    domFireEvent.click(domScreen.getByRole("button", { name: "Pagina successiva" }));
    openGroup();
    view.rerender(<OperationalOrders {...props} orders={[confirmed()]} groups={[...groups, { ...draft, status: "submitted" }]} />);
    expect(table().getByRole("button", { name: /Apri ordine order-1/, pressed: true })).toBeTruthy();
  });

  it.each(["refund_pending", "refund_failed", "refunded"] as const)("shows %s ledger states without counting them as paid", status => {
    renderDom(<OperationalOrders {...props} orders={[]} groups={[group({ ...paid, status })]} />);
    expect(table().getByText(/0,00/)).toBeTruthy();
    expect(details().getByRole("region", { name: "Pagamenti e rimborsi del gruppo" }).textContent).toMatch(/Rimborso|Rimborsato/);
    expect(details().queryByRole("button", { name: /accetta|prepara/i })).toBeNull();
  });

  it("finds the canonical order by group ID even before its group projection arrives", () => {
    renderDom(<OperationalOrders {...props} orders={[confirmed()]} groups={[]} />);
    domFireEvent.change(domScreen.getByRole("textbox"), { target: { value: "group-1" } });
    expect(links()).toEqual(["#order-1"]);
  });

  it("renders groups independently of the optional refund callback", () => {
    renderDom(<OperationalOrders {...props} onRefund={undefined} orders={[]} groups={[group()]} />);
    expect(links()).toEqual(["#group-1"]);
    expect(details().getByText("Giulia")).toBeTruthy();
    expect(details().queryByRole("button", { name: /rimborsa/i })).toBeNull();
  });

  it("resets selection and search when the composition switches the keyed store", () => {
    const view = renderDom(<OperationalOrders key="store-1" {...props} orders={[]} groups={[group()]} />);
    domFireEvent.change(domScreen.getByRole("textbox"), { target: { value: "Giulia" } });
    view.rerender(<OperationalOrders key="store-2" {...props} orders={[]} groups={[]} />);
    expect(domScreen.getByRole("textbox").getAttribute("value")).toBe("");
    expect(domScreen.queryByRole("complementary")).toBeNull();
    expect(domScreen.getByText("Non ci sono ordini per questa sede.")).toBeTruthy();
  });
});
