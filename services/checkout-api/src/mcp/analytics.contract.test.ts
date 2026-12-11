// @vitest-environment node
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import { createOrderingService } from "../ordering-service";
import { customer, memoryRepository, operator, root, TestPayments } from "../promotions/promotions.test-fixture";
import { makePizzaOsMcpServer, type PizzaOsMcpOptions } from "./http";

const query = { storeId: "store-a", period: "custom", fromDate: "2026-10-25", throughDate: "2026-10-26" };
const evidence = {
  status: "current" as const, updatedAt: "2026-10-26T19:00:00Z", coverageFrom: "2026-10-01",
  fromDate: query.fromDate, throughDate: query.throughDate, metricVersion: "warehouse-v1",
};
const slot = { storeId: "store-a", localDate: "2026-10-25", startsAt: "2026-10-25T18:00:00Z", endsAt: "2026-10-25T19:00:00Z", capacity: 20 };

function aggregate() {
  return {
    ...evidence, scope: "store" as const, brandAvailable: true, storeIds: ["store-a"], revenueCurrency: "EUR" as const,
    totals: { completedOrders: 8, cancelledOrders: 2, salesCents: 8000, averageOrderCents: 1000, customerId: "never-expose" },
    products: [{ storeId: "store-a", productId: "pizza", name: "Pizza", quantity: 6, customerId: "never-expose" }],
    workload: [{ ...slot, occupied: 10, submittedOrders: 12, latitude: 45 }],
    forecast: [{ ...slot, expectedOrders: 11, lowerOrders: 8, upperOrders: 14, issuedAt: "2026-10-24T05:30:00Z", providerId: "never-expose" }],
    proposals: [],
  };
}

async function usingMcp(
  test: (client: Client, overview: ReturnType<typeof mockOverview>, repository: ReturnType<typeof memoryRepository>) => Promise<void>,
  actor: Parameters<typeof makePizzaOsMcpServer>[1] = { ...operator, mcpStoreId: "store-a" },
  enabled = true,
) {
  const repository = memoryRepository();
  await repository.transact(state => {
    state.memberships.push({ storeId: "store-b", email: operator.email });
  });
  const overview = mockOverview();
  const options = {
    resource: "https://api.example.test/mcp",
    issuer: "https://admin.example.test",
    verify: async () => null,
    service: createOrderingService({ repository, payments: new TestPayments(), superadminEmails: [root.email] }),
    analytics: enabled ? { overview } : undefined,
  } satisfies PizzaOsMcpOptions;
  const server = makePizzaOsMcpServer(options, actor);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-analytics-pizzaos", version: "1.0.0" });
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    await test(client, overview, repository);
  } finally {
    await client.close();
    await server.close();
  }
}

function mockOverview() {
  return vi.fn(async () => aggregate());
}

