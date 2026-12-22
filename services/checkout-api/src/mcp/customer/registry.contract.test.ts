// @vitest-environment node
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { expect, it } from "vitest";
import { customerMcpScope } from "./contract";
import { makeCustomerMcpServer } from "./http";
import { CUSTOMER_MCP_TOOLS, CUSTOMER_MCP_TOOL_NAMES } from "./registry";

const root = new URL("../../../../../", import.meta.url);
const fixture = new URL("./registry.test.contract.json", import.meta.url);
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const source = async (path: string) => (await readFile(new URL(path, root), "utf8")).replaceAll("\r\n", "\n");

it("allinea schemi, autorizzazioni e documentazione del MCP cliente", async () => {
  const unavailable = async () => { throw new Error("Operazione fuori dal test di registro."); };
  const server = makeCustomerMcpServer({
    resource: "https://api.example.test/mcp/customer", issuer: "https://client.example.test", verify: async () => null,
    transactions: {
      get_cart: unavailable,
      search_delivery_addresses: unavailable,
      quote_order: unavailable,
      confirm_order: unavailable,
      get_checkout_status: unavailable,
      list_orders: unavailable,
      get_order: unavailable,
      cancel_order: unavailable,
      quote_order_additions: unavailable,
      add_order_items: unavailable,
    },
    ordering: { search: unavailable, menu: unavailable, prepare: unavailable },
  }, null);
  const client = new Client({ name: "test-registro-mcp-cliente", version: "1.0.0" });
  const [sender, receiver] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(receiver);
    await client.connect(sender);
    const { tools } = await client.listTools();
    expect(tools.map(tool => tool.name).sort()).toEqual([...CUSTOMER_MCP_TOOL_NAMES].sort());
    const entries = [];
    for (const name of CUSTOMER_MCP_TOOL_NAMES) {
      const definition = CUSTOMER_MCP_TOOLS[name];
      const tool = tools.find(item => item.name === name);
      expect(tool).toMatchObject({
        description: definition.description, annotations: { readOnlyHint: !definition.mutates },
        _meta: { securitySchemes: definition.permission === "public" ? [{ type: "noauth" }] : [{ type: "oauth2", scopes: [definition.permission === "muse" ? definition.scope : customerMcpScope] }] },
        inputSchema: { type: "object" }, outputSchema: { type: "object" },
      });
      expect(await source(`.agents/product-definition/flows/${definition.flow}.md`)).toContain(definition.permission === "muse" ? "Ordini avviati con Muse" : "Ordini avviati con Dot");
      for (const test of definition.tests) expect((await source(`services/checkout-api/src/${test}`)).trim().length).toBeGreaterThan(0);
      if (definition.permission === "muse" && definition.sensitive) {
        expect(tool).toMatchObject({ annotations: { destructiveHint: true }, _meta: { sensitive: true } });
      }
      entries.push([name, digest(JSON.stringify({ definition, tool, contract: digest(await source(definition.contract)) }))]);
    }
    const actual = JSON.stringify(Object.fromEntries(entries), null, 2) + "\n";
    if (process.env.PIZZAOS_WRITE_MCP_CONTRACT === "1") await writeFile(fixture, actual);
    else expect(actual).toBe((await readFile(fixture, "utf8")).replaceAll("\r\n", "\n"));
  } finally {
    await client.close();
    await server.close();
  }
});
