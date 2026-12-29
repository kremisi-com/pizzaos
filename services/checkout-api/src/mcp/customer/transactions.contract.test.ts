// @vitest-environment node
import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, expect, it, vi } from "vitest";
import type { AssistedCartPreview } from "@pizzaos/domain";
import { createOrderingService } from "../../ordering-service";
import { customer, memoryRepository, otherCustomer, root, store, TestPayments } from "../../promotions/promotions.test-fixture";
import { createAssistedOrdering } from "./ordering";
import { createCustomerTransactions } from "./transactions";
import { customerScopes, selectMuseScopes, type CustomerActor, type CustomerScope } from "./permissions";
import { transactions as schemas } from "./transaction-contract";
import { makeCustomerMcpServer } from "./http";

const storeId = "store-a";
const slotId = "slot";
const cartId = "8a419137-676e-4e31-bd88-eedead839cbd";
const ref = { storeId, cartId };
const close: Array<() => Promise<void>> = [];
afterEach(async () => { vi.useRealTimers(); for (const dispose of close.splice(0)) await dispose(); });

async function setup(mode: "pickup" | "delivery" = "pickup") {
  vi.setSystemTime(new Date("2030-01-01T12:00:00Z"));
  const payments = new TestPayments();
  const documents = { termsVersion: "1", privacyVersion: "1", registration: false, termsAccepted: true, privacyRead: true };
  const service = createOrderingService({ customerDocuments: { read: async () => documents }, repository: memoryRepository(), payments, superadminEmails: [root.email],
    now: () => new Date("2030-01-01T12:00:00Z") });
  const saved = await service.saveStore(root, { ...store(storeId), orderingSubdomain: "sede-a" });
  const workspace = await service.menu.workspace(root, storeId);
  const draft = await service.menu.saveDraft(root, storeId, workspace.revision, { id: "menu", name: "Menu",
    sections: [{ id: "pizze", name: "Pizze", productIds: ["a", "b", "cent"] }], products: saved.products });
  await service.menu.publish(root, storeId, draft.revision, "menu");
  const preview: AssistedCartPreview = {
    cart: { storeId, mode, slotId, notes: "", lines: [{ productId: "b", optionIds: [], notes: "", quantity: 1 }] },
    subtotalCents: 800, lines: [{ productId: "b", quantity: 1, unitCents: 800, optionIds: [], name: "Pizza B" }],
    currency: "EUR", id: cartId, expiresAt: new Date(Date.now() + 86400000).toISOString(),
  };
  const assisted = createAssistedOrdering({ service, domain: "example.test", storeIds: new Set([storeId]),
    repository: { find: async () => null, save: async () => preview,
      read: async (owner, store, id) => owner === customer.id && store === storeId && id === cartId ? preview : null } });
  const contacts = { get: vi.fn(async () => ({ phone: "+39000000000", verificationStatus: "verified" as const })) };
  const transactions = createCustomerTransactions({ service: { ...service, customerCatalog: async () => ({ ...saved, acceptingCards: true }) },
    secret: randomUUID(), customerOrigin: "https://client.example.test", assisted, contacts, addresses: { search: async () => [
      { kind: "street", text: "Via Roma" }, { kind: "address", text: "Via Roma 1", latitude: 45, longitude: 9, coordinatesAt: Date.now() },
    ] } });
  async function open(actor: CustomerActor | null) {
    const server = makeCustomerMcpServer({ transactions, ordering: assisted, resource: "https://api.example.test/mcp/customer",
      issuer: "https://client.example.test", verify: async () => null }, actor);
    const client = new Client({ name: "test", version: "1" });
    const [sender, receiver] = InMemoryTransport.createLinkedPair();
    await server.connect(receiver);
    await client.connect(sender);
    close.push(async () => { await client.close(); await server.close(); });
    return client;
  }
  async function connect(scopes: readonly CustomerScope[]) {
    const client = await open({ ...customer, museScopes: scopes });
    return (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: args });
  }
  return { payments, service, contacts, transactions, connect, open, saved, documents };
}

it("mostra i tredici strumenti in discovery e mantiene il profilo Dot autenticato", async () => {
  const { open } = await setup();
  const names = async (actor: CustomerActor | null) =>
    (await (await open(actor)).listTools()).tools.map(tool => tool.name).sort();
  const discovery = await names(null);
  expect(discovery).toHaveLength(13);
  expect(await names({ ...customer, museScopes: customerScopes })).toEqual(discovery);
  expect(await names(customer)).toEqual(["get_menu", "prepare_cart", "search_stores"]);
});