describe("MCP analytics operatore", () => {
  it("espone solo aggregati e segnali di copertura con strumenti in sola lettura", async () => {
    await usingMcp(async (client, overview) => {
      const expected = {
        analytics_sales_summary: { revenueCurrency: "EUR", totals: { completedOrders: 8, cancelledOrders: 2, salesCents: 8000, averageOrderCents: 1000 } },
        analytics_product_performance: { products: [{ storeId: "store-a", productId: "pizza", name: "Pizza", quantity: 6 }] },
        analytics_workload: { workload: [{ ...slot, occupied: 10, submittedOrders: 12 }] },
        analytics_forecast: { forecast: [{ ...slot, expectedOrders: 11, lowerOrders: 8, upperOrders: 14, issuedAt: "2026-10-24T05:30:00Z" }] },
      };
      const definitions = (await client.listTools()).tools;
      for (const [name, result] of Object.entries(expected)) {
        expect(definitions.find(tool => tool.name === name)?.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false });
        const response = await client.callTool({ name, arguments: query });
        expect(response.isError).not.toBe(true);
        expect(response.structuredContent).toEqual({ storeId: query.storeId, ...evidence, ...result });
        expect(overview).toHaveBeenLastCalledWith({ ...operator, mcpStoreId: "store-a" }, { ...query, scope: "store" }, "agent");
      }
      expect(overview).toHaveBeenCalledTimes(4);
    });
  });

  it("rifiuta sede diversa dal consenso, scope di marca, intervalli e limiti non validi", async () => {
    await usingMcp(async (client, overview) => {
      const invalid = [
        { ...query, storeId: "store-b" },
        { ...query, scope: "brand" },
        { ...query, fromDate: "2026-10-27" },
        { ...query, fromDate: "2026-09-25" },
        { ...query, fromDate: "2026-02-29" },
        { ...query, throughDate: undefined },
        { ...query, period: "today" },
        { ...query, limit: 31 },
        { ...query, limit: 0 },
        { ...query, limit: 1.5 },
        { ...query, sql: "select * from users" },
      ];
      for (const args of invalid) {
        expect((await client.callTool({ name: "analytics_product_performance", arguments: args })).isError).toBe(true);
      }
      expect(overview).not.toHaveBeenCalled();
      expect((await client.callTool({ name: "analytics_product_performance", arguments: { ...query, limit: 30 } })).isError).not.toBe(true);
      expect(overview).toHaveBeenCalledTimes(1);
      expect(overview).toHaveBeenCalledWith(
        { ...operator, mcpStoreId: "store-a" }, { ...query, scope: "store", limit: 30 }, "agent",
      );
    });
  });

  it("restituisce le previsioni soltanto per le date richieste", async () => {
    await usingMcp(async (client, overview) => {
      const current = aggregate();
      overview.mockResolvedValueOnce({ ...current, forecast: [
        ...current.forecast, { ...current.forecast[0], localDate: "2026-10-27" },
      ] });
      const response = await client.callTool({ name: "analytics_forecast", arguments: query });
      expect(response.structuredContent).toMatchObject({ forecast: [{ localDate: slot.localDate }] });
    });
  });

  it("ricontrolla la membership e rifiuta output riferiti a un’altra sede", async () => {
    await usingMcp(async (client, overview, repository) => {
      const forecast = aggregate().forecast.map(row => ({ ...row, storeId: "store-b" }));
      overview.mockResolvedValueOnce({ ...aggregate(), forecast });
      const response = await client.callTool({ name: "analytics_forecast", arguments: query });
      expect(response.isError).toBe(true);
      expect(response.structuredContent).toBeUndefined();
      expect(JSON.stringify(response)).not.toContain("store-b");
      await repository.transact(state => {
        state.memberships = state.memberships.filter(item => item.storeId !== "store-a");
      });
      expect((await client.callTool({ name: "analytics_forecast", arguments: query })).isError).toBe(true);
      expect(overview).toHaveBeenCalledTimes(1);
    });
  });

  it("rifiuta un cliente anche con una sede impostata e segnala l’integrazione disattivata", async () => {
    await usingMcp(async (client, overview) => {
      expect((await client.callTool({ name: "analytics_sales_summary", arguments: query })).isError).toBe(true);
      expect(overview).not.toHaveBeenCalled();
    }, { ...customer, mcpStoreId: "store-a" });
    await usingMcp(async (client, overview) => {
      const discovery = await client.callTool({ name: "capabilities", arguments: {} });
      expect(discovery.structuredContent).toMatchObject({ tools: expect.arrayContaining([
        { name: "analytics_sales_summary", permission: "operator", available: false },
        { name: "analytics_product_performance", permission: "operator", available: false },
        { name: "analytics_workload", permission: "operator", available: false },
        { name: "analytics_forecast", permission: "operator", available: false },
      ]) });
      expect((await client.callTool({ name: "analytics_sales_summary", arguments: query })).isError).toBe(true);
      expect(overview).not.toHaveBeenCalled();
    }, undefined, false);
  });
});
