import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PilotAnalyticsApi, PilotAnalyticsOverview } from "@pizzaos/domain";
import { createPilotAnalyticsApi } from "../composition/api/pilot-analytics-api";
import { PilotAnalyticsPanel } from "../features/pilot-analytics";
import { render } from "./render-with-admin-toasts";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function overview(overrides: Partial<PilotAnalyticsOverview> = {}): PilotAnalyticsOverview {
  return {
    scope: "store", brandAvailable: true, storeIds: ["roma"],
    fromDate: "2026-11-05", throughDate: "2026-11-05",
    status: "current", metricVersion: "1", revenueCurrency: "EUR", updatedAt: "2026-11-05T19:00:00Z", coverageFrom: "2026-11-01",
    totals: { completedOrders: 2, salesCents: 3001, averageOrderCents: 1501, cancelledOrders: 1 },
    products: [{ storeId: "roma", productId: "margherita", name: "Margherita", quantity: 3 }],
    workload: [{ storeId: "roma", localDate: "2026-11-05", startsAt: "2026-11-05T18:00:00Z",
      endsAt: "2026-11-05T18:30:00Z", capacity: 12, occupied: 8, submittedOrders: 7 }],
    forecast: [{ storeId: "roma", localDate: "2026-11-06", startsAt: "2026-11-06T18:00:00Z",
      endsAt: "2026-11-06T18:30:00Z", capacity: 12, expectedOrders: null, lowerOrders: null,
      upperOrders: null, issuedAt: "2026-11-05T18:00:00Z" }],
    proposals: [{ id: "p1", productId: "margherita", productName: "Margherita",
      currentPriceCents: 600, proposedPriceCents: 650, reason: "Domanda nelle fasce di punta", status: "pending" }],
    ...overrides
  };
}