it("ChatGPT prepara soltanto il carrello e la conferma Muse non accetta documenti", async () => {
  const { open, connect, documents, payments, service } = await setup();
  const dot = await open(customer);
  const muse = await connect(customerScopes);
  const result = await muse("quote_order", { ...ref, slotId, method: "cash" });
  const quote = schemas.quote_order.output.parse(result.structuredContent);
  expect(quote.privacyUrl).toBe("https://client.example.test/privacy/pizzaos.pdf");
  expect(quote.storePrivacyUrl).toBeUndefined();
  const input = { ...ref, quoteId: quote.quoteId, totalCents: 800, method: "cash", confirm: true };
  expect((await dot.callTool({ name: "confirm_order", arguments: input })).isError).toBe(true);
  documents.termsAccepted = false;
  expect((await muse("confirm_order", input)).structuredContent).toMatchObject({ code: "documents_required" });
  expect((await muse("confirm_order", { ...input, termsAccepted: true })).isError).toBe(true);
  expect(documents.termsAccepted).toBe(false);
  expect(await service.orders(customer)).toHaveLength(0);
  expect(payments.creates).toHaveLength(0);
  documents.termsAccepted = true;
  const order = schemas.confirm_order.output.parse((await muse("confirm_order", input)).structuredContent);
  documents.privacyRead = false;
  expect((await muse("confirm_order", input)).structuredContent).toMatchObject({ orderId: order.orderId });
  expect((await muse("get_checkout_status", ref)).structuredContent).toMatchObject({ found: true });
  expect(await service.orders(customer)).toHaveLength(1);
});

it("limita la concessione ai permessi richiesti senza duplicati", () => {
  expect(selectMuseScopes(["pizzaos:orders:read"], ["pizzaos:orders:create"])).toBeUndefined();
  expect(selectMuseScopes(customerScopes, ["pizzaos:orders:read", "pizzaos:orders:read"])).toBeUndefined();
});

it("rifiuta modifiche e accesso al carrello con il solo permesso di lettura ordini", async () => {
  const { connect, service, payments } = await setup();
  const read = await connect(["pizzaos:orders:read"]);
  const full = await connect(customerScopes);
  const quote = await full("quote_order", { ...ref, slotId, method: "cash" });
  expect(quote.structuredContent).toMatchObject({ totalCents: 800, method: "cash" });
  const input = { ...ref, quoteId: schemas.quote_order.output.parse(quote.structuredContent).quoteId, confirm: true, totalCents: 800, method: "cash" };
  for (const [name, args] of Object.entries({
    get_cart: ref, prepare_cart: { storeId, requestId: randomUUID(), mode: "pickup", lines: [{ productId: "a", quantity: 1 }] },
    confirm_order: input, cancel_order: { storeId, orderId: "o", revision: 1, confirm: true },
    add_order_items: { ...ref, orderId: "o", deltaCents: 800, confirm: true, quoteId: "q" },
    quote_order_additions: { ...ref, orderId: "o" },
  })) expect((await read(name, args)).structuredContent).toMatchObject({ code: "forbidden" });
  expect(await service.orders(customer)).toEqual([]);
  expect(payments.creates).toEqual([]);
  const result = await full("confirm_order", input);
  expect(result.structuredContent).toMatchObject({ status: "awaiting_acceptance", payment: "cash_due" });
  expect((await read("get_checkout_status", { ...ref, cartId: cartId.toUpperCase() })).structuredContent).toMatchObject({ found: true, order: { orderId: schemas.confirm_order.output.parse(result.structuredContent).orderId } });
  const alternate = await full("quote_order", { ...ref, cartId: cartId.toUpperCase(), slotId, method: "cash" });
  const alternateId = schemas.quote_order.output.parse(alternate.structuredContent).quoteId;
  expect((await full("confirm_order", { ...input, cartId: cartId.toUpperCase(), quoteId: alternateId })).structuredContent)
    .toMatchObject({ orderId: schemas.confirm_order.output.parse(result.structuredContent).orderId });
  expect(await service.orders(customer)).toHaveLength(1);
  expect((await read("list_orders", { storeId })).structuredContent).toMatchObject({ orders: [{ totalCents: 800 }] });
});

it("vincola consegna, titolare, importo e metodo, e recupera un invio concorrente", async () => {
  const { transactions: t, service } = await setup("delivery");
  const { suggestions } = await t.search_delivery_addresses(customer, { storeId, query: "Via Roma" });
  expect(suggestions[0]).not.toHaveProperty("addressId");
  const addressId = suggestions[1].addressId;
  const quote = await t.quote_order(customer, { ...ref, slotId, addressId, method: "cash" });
  expect(quote).toMatchObject({ deliveryCents: 200, totalCents: 1000, address: "Via Roma 1" });
  const input = { ...ref, method: "cash", confirm: true, quoteId: quote.quoteId!, totalCents: 1000 } as const;
  await expect(t.confirm_order(otherCustomer, input)).rejects.toMatchObject({ code: "revision_conflict" });
  await expect(t.confirm_order(customer, { ...input, method: "card" })).rejects.toThrow();
  await expect(t.confirm_order(customer, { ...input, totalCents: 900 })).rejects.toThrow();
  expect(await service.orders(customer)).toHaveLength(0);
  const [first, second] = await Promise.all([t.confirm_order(customer, input), t.confirm_order(customer, input)]);
  expect(first.orderId).toBe(second.orderId);
  expect(await service.orders(customer)).toHaveLength(1);
  const order = { storeId, orderId: first.orderId };
  await expect(t.get_order(root, order)).rejects.toMatchObject({ code: "not_found" });
  await expect(t.cancel_order(root, { ...order, revision: first.revision, confirm: true })).rejects.toThrow();
  await service.notes(customer, first.orderId, "nota privata");
  await expect(t.cancel_order(customer, { ...order, revision: first.revision, confirm: true })).rejects.toMatchObject({ code: "revision_conflict" });
  const current = await t.get_order(customer, order);
  expect(JSON.stringify(current)).not.toContain("nota privata");
  expect(await t.cancel_order(customer, { ...order, revision: current.revision, confirm: true })).toMatchObject({ status: "cancelled" });
});

