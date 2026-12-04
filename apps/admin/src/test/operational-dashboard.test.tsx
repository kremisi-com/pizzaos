import { afterEach, describe, expect, it, vi } from "vitest";
import type { GroupOperationalOrder } from "@pizzaos/domain";
import { cleanupDom, domFireEvent, domScreen, domWithin, renderDom } from "@pizzaos/testing";
import { OperationalDashboard } from "../composition/operational-dashboard";
import { LiveOrdersSummaryCard } from "../composition/admin-dashboard-cards";

afterEach(() => { cleanupDom(); vi.unstubAllGlobals(); });
const group = (id: string, status: GroupOperationalOrder["status"]): GroupOperationalOrder => ({ id, status, storeId: "store", revision: 1, participants: [], payments: [] });
const props = { storeId: "store", orders: [], connection: "Aggiornamenti in tempo reale", refreshVersion: 0, onNavigate: vi.fn() };

describe("operational dashboard group summary", () => {
  it("counts open and closed groups without expanded group cards, and refreshes the count with incoming data", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 503 })));
    const view = renderDom(<OperationalDashboard {...props} groups={[group("open", "open"), group("closed", "closed"), group("cancelled", "cancelled"), group("submitted", "submitted")]} />);
    expect(domWithin(domScreen.getByRole("group", { name: "Gruppi aperti" })).getByText("2")).toBeTruthy();
    expect(domScreen.queryByRole("heading", { name: "Ordine di gruppo" })).toBeNull();
    expect(domScreen.queryByRole("button", { name: /rimborsa/i })).toBeNull();
    view.rerender(<OperationalDashboard {...props} groups={[group("open", "submitted"), group("closed", "cancelled")]} />);
    expect(domWithin(domScreen.getByRole("group", { name: "Gruppi aperti" })).getByText("0")).toBeTruthy();
    domFireEvent.click(domScreen.getByRole("button", { name: "Apri coda ordini" }));
    expect(props.onNavigate).toHaveBeenCalledWith("orders");
    expect(domScreen.getByText("in attesa del cliente")).toBeTruthy();
    expect(domScreen.getByText("rimborsi da gestire")).toBeTruthy();
  });

  it("defaults to zero groups and leaves the shared demo card without a group count unchanged", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 503 })));
    const view = renderDom(<OperationalDashboard {...props} />);
    expect(domWithin(domScreen.getByRole("group", { name: "Gruppi aperti" })).getByText("0")).toBeTruthy();
    view.unmount();
    renderDom(<LiveOrdersSummaryCard pendingOrdersCount={0} preparingOrdersCount={0} outForDeliveryOrdersCount={0} readyOrdersCount={0} onOpenOrders={() => undefined} demo />);
    expect(domScreen.queryByText("Gruppi aperti")).toBeNull();
  });
});
