// @vitest-environment node
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { IndividualActor } from "@pizzaos/domain";
import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OrderingError } from "../../ordering-error";
import type { AssistedCartReceipt, AssistedMenu, AssistedStore, PrepareAssistedCart } from "./contract";
import { registerCustomerMcp } from "./http";
import { CUSTOMER_MCP_TOOLS, CUSTOMER_MCP_TOOL_NAMES } from "./registry";

const customer: IndividualActor = {
  id: "cliente-1",
  email: "cliente@example.test",
  name: "Cliente"
};
const customerToken = "token-cliente";
const operatorToken = "token-operatore";
const resource = "https://api.example.test/mcp/customer";
const issuer = "https://ordini.example.test";
const store: AssistedStore = {
  id: "roma",
  name: "Sede Roma",
  address: "Via della Prova 1",
  url: "https://roma.example.test"
};
const pickup = {
  requestId: "8a419137-676e-4e31-bd88-eedead839cbd",
  storeId: store.id,
  mode: "pickup",
  slotId: "sera",
  lines: [{ productId: "margherita", quantity: 2, optionIds: ["basilico"] }]
} satisfies PrepareAssistedCart;
const receipt: AssistedCartReceipt = {
  id: "d74594ac-15b6-44c1-a6db-2007f938a8ec",
  url: `${store.url}/?assistedCart=d74594ac-15b6-44c1-a6db-2007f938a8ec`,
  expiresAt: "2030-01-02T18:00:00.000Z",
  subtotalCents: 1700,
  currency: "EUR",
  lines: [{ ...pickup.lines[0], name: "Margherita", unitCents: 850 }]
};

const dispose: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const close of dispose.splice(0).reverse()) await close();
});

async function setup() {
  const search = vi.fn<(query: string) => Promise<AssistedStore[]>>().mockResolvedValue([store]);
  const getMenu = vi.fn<(storeId: string) => Promise<AssistedMenu>>().mockResolvedValue(menu);
  const prepare = vi.fn<(actor: IndividualActor, input: PrepareAssistedCart) => Promise<AssistedCartReceipt>>()
    .mockResolvedValue(receipt);
  const verify = vi.fn(async (token: string) => token === customerToken ? customer : null);

  const app = Fastify();
  dispose.push(() => app.close());
  registerCustomerMcp(app, { resource, issuer, verify, ordering: { search, menu: getMenu, prepare } });
  const address = await app.listen({ host: "127.0.0.1", port: 0 });

  async function connect(token?: string) {
    const client = new Client({ name: "pizzaos-customer-contract", version: "1.0.0" });
    dispose.push(() => client.close());
    await client.connect(new StreamableHTTPClientTransport(new URL("/mcp/customer", address), {
      requestInit: token ? { headers: { authorization: `Bearer ${token}` } } : undefined
    }));
    return client;
  }

  return { connect, search, getMenu, prepare, verify };
}

function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  return client.callTool({ name, arguments: args });
}

function success(result: Awaited<ReturnType<typeof call>>) {
  expect(result.isError).not.toBe(true);
  return result.structuredContent;
}

function expectToolError(result: Awaited<ReturnType<typeof call>>) {
  expect(result.isError).toBe(true);
  expect(result.structuredContent).toMatchObject({ code: expect.any(String), message: expect.any(String) });
}

const menu: AssistedMenu = {
  store,
  products: [{
    id: pickup.lines[0].productId,
    name: "Margherita",
    description: "Pomodoro e mozzarella.",
    priceCents: 800,
    available: true,
    allergens: ["glutine", "latte"],
    options: []
  }],
  slots: [{
    id: pickup.slotId,
    startsAt: "2030-01-01T18:00:00.000Z",
    endsAt: "2030-01-01T19:00:00.000Z",
    timeZone: "Europe/Rome"
  }],
  deliveryAvailable: true,
  allergenNotice: "Consulta gli allergeni dichiarati."
};