it("riprende carta e aggiunta con letture passive, senza credenziali o doppio incasso", async () => {
  const { transactions: t, service, payments } = await setup();
  const quote = await t.quote_order(customer, { ...ref, slotId, method: "card" });
  const input = { ...ref, method: "card", confirm: true, quoteId: quote.quoteId!, totalCents: 800 } as const;
  const pending = await t.confirm_order(customer, input);
  expect(pending).toMatchObject({ payment: "requires_action", verificationUrl: expect.stringContaining("/checkout#ordine-") });
  expect(JSON.stringify(pending)).not.toMatch(/intent-|secret|phone|provider|@/);
  const orderId = pending.orderId;
  const read = vi.spyOn(payments, "read");
  expect(await t.get_checkout_status(customer, ref)).toMatchObject({ found: true, order: { orderId } });
  expect(read).not.toHaveBeenCalled();
  expect(await t.get_checkout_status(otherCustomer, ref)).toEqual({ found: false });
  for (const intent of payments.intents.values()) intent.status = "paid";
  await service.reconcile(customer, orderId);
  expect(await t.confirm_order(customer, input)).toMatchObject({ payment: "paid", orderId });
  expect(payments.keys.size).toBe(1);
  await service.action(root, orderId, { action: "accept" });
  const extra = await t.quote_order_additions(customer, { ...ref, orderId });
  const addition = { ...ref, orderId, quoteId: extra.quoteId, deltaCents: 800, confirm: true } as const;
  expect(await t.add_order_items(customer, addition)).toMatchObject({ totalCents: 800, status: "accepted",
    verificationUrl: "https://client.example.test/ordina/ordini#ordine-" + encodeURIComponent(orderId) });
  expect(await t.get_checkout_status(customer, { ...ref, orderId })).toMatchObject({ order: { additions: [{ requested: true, applied: false }] } });
  await expect(service.action(root, orderId, { action: "prepare" })).rejects.toMatchObject({ code: "payment_unresolved" });
  for (const intent of payments.intents.values()) intent.status = "paid";
  await service.reconcile(customer, orderId);
  await service.action(root, orderId, { action: "prepare" });
  expect(await t.add_order_items(customer, addition)).toMatchObject({ totalCents: 1600, status: "preparing" });
  expect(payments.keys.size).toBe(2);
});

it("respinge riferimenti alterati, scaduti o riferiti a un recapito cambiato", async () => {
  const { transactions: t, service, contacts } = await setup();
  const quote = await t.quote_order(customer, { ...ref, slotId, method: "cash" });
  const input = { ...ref, method: "cash", confirm: true, quoteId: quote.quoteId!, totalCents: 800 } as const;
  const conflict = { code: "revision_conflict" };
  await expect(t.confirm_order(customer, { ...input, quoteId: input.quoteId + "a" })).rejects.toMatchObject(conflict);
  contacts.get.mockResolvedValueOnce({ phone: "+39000000001", verificationStatus: "verified" });
  await expect(t.confirm_order(customer, input)).rejects.toMatchObject(conflict);
  vi.setSystemTime(new Date(quote.expiresAt));
  await expect(t.confirm_order(customer, input)).rejects.toMatchObject(conflict);
  expect(await service.orders(customer)).toHaveLength(0);
});

it("rifiuta il cambio di venditore tra preventivo e aggiunta", async () => {
  const { transactions: t, service, saved } = await setup();
  const quote = await t.quote_order(customer, { ...ref, slotId, method: "cash" });
  const { orderId } = await t.confirm_order(customer, { ...ref, method: "cash", confirm: true, quoteId: quote.quoteId!, totalCents: 800 });
  await service.action(root, orderId, { action: "accept" });
  const extra = await t.quote_order_additions(customer, { ...ref, orderId });
  const { configurationRevision } = await service.catalog(storeId, root);
  await service.saveStore(root, { ...saved, configurationRevision, name: "Sede Nuova" });
  await expect(t.add_order_items(customer, { ...ref, orderId, quoteId: extra.quoteId, deltaCents: 800, confirm: true }))
    .rejects.toMatchObject({ code: "price_changed" });
  expect(await t.get_order(customer, { storeId, orderId })).toMatchObject({ totalCents: 800, additions: [] });
});