describe("Analytics & AI warehouse", () => {
  it("calls the same-origin overview and proposal routes through the transport adapter", async () => {
    const snapshot = overview();
    const proposal = snapshot.proposals[0];
    const request = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json(snapshot))
      .mockResolvedValueOnce(Response.json(proposal, { status: 201 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json({ text: "Analisi", updatedAt: snapshot.updatedAt, metricVersion: snapshot.metricVersion }));
    const api = createPilotAnalyticsApi();
    await expect(api.overview?.({
      storeId: "roma / centro", period: "custom", scope: "brand", fromDate: "2026-11-01", throughDate: "2026-11-05"
    })).resolves.toEqual(snapshot);
    await expect(api.draftPriceProposal?.("roma / centro", { productId: "margherita", proposedPriceCents: 650 })).resolves.toEqual(proposal);
    await expect(api.confirmPriceProposal?.("roma / centro", "p/1")).resolves.toBeUndefined();
    const insightQuery = { scope: "brand", period: "last_7_days", kind: "workload" } as const;
    await expect(api.insight?.("roma / centro", insightQuery)).resolves.toMatchObject({ text: "Analisi" });
    const base = "/api/pilot/v1/pilot/stores/roma%20%2F%20centro/analytics";
    expect(request).toHaveBeenNthCalledWith(1, `${base}/overview?period=custom&fromDate=2026-11-01&throughDate=2026-11-05&scope=brand`, {
      method: "GET", credentials: "same-origin", cache: "no-store"
    });
    expect(request).toHaveBeenNthCalledWith(2, `${base}/price-proposals`, {
      method: "POST", credentials: "same-origin", cache: "no-store", headers: { "content-type": "application/json" },
      body: JSON.stringify({ productId: "margherita", proposedPriceCents: 650 })
    });
    expect(request).toHaveBeenNthCalledWith(3, `${base}/price-proposals/p%2F1/confirm`, {
      method: "POST", credentials: "same-origin", cache: "no-store"
    });
    expect(request).toHaveBeenNthCalledWith(4, `${base}/insight`, {
      method: "POST", credentials: "same-origin", cache: "no-store", headers: { "content-type": "application/json" },
      body: JSON.stringify(insightQuery)
    });
  });

  it("asks Dot using the active analytics filters and discards a late answer from another scope", async () => {
    const current = overview({ assistantAvailable: true });
    const read = vi.fn().mockResolvedValueOnce(current).mockResolvedValueOnce(current)
      .mockResolvedValue(overview({ scope: "brand", storeIds: ["roma", "milano"], assistantAvailable: true, proposals: [] }));
    let finish!: (value: { text: string; updatedAt: string; metricVersion: string }) => void;
    const pending = new Promise<{ text: string; updatedAt: string; metricVersion: string }>(resolve => { finish = resolve; });
    const ask = vi.fn().mockReturnValueOnce(pending).mockResolvedValue({
      text: "Sono stati osservati più ordini a cena.", updatedAt: "2026-11-05T19:00:00Z", metricVersion: "d59-d60.v1"
    });
    render(<PilotAnalyticsPanel storeId="roma" api={{ report: vi.fn(), overview: read, insight: ask }} />);
    const initial = await screen.findByRole("region", { name: "Dot" });
    fireEvent.change(screen.getByLabelText("Periodo"), { target: { value: "last_7_days" } });
    const filtered = await screen.findByRole("region", { name: "Dot" });
    expect(filtered).not.toBe(initial);
    fireEvent.change(within(filtered).getByLabelText("Domanda"), { target: { value: "products" } });
    fireEvent.click(within(filtered).getByRole("button", { name: "Analizza" }));
    expect(ask).toHaveBeenLastCalledWith("roma", { scope: "store", period: "last_7_days", kind: "products" });
    expect(within(filtered).getByRole("status").textContent).toContain("Analisi in corso");
    fireEvent.change(screen.getByLabelText("Ambito"), { target: { value: "brand" } });
    const brand = await screen.findByRole("region", { name: "Dot" });
    await act(async () => finish({ text: "Risposta obsoleta", updatedAt: "2026-11-05T19:00:00Z", metricVersion: "old" }));
    expect(screen.queryByText("Risposta obsoleta")).toBeNull();
    fireEvent.change(within(brand).getByLabelText("Domanda"), { target: { value: "workload" } });
    fireEvent.click(within(brand).getByRole("button", { name: "Analizza" }));
    expect(ask).toHaveBeenLastCalledWith("roma", { scope: "brand", period: "last_7_days", kind: "workload" });
    await within(brand).findByText("Sono stati osservati più ordini a cena.");
    expect(within(brand).getByText(/d59-d60.v1/)).toBeTruthy();
  });

  it("retains a Dot answer for the same authorized brand set and hides it when a seat is removed", async () => {
    const brand = overview({ scope: "brand", storeIds: ["roma", "milano", "napoli"], assistantAvailable: true, proposals: [] });
    const read = vi.fn().mockResolvedValueOnce(overview({ assistantAvailable: true }))
      .mockResolvedValueOnce(brand).mockResolvedValueOnce({ ...brand, storeIds: ["napoli", "roma", "milano"] })
      .mockResolvedValue({ ...brand, storeIds: ["roma", "milano"] });
    const ask = vi.fn().mockResolvedValue({
      text: "Analisi delle tre sedi.", updatedAt: "2026-11-05T19:00:00Z", metricVersion: "d59-d60.v1"
    });
    const api: PilotAnalyticsApi = { report: vi.fn(), overview: read, insight: ask };
    const { rerender } = render(<PilotAnalyticsPanel storeId="roma" api={api} />);
    fireEvent.change(await screen.findByLabelText("Ambito"), { target: { value: "brand" } });
    fireEvent.click(within(await screen.findByRole("region", { name: "Dot" })).getByRole("button", { name: "Analizza" }));
    await screen.findByText("Analisi delle tre sedi.");

    rerender(<PilotAnalyticsPanel storeId="roma" api={api} refreshVersion={1} />);
    await screen.findByText("Analisi delle tre sedi.");
    rerender(<PilotAnalyticsPanel storeId="roma" api={api} refreshVersion={2} />);
    await screen.findByRole("region", { name: "Dot" });
    expect(screen.queryByText("Analisi delle tre sedi.")).toBeNull();
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("shows a safe failure to generate a Dot insight and withholds Dot for stale data", async () => {
    const read = vi.fn().mockResolvedValueOnce(overview({ assistantAvailable: true }))
      .mockResolvedValue(overview({ status: "stale", assistantAvailable: true }));
    const ask = vi.fn().mockRejectedValue(new Error("provider secret"));
    render(<PilotAnalyticsPanel storeId="roma" api={{ report: vi.fn(), overview: read, insight: ask }} />);
    const dot = await screen.findByRole("region", { name: "Dot" });
    fireEvent.click(within(dot).getByRole("button", { name: "Analizza" }));
    expect(await within(dot).findByRole("alert")).toBeTruthy();
    expect(screen.queryByText(/provider secret/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Periodo"), { target: { value: "last_7_days" } });
    await screen.findByText(/Dati in ritardo/);
    expect(screen.queryByRole("region", { name: "Dot" })).toBeNull();
  });

  it("uses the warehouse and offers brand scope only when authorized by the service", async () => {
    const read = vi.fn().mockResolvedValueOnce(overview()).mockResolvedValueOnce(overview({
      scope: "brand", storeIds: ["roma", "milano"], partialScope: true, totals: { completedOrders: 4, salesCents: 6060,
        averageOrderCents: 1515, cancelledOrders: 2 }, proposals: []
    }));
    const api: PilotAnalyticsApi = { report: vi.fn(), overview: read };
    render(<PilotAnalyticsPanel storeId="roma" api={api} />);
    await screen.findByText(/30,01/);
    expect(screen.getByText(/Dati aggiornati al/)).toBeTruthy();
    expect(screen.getByText(/Copertura dal/)).toBeTruthy();
    expect(screen.getByRole("table", { name: "Carico per fascia" })).toBeTruthy();
    expect(within(screen.getByRole("table", { name: "Previsioni per fascia" })).getByText("Storico insufficiente")).toBeTruthy();
    expect(api.report).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Ambito"), { target: { value: "brand" } });
    await screen.findByText(/60,60/);
    expect(screen.getByText(/Copertura parziale del marchio/)).toBeTruthy();
    expect(read).toHaveBeenLastCalledWith({ storeId: "roma", period: "today", scope: "brand" });
    expect(screen.queryByRole("button", { name: /Valuta modifica/ })).toBeNull();
  });

  it("shows single-seat menu interaction by layout revision with actual impressions and clicks", async () => {
    const menuTelemetry = {
      storeId: "roma", fromDate: "2026-11-05", throughDate: "2026-11-05", truncated: true,
      cells: [
        { menuId: "menu", layoutRevision: "94c3e9a1", sectionId: "pizze", position: 0, productId: "margherita", impressions: 12, clicks: 3 },
        { menuId: "menu", layoutRevision: "2f4adb8c", sectionId: "pizze", position: 1, productId: "diavola", impressions: 0, clicks: 1 }
      ]
    };
    const read = vi.fn().mockResolvedValueOnce(overview({ menuTelemetry }))
      .mockResolvedValueOnce(overview({ scope: "brand", storeIds: ["roma", "milano"], menuTelemetry }));
    const store = {
      id: "roma",
      menu: { id: "menu", name: "Menu sera", sections: [{ id: "pizze", name: "Pizze", productIds: ["margherita", "diavola"] }] },
      products: [{ id: "diavola", name: "Diavola", description: "", priceCents: 900, available: true, allergens: [], ingredients: {}, options: [] }]
    };
    render(<PilotAnalyticsPanel storeId="roma" catalog={store} api={{ report: vi.fn(), overview: read }} />);
    const table = await screen.findByRole("table", { name: "Interazioni nel menu" });
    expect(within(table).getAllByText(/Menu sera/)).toHaveLength(2);
    expect(within(table).getByText("94c3e9a1")).toBeTruthy();
    expect(within(table).getByText("2f4adb8c")).toBeTruthy();
    expect(within(table).getByText("25%")).toBeTruthy();
    expect(within(table).getByText("Diavola")).toBeTruthy();
    const noImpressions = within(table).getByRole("cell", { name: "Nessuna impressione registrata" });
    expect(noImpressions.textContent).toBe("—");
    expect(screen.getByText(/Elenco parziale/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Ambito"), { target: { value: "brand" } });
    await waitFor(() => expect(read).toHaveBeenLastCalledWith({ storeId: "roma", period: "today", scope: "brand" }));
    expect(screen.queryByRole("table", { name: "Interazioni nel menu" })).toBeNull();
  });

  it("refreshes only in the foreground without dropping the candidate or accepting a late old scope", async () => {
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    let finish!: (value: PilotAnalyticsOverview) => void;
    const slow = new Promise<PilotAnalyticsOverview>(resolve => { finish = resolve; });
    const read = vi.fn().mockResolvedValueOnce(overview())
      .mockReturnValueOnce(slow)
      .mockResolvedValue(overview({ scope: "brand", storeIds: ["roma", "milano"], proposals: [],
        totals: { completedOrders: 2, salesCents: 7070, averageOrderCents: 3535, cancelledOrders: 0 } }));
    const api: PilotAnalyticsApi = { report: vi.fn(), overview: read, draftPriceProposal: vi.fn() };
    await act(async () => { render(<PilotAnalyticsPanel storeId="roma" api={api} />); });
    fireEvent.change(screen.getByLabelText("Prodotto"), { target: { value: "margherita" } });
    fireEvent.change(screen.getByLabelText("Prezzo proposto (€)"), { target: { value: "6,70" } });

    visibility.mockReturnValue("hidden");
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(read).toHaveBeenCalledTimes(1);

    visibility.mockReturnValue("visible");
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(read).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText<HTMLInputElement>("Prezzo proposto (€)").value).toBe("6,70");
    expect(screen.getByText(/30,01/)).toBeTruthy();

    await act(async () => { fireEvent.change(screen.getByLabelText("Ambito"), { target: { value: "brand" } }); });
    await act(async () => finish(overview({ totals: { completedOrders: 2, salesCents: 4401, averageOrderCents: 2201, cancelledOrders: 1 } })));
    expect(screen.getByText(/70,70/)).toBeTruthy();
    expect(screen.queryByText(/44,01/)).toBeNull();
  });

  it("shows stale coverage and withholds the brand selector and proposal confirmation", async () => {
    const api: PilotAnalyticsApi = { report: vi.fn(), overview: vi.fn().mockResolvedValue(overview({
      status: "stale", brandAvailable: false
    })), confirmPriceProposal: vi.fn() };
    render(<PilotAnalyticsPanel storeId="roma" api={api} />);
    await screen.findByText(/Dati in ritardo/);
    expect(screen.queryByLabelText("Ambito")).toBeNull();
    expect(screen.queryByRole("button", { name: /Valuta modifica/ })).toBeNull();
  });

  it("requires an explicit confirmation, then reads the applied result after an uncertain response", async () => {
    const current = overview();
    const read = vi.fn().mockResolvedValueOnce(current).mockResolvedValueOnce(overview({
      proposals: current.proposals.map(proposal => ({ ...proposal, status: "applied" }))
    }));
    const confirm = vi.fn().mockRejectedValue(new Error("network disconnected"));
    render(<PilotAnalyticsPanel storeId="roma" api={{
      report: vi.fn(), overview: read, confirmPriceProposal: confirm
    }} />);
    fireEvent.click(await screen.findByRole("button", { name: /Valuta modifica/ }));
    const dialog = screen.getByRole("dialog", { name: "Conferma modifica di prezzo" });
    expect(within(dialog).getByText(/6,00.*6,50/)).toBeTruthy();
    expect(confirm).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Conferma modifica di prezzo" }));
    await screen.findByText(/· Applicata/);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveBeenCalledWith("roma", "p1");
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("falls back for a missing legacy route while surfacing a forbidden overview without fallback", async () => {
    const fetch = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ code: "not_found", message: "Percorso non disponibile." }, { status: 404 }))
      .mockResolvedValueOnce(Response.json({
        storeId: "roma",
        range: { fromDate: "2026-11-05", throughDate: "2026-11-05", timeZone: "Europe/Rome" },
        completedOrders: 2, salesCents: 5050, averageOrderCents: 2525, cancelledOrders: 1, topProducts: []
      }))
      .mockResolvedValueOnce(Response.json({ code: "forbidden", message: "Sede non autorizzata." }, { status: 403 }));
    const api = createPilotAnalyticsApi();
    const { rerender } = render(<PilotAnalyticsPanel storeId="roma" api={api} />);
    await screen.findByText(/50,50/);
    expect(fetch).toHaveBeenNthCalledWith(2, "/api/pilot/v1/pilot/stores/roma/analytics?period=today", {
      method: "GET", credentials: "same-origin", cache: "no-store"
    });
    rerender(<PilotAnalyticsPanel storeId="milano" api={api} />);
    await screen.findByText("Statistiche non disponibili.");
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(screen.queryByText(/50,50/)).toBeNull();
  });

  it("falls back to the operational report for unavailable warehouse data", async () => {
    const report = vi.fn().mockResolvedValue({
      storeId: "roma",
      range: { fromDate: "2026-11-05", throughDate: "2026-11-05", timeZone: "Europe/Rome" },
      completedOrders: 2, salesCents: 5050, averageOrderCents: 2525, cancelledOrders: 1, topProducts: []
    });
    const read = vi.fn().mockResolvedValue(overview({ status: "unavailable", brandAvailable: false }));
    render(<PilotAnalyticsPanel storeId="roma" api={{ overview: read, report }} />);
    await screen.findByText(/50,50/);
    expect(screen.getByText(/Riepilogo operativo/)).toBeTruthy();
    expect(screen.getByText(/Statistiche avanzate al momento indisponibili/)).toBeTruthy();
    expect(screen.queryByLabelText("Ambito")).toBeNull();
    expect(report).toHaveBeenCalledWith({ storeId: "roma", period: "today" });
  });

  it("keeps the proposed amount after changing scope and only prepares the candidate on submit", async () => {
    const current = overview({ proposals: [] });
    const proposal = overview().proposals[0];
    const read = vi.fn().mockResolvedValueOnce(current)
      .mockResolvedValueOnce(overview({ scope: "brand", storeIds: ["roma", "milano"], proposals: [] }))
      .mockResolvedValueOnce(current)
      .mockResolvedValueOnce(overview({ proposals: [proposal] }));
    const draft = vi.fn().mockRejectedValue(new Error("network disconnected"));
    const apply = vi.fn();
    render(<PilotAnalyticsPanel storeId="roma" api={{
      report: vi.fn(), overview: read, draftPriceProposal: draft, confirmPriceProposal: apply
    }} />);
    fireEvent.change(await screen.findByLabelText("Prodotto"), { target: { value: "margherita" } });
    fireEvent.change(screen.getByLabelText("Prezzo proposto (€)"), { target: { value: "6,50" } });
    fireEvent.change(screen.getByLabelText("Ambito"), { target: { value: "brand" } });
    expect(screen.queryByLabelText("Prezzo proposto (€)")).toBeNull();
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    fireEvent.change(screen.getByLabelText("Ambito"), { target: { value: "store" } });
    expect((await screen.findByLabelText<HTMLInputElement>("Prezzo proposto (€)")).value).toBe("6,50");
    expect(draft).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Prepara proposta" }));
    await screen.findByText("Proposta preparata.");
    expect(draft).toHaveBeenCalledWith("roma", { productId: "margherita", proposedPriceCents: 650 });
    expect(apply).not.toHaveBeenCalled();
  });

  it("does not display an old brand response after the active store changes", async () => {
    let finish!: (value: PilotAnalyticsOverview) => void;
    const slow = new Promise<PilotAnalyticsOverview>(resolve => { finish = resolve; });
    const read = vi.fn().mockResolvedValueOnce(overview()).mockReturnValueOnce(slow).mockResolvedValueOnce(overview({
      brandAvailable: false, storeIds: ["milano"], products: [{ storeId: "milano", productId: "diavola", name: "Diavola", quantity: 2 }],
      proposals: []
    }));
    const api: PilotAnalyticsApi = { report: vi.fn(), overview: read };
    const { rerender } = render(<PilotAnalyticsPanel storeId="roma" api={api} />);
    fireEvent.change(await screen.findByLabelText("Ambito"), { target: { value: "brand" } });
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    rerender(<PilotAnalyticsPanel storeId="milano" api={api} />);
    await screen.findByText("Diavola");
    await act(async () => finish(overview({ scope: "brand" })));
    expect(screen.queryByLabelText("Ambito")).toBeNull();
    expect(screen.queryByText("Margherita")).toBeNull();
    expect(screen.getByText("Diavola")).toBeTruthy();
  });
});
