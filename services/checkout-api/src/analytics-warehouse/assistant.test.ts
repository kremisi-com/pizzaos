import { describe, expect, it, vi } from "vitest";
import type { PilotAnalyticsOverview } from "@pizzaos/domain";
import { createWarehouseAssistant } from "./assistant";

const overview: PilotAnalyticsOverview = {
  status: "current", storeIds: ["private-store-key"], scope: "store", brandAvailable: false,
  fromDate: "2026-12-10", throughDate: "2026-12-11", coverageFrom: "2026-12-01",
  updatedAt: "2026-12-11T12:00:00Z", metricVersion: "d59-d60.v1", revenueCurrency: "EUR",
  totals: { completedOrders: 2, cancelledOrders: 0, salesCents: 1600, averageOrderCents: 800 },
  products: [{ storeId: "private-store-key", productId: "private-product-id", name: "Margherita", quantity: 2 }],
  workload: [], forecast: [],
  proposals: [{ id: "proposal-secret", productId: "private-product-id", productName: "Margherita",
    currentPriceCents: 800, proposedPriceCents: 900, reason: "internal reason", status: "pending" }]
};

function answer() {
  return Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: "Sono state vendute due Margherite." }] }] });
}

describe("Dot per gli operatori", () => {
  it("riusa l'analisi e invia soltanto la vista aggregata del quesito", async () => {
    const transport = vi.fn<typeof fetch>(async () => answer());
    const analyze = createWarehouseAssistant({ key: "test-key", model: "test-model", transport });
    const contaminated = { ...overview, notes: "private-order", deliveryInstructions: "private-rider",
      products: overview.products.map(product => ({ ...product, notes: "private-line" })) };
    await expect(analyze?.("products", contaminated)).resolves.toMatchObject({ text: "Sono state vendute due Margherite.", updatedAt: overview.updatedAt });
    await analyze?.("products", { ...overview, updatedAt: "2026-12-11T12:05:00Z" });
    expect(transport).toHaveBeenCalledTimes(1);
    const [url, options] = transport.mock.calls[0];
    const request = JSON.parse(String(options?.body));
    expect(url).toBe("https://api.openai.com/v1/responses");
    expect(request.store).toBe(false);
    expect(JSON.parse(request.input).report).toEqual([{ seat: 1, name: "Margherita", quantity: 2 }]);
    for (const hidden of ["proposal-secret", "private-store-key", "private-product-id", "private-order", "private-line", "private-rider"]) expect(request.input).not.toContain(hidden);
  });

  it("rifiuta dati scaduti e consente di riprovare un errore temporaneo del provider", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({}, { status: 503 })).mockImplementation(async () => answer());
    const analyze = createWarehouseAssistant({ key: "test-key", model: "test-model", transport });
    await expect(analyze?.("sales", { ...overview, status: "stale" })).rejects.toMatchObject({ code: "service_unavailable" });
    expect(transport).not.toHaveBeenCalled();
    await expect(analyze?.("sales", overview)).rejects.toMatchObject({ code: "service_unavailable" });
    await expect(analyze?.("sales", overview)).resolves.toMatchObject({ metricVersion: overview.metricVersion });
  });
});