describe("Contratto HTTP MCP cliente", () => {
  it("espone solo i tre tool cliente e allinea il registro ai tool pubblicati", async () => {
    const fixture = await setup();
    for (const token of [undefined, customerToken, operatorToken]) {
      const client = await fixture.connect(token);
      const listed = await client.listTools();
      const names = listed.tools.map(tool => tool.name).sort();

      expect(listed.nextCursor).toBeUndefined();
      expect(names).toEqual(["get_menu", "prepare_cart", "search_stores"]);
      expect(names).toEqual(CUSTOMER_MCP_TOOL_NAMES.filter(name => CUSTOMER_MCP_TOOLS[name].permission !== "muse").sort());
    }
  });

  it("permette ricerca, menu e fasce senza collegare l’account", async () => {
    const fixture = await setup();
    const client = await fixture.connect();

    expect(success(await call(client, "search_stores", { query: "Roma" }))).toEqual({ stores: [store] });
    expect(success(await call(client, "search_stores"))).toEqual({ stores: [store] });
    expect(fixture.search.mock.calls).toEqual([["Roma"], [""]]);

    expect(success(await call(client, "get_menu", { storeId: store.id }))).toEqual(menu);
    expect(fixture.getMenu.mock.calls).toEqual([[store.id]]);
    expect(fixture.prepare).not.toHaveBeenCalled();
  });

  it.each([undefined, operatorToken])("richiede il collegamento per salvare senza un token cliente valido (%s)", async token => {
    const fixture = await setup();
    const client = await fixture.connect(token);
    const result = await call(client, "prepare_cart", pickup);

    expectToolError(result);
    expect(result._meta).toMatchObject({
      "mcp/www_authenticate": expect.arrayContaining([expect.stringMatching(/^Bearer\b.*pizzaos:cart:prepare/i)])
    });
    expect(fixture.prepare).not.toHaveBeenCalled();
  });

  it("inoltra all’ordinazione l’account verificato e le personalizzazioni per il ritiro", async () => {
    const fixture = await setup();
    const client = await fixture.connect(customerToken);

    expect(success(await call(client, "prepare_cart", pickup))).toEqual(receipt);
    expect(fixture.verify).toHaveBeenCalledWith(customerToken);
    expect(fixture.prepare.mock.calls).toEqual([[customer, pickup]]);
  });

  it("prepara una consegna lasciando la fascia da selezionare sul sito", async () => {
    const fixture = await setup();
    const client = await fixture.connect(customerToken);
    const delivery: PrepareAssistedCart = {
      requestId: "436bc5d6-873c-41d3-8be8-e6b5c3cb6cbf",
      storeId: store.id,
      mode: "delivery",
      lines: [
        { productId: "margherita", quantity: 2, optionIds: [], selections: [{ optionId: "basilico", quantity: 1 }] },
        { productId: "menu", quantity: 1, optionIds: [], mealSelections: [
          { stepId: "primo", productId: "margherita", removedIngredientIds: [], doughOptionId: "integrale" }
        ] }
      ]
    };
    const deliveryReceipt: AssistedCartReceipt = {
      ...receipt,
      subtotalCents: 2600,
      lines: [...receipt.lines, { productId: "menu", name: "Menu", quantity: 1, unitCents: 900, optionIds: [] }]
    };
    fixture.prepare.mockResolvedValueOnce(deliveryReceipt);

    expect(success(await call(client, "prepare_cart", { ...delivery }))).toEqual(deliveryReceipt);
    expect(fixture.prepare.mock.calls).toEqual([[customer, delivery]]);
  });

  it("restituisce l’errore di ordinazione come errore MCP strutturato", async () => {
    const fixture = await setup();
    const client = await fixture.connect(customerToken);
    fixture.prepare.mockRejectedValueOnce(new OrderingError("not_found", "Sede non disponibile."));

    const result = await call(client, "prepare_cart", pickup);

    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({ code: "not_found", message: "Sede non disponibile." });
  });

  it.each([
    ["UUID non valido", { requestId: "non-uuid" }],
    ["indirizzo", { address: { text: "Via della Prova 1", latitude: 41.9, longitude: 12.5 } }],
    ["telefono", { phone: "+390612345678" }],
    ["credenziali", { token: "segreto" }],
    ["nota del carrello", { notes: "Nota da aggiungere sul sito." }],
    ["nota della riga", { lines: [{ ...pickup.lines[0], notes: "Nota da aggiungere sul sito." }] }]
  ])("rifiuta %s prima di delegare la preparazione", async (_reason, overrides) => {
    const fixture = await setup();
    const client = await fixture.connect(customerToken);

    const result = await call(client, "prepare_cart", { ...pickup, ...overrides });

    expect(result.isError).toBe(true);
    expect(fixture.prepare).not.toHaveBeenCalled();
  });
});
