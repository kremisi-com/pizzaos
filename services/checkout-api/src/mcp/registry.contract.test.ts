// @vitest-environment node
import { Pool } from "pg";
import { createSiteEditor } from "../site-cms";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { IndividualActor } from "@pizzaos/domain";
import { expect, it } from "vitest";
import { makePizzaOsMcpServer, type PizzaOsMcpOptions } from "./http";
import { MCP_PANEL_CAPABILITIES, MCP_SERVER_NAME, MCP_TOOLS, MCP_TOOL_NAMES, MCP_VERSION } from "./registry";
import { memoryRepository, operator, root, TestPayments } from "../promotions/promotions.test-fixture";
import { createDeliveryService } from "../delivery/delivery-service";
import { createOrderingService } from "../ordering-service";
import { createStorePromotionsService } from "../store-promotions";

const monorepo = new URL("../../../../", import.meta.url);
const fixture = new URL("./registry.test.contract.json", import.meta.url);

const options = () => {
  const repository = memoryRepository();
  const superadminEmails = [root.email];
  const orderingOptions = { repository, environment: "test" as const, payments: new TestPayments(), superadminEmails };
  return {
    editor: createSiteEditor(new Pool(), "https://api.example.test", superadminEmails),
    service: createOrderingService(orderingOptions),
    offers: createStorePromotionsService(orderingOptions),
    analytics: { overview: async () => { throw new Error("Lettura fuori dal test di registro."); } },
    resource: "https://api.example.test/mcp",
    issuer: "https://admin.example.test",
    verify: async () => null,
    images: { save: async () => "image", saveOriginal: async () => "image", get: async () => null },
    generation: {
      start: async () => { throw new Error("Avvio fuori dal test di registro."); },
      get: async () => { throw new Error("Lettura fuori dal test di registro."); },
      latest: async () => null,
      run: async () => undefined,
    },
    orderingDomain: "pizzaos.example.test",
    sandboxOrders: {
      customer: async () => null, rider: async () => null, phone: "",
      delivery: createDeliveryService({ repository, superadminEmails, progress() { throw new Error("Operazione fuori dal test di registro."); } }),
      confirmPayment: async () => undefined,
    },
  } satisfies PizzaOsMcpOptions;
};

async function readTools(actor: IndividualActor & { editorial?: boolean }) {
  const server = await makePizzaOsMcpServer(options(), actor);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-registro-pizzaos", version: "1.0.0" });
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    expect(client.getServerVersion()).toMatchObject({ name: MCP_SERVER_NAME, version: MCP_VERSION });
    const response = await client.listTools();
    expect(response.nextCursor).toBeUndefined();
    const discovery = await client.callTool({ name: "capabilities", arguments: {} });
    expect(discovery.isError).not.toBe(true);
    return {
      tools: response.tools.sort((left, right) => left.name.localeCompare(right.name)),
      capabilities: discovery.structuredContent,
    };
  } finally {
    await client.close();
    await server.close();
  }
}

async function source(path: string) {
  return (await readFile(new URL(path, monorepo), "utf8")).replace(/\r\n/g, "\n");
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right))
    .map(([key, item]) => [key, canonical(item)]));
}

function fingerprint(value: unknown) {
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
}

it("blocca il drift tra registro, contratti del pannello e strumenti restituiti dal client MCP", async () => {
  const ordinary = await readTools(root);
  expect(ordinary.tools.some(tool => tool.name.startsWith("site_"))).toBe(false);
  const { tools, capabilities } = await readTools({ ...root, editorial: true });
  expect(tools.map(tool => tool.name).sort()).toEqual([...MCP_TOOL_NAMES].sort());
  expect(capabilities).toMatchObject({
    tools: MCP_TOOL_NAMES.map(name => ({ name, available: true, permission: MCP_TOOLS[name].permission })),
  });
  expect((await readTools(operator)).capabilities).toMatchObject({
    tools: MCP_TOOL_NAMES.filter(name => !name.startsWith("site_")).map(name => ({
      name, available: MCP_TOOLS[name].permission === "operator", permission: MCP_TOOLS[name].permission,
    })),
  });

  const files = new Map<string, string>();
  for (const name of MCP_TOOL_NAMES) {
    const item = MCP_TOOLS[name];
    const [file, symbol] = item.contract.split("#");
    const contract = await source(file);
    if (symbol) {
      for (const component of symbol.split(".")) expect(contract).toMatch(new RegExp(`\\b${component}\\b`));
    }
    files.set(file, createHash("sha256").update(contract).digest("hex"));
    const exposed = tools.find(tool => tool.name === name);
    expect(exposed).toMatchObject({ description: item.description, inputSchema: { type: "object" }, outputSchema: { type: "object" } });
    expect(exposed?.annotations?.readOnlyHint).toBe(!item.mutates);
    expect((await source(`.agents/product-definition/flows/${item.flow}.md`)).trim().length).toBeGreaterThan(0);
    for (const evidence of item.tests) expect((await source(`services/checkout-api/src/${evidence}`)).trim().length).toBeGreaterThan(0);
  }

  const actual = `${JSON.stringify(canonical({
    version: MCP_VERSION,
    panel: MCP_PANEL_CAPABILITIES,
    publicContracts: Object.fromEntries(files),
    tools: Object.fromEntries(tools.map(tool => [tool.name, fingerprint({
      registry: MCP_TOOLS[tool.name as keyof typeof MCP_TOOLS], exposed: tool,
    })])),
  }), null, 2)}\n`;
  if (process.env.PIZZAOS_WRITE_MCP_CONTRACT === "1") {
    await writeFile(fixture, actual);
  } else {
    expect(actual).toBe((await readFile(fixture, "utf8")).replace(/\r\n/g, "\n"));
  }
});
