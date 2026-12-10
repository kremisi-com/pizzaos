// @vitest-environment node
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { IndividualActor, IndividualOrder } from "@pizzaos/domain";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { createDeliveryService, isRiderProgressAllowed } from "./delivery/delivery-service";
import { makePizzaOsMcpServer } from "./mcp/http";
import { createOrderingService } from "./ordering-service";
import { customer, memoryRepository, operator, outsider, rider, root, store, TestPayments } from "./promotions/promotions.test-fixture";

const storeId = "store-a";
const phone = "+390212345678";
const pickup = { mode: "pickup", slotId: "slot", notes: "", lines: [{ productId: "a", quantity: 1, optionIds: [], notes: "" }] };
const deliveryCart = { ...pickup, mode: "delivery", address: { text: "Via della Prova 1", latitude: 45.01, longitude: 9 } };
const structuredResult = z.record(z.string(), z.unknown());
const orderSchema = z.object({ id: z.string(), revision: z.number(), status: z.string() });
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  return client.callTool({ name, arguments: { storeId, ...args } });
}

type Result = Awaited<ReturnType<typeof call>>;

function success(result: Result) {
  expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
  return structuredResult.parse(result.structuredContent);
}

function failure(result: Result, code?: string) {
  expect(result.isError, JSON.stringify(result.structuredContent)).toBe(true);
  if (code) expect(result.content).toEqual(expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining(code) })]));
}

function readOrder(result: Result) {
  return orderSchema.parse(success(result).order);
}

async function setup(environment: "test" | "production" = "test", testCustomer: IndividualActor | null = customer) {
  const repository = memoryRepository();
  const payments = new TestPayments();
  const now = () => new Date("2030-01-01T10:00:00.000Z");
  const superadminEmails = [root.email];
  const service = createOrderingService({
    repository, payments, superadminEmails, now, environment,
    authorizeRiderProgress: isRiderProgressAllowed,
  });
  const delivery = createDeliveryService({ repository, superadminEmails, now, progress: service.riderProgress });
  for (const id of [storeId, "store-b"]) {
    const source = store(id);
    await service.saveStore(root, source);
    const workspace = await service.menu.workspace(root, id);
    const published = await service.menu.saveDraft(root, id, workspace.revision, {
      id: "menu-sandbox", name: "Menu collaudo", products: source.products,
      sections: [{ id: "pizze", name: "Pizze", productIds: source.products.map(product => product.id) }],
    });
    await service.menu.publish(root, id, published.revision, "menu-sandbox");
  }
  const provider = { confirmationIds: [] as string[], loseResponse: false };
  async function connect(actor = operator) {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "collaudo-mcp-ordini", version: "1.0.0" });
    const server = makePizzaOsMcpServer({
      resource: "https://api.example.test/mcp", issuer: "https://admin.example.test",
      verify: async () => null, service,
      sandboxOrders: {
        customer: async () => testCustomer,
        rider: async () => rider,
        phone,
        delivery,
        async confirmPayment(order: IndividualOrder) {
          expect(order.customerId).toBe(customer.id);
          expect(order.providerIntentId).toBeTruthy();
          const intentId = z.string().parse(order.providerIntentId);
          provider.confirmationIds.push(intentId);
          payments.settle(intentId, "paid");
          if (provider.loseResponse) {
            provider.loseResponse = false;
            throw new Error("Risposta di conferma simulata persa");
          }
        },
      },
    }, actor);
    cleanups.push(() => server.close(), () => client.close());
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    return client;
  }
  const client = await connect();
  const quote = async (cart: Record<string, unknown> = pickup) => success(await call(client, "sandbox_order_quote", { cart }));
  async function begin(method: "cash" | "card", cart = pickup, requestId = randomUUID()) {
    const priced = await quote(cart);
    const input = { cart, requestId, fingerprint: priced.fingerprint, method, confirm: true };
    const result = await call(client, "sandbox_order_checkout", input);
    return { input, requestId, result, order: readOrder(result) };
  }
  const advance = (requestId: string, revision: number, action: string, extra?: Record<string, unknown>) =>
    call(client, "sandbox_order_advance", { requestId, revision, action, ...extra });
  async function ready(requestId: string, revision: number) {
    const accepted = readOrder(await advance(requestId, revision, "accept"));
    const preparing = readOrder(await advance(requestId, accepted.revision, "prepare"));
    return readOrder(await advance(requestId, preparing.revision, "ready"));
  }
  return { client, connect, service, delivery, payments, provider, quote, begin, advance, ready };
}

describe("MCP: ordini di collaudo sandbox", () => {
  it("applica le transizioni canoniche del ritiro in contanti e recupera lo stesso tentativo", async () => {
    const fixture = await setup();
    expect(await fixture.quote()).toMatchObject({ subtotalCents: 2000, deliveryCents: 0, totalCents: 2000, slotId: "slot" });
    const { input, requestId, order } = await fixture.begin("cash");
    expect(order.status).toBe("awaiting_acceptance");
    const competingClient = await fixture.connect();
    const replays = await Promise.all([
      call(fixture.client, "sandbox_order_checkout", input),
      call(competingClient, "sandbox_order_checkout", input),
    ]);
    for (const replay of replays) {
      expect(success(replay)).toMatchObject({
        order: { id: order.id, storeId, method: "cash", mode: "pickup", payment: "cash_due", customerEvidence: "canonical_test_identity", stripeEvidence: "not_applicable" },
      });
    }
    failure(await call(fixture.client, "sandbox_order_checkout", { ...input, cart: { ...pickup, notes: "Modifica" } }), "idempotency_conflict");
    const ready = await fixture.ready(requestId, order.revision);
    failure(await fixture.advance(requestId, order.revision, "complete"), "revision_conflict");
    expect(success(await fixture.advance(requestId, ready.revision, "complete"))).toMatchObject({ order: { id: order.id, status: "completed", payment: "cash_paid" } });
    expect(success(await call(fixture.client, "sandbox_order_read", { requestId }))).toMatchObject({
      order: { id: order.id, status: "completed", payment: "cash_paid", customerEvidence: "canonical_test_identity", stripeEvidence: "not_applicable" },
    });
    expect(await fixture.service.orders(customer)).toMatchObject([{ id: order.id, status: "completed", payment: "cash_paid" }]);
    expect(await fixture.service.orders(operator)).toEqual([]);
    expect(fixture.payments.creates).toEqual([]);
  });

  it("rifiuta una seconda transizione concorrente dalla stessa revisione", async () => {
    const fixture = await setup();
    const { requestId, order } = await fixture.begin("cash");
    const competingClient = await fixture.connect();
    const attempts = await Promise.all([
      fixture.advance(requestId, order.revision, "accept"),
      call(competingClient, "sandbox_order_advance", { requestId, revision: order.revision, action: "accept" }),
    ]);
    const applied = attempts.filter(result => !result.isError);
    const rejected = attempts.filter(result => result.isError);
    expect(applied).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    failure(rejected[0], "revision_conflict");
    const readBack = readOrder(await call(competingClient, "sandbox_order_read", { requestId }));
    expect(readBack).toEqual({ id: order.id, status: "accepted", revision: order.revision + 1 });
  });

  it("recupera l'esito Stripe incerto senza riconfermare un addebito e nasconde il segreto", async () => {
    const fixture = await setup();
    const { requestId, result, order } = await fixture.begin("card");
    expect(order.status).toBe("pending_payment");
    expect(success(result)).toMatchObject({ order: { method: "card", stripeEvidence: "pending" } });
    const providerSecret = z.string().min(1).parse([...fixture.payments.intents.values()][0]?.clientSecret);
    const transmitted = JSON.stringify(result);
    expect(transmitted).not.toContain(providerSecret);
    expect(transmitted).not.toContain(phone);
    expect(transmitted).not.toContain(customer.email);
    failure(await fixture.advance(requestId, order.revision, "accept"), "invalid_transition");

    fixture.provider.loseResponse = true;
    const pay = () => call(fixture.client, "sandbox_order_pay", { requestId, confirm: true });
    const uncertain = await pay();
    if (uncertain.isError) failure(uncertain);
    expect(JSON.stringify(uncertain)).not.toContain(providerSecret);
    expect(success(await pay())).toMatchObject({
      order: { id: order.id, status: "awaiting_acceptance", payment: "paid", stripeEvidence: "test_payment_reconciled" },
    });
    expect(fixture.provider.confirmationIds).toHaveLength(1);
    expect(fixture.payments.keys.size).toBe(1);

    const reconciled = readOrder(await call(fixture.client, "sandbox_order_read", { requestId }));
    const ready = await fixture.ready(requestId, reconciled.revision);
    expect(success(await fixture.advance(requestId, ready.revision, "complete"))).toMatchObject({
      order: { id: order.id, status: "completed", payment: "paid", stripeEvidence: "test_payment_reconciled" },
    });
    expect(await fixture.service.orders(customer)).toMatchObject([{ id: order.id, status: "completed", payment: "paid" }]);
  });

  it("assegna la consegna al rider di prova e richiede che sia ancora abilitato al completamento", async () => {
    const fixture = await setup();
    const enable = (email: string) => call(fixture.client, "sandbox_rider_enable", { email, name: rider.name, confirm: true });
    failure(await enable(outsider.email), "forbidden");
    const enabled = success(await enable(rider.email));
    expect(enabled).toMatchObject({ riderId: expect.any(String), active: true });
    expect(success(await enable(rider.email))).toEqual(enabled);
    const riderId = z.string().parse(enabled.riderId);
    expect(await fixture.service.session(rider)).toMatchObject({ superadmin: false, storeIds: [] });
    const realRider = await fixture.delivery.inviteRider(operator, storeId, "altro-rider@example.test", "Altro rider");

    expect(await fixture.quote(deliveryCart)).toMatchObject({ subtotalCents: 2000, deliveryCents: 200, totalCents: 2200 });
    const { requestId, input, order } = await fixture.begin("card", deliveryCart);
    failure(await call(fixture.client, "sandbox_order_checkout", { ...input, requestId: randomUUID(), method: "cash" }));
    const paid = readOrder(await call(fixture.client, "sandbox_order_pay", { requestId, confirm: true }));
    const ready = await fixture.ready(requestId, paid.revision);
    failure(await fixture.advance(requestId, ready.revision, "dispatch", { riderId: realRider.id, expectedAssignment: null }), "forbidden");
    expect(await fixture.delivery.dispatchOptions(operator, order.id)).toMatchObject({ assignment: null, status: "ready" });
    const dispatched = readOrder(await fixture.advance(requestId, ready.revision, "dispatch", { riderId, expectedAssignment: null }));
    expect(dispatched.status).toBe("out_for_delivery");
    expect(await fixture.delivery.deliveries(rider)).toMatchObject([{ orderId: order.id, storeId, status: "out_for_delivery" }]);

    await fixture.delivery.setRiderActive(operator, storeId, riderId, false);
    failure(await fixture.advance(requestId, dispatched.revision, "complete"));
    expect(success(await enable(rider.email))).toEqual(enabled);
    const refreshed = readOrder(await call(fixture.client, "sandbox_order_read", { requestId }));
    expect(success(await fixture.advance(requestId, refreshed.revision, "complete"))).toMatchObject({
      order: { id: order.id, status: "completed", method: "card", mode: "delivery", payment: "paid", stripeEvidence: "test_payment_reconciled" },
    });
    expect(await fixture.service.orders(customer)).toMatchObject([{ id: order.id, status: "completed" }]);
  });

  it("separa la chiave di recupero per operatore e sede e richiede identità senza privilegi", async () => {
    const fixture = await setup();
    const { input, order, requestId } = await fixture.begin("cash");
    const otherOperator = await fixture.connect(outsider);
    failure(await call(otherOperator, "sandbox_order_read", { requestId }), "forbidden");
    expect(success(await call(otherOperator, "sandbox_order_read", { storeId: "store-b", requestId }))).toEqual({ order: null });
    await fixture.service.invite(root, storeId, outsider.email);
    expect(success(await call(otherOperator, "sandbox_order_read", { requestId }))).toEqual({ order: null });
    failure(await call(otherOperator, "sandbox_order_advance", { requestId, revision: order.revision, action: "accept" }));
    expect(success(await call(fixture.client, "sandbox_order_read", { requestId: randomUUID() }))).toEqual({ order: null });
    expect((await fixture.service.orders(customer)).map(item => item.id)).toEqual([order.id]);
    failure(await call(fixture.client, "sandbox_order_checkout", { ...input, customerId: operator.id }));

    const operatorAssignedAsCustomer = await setup("test", operator);
    failure(await call(operatorAssignedAsCustomer.client, "sandbox_order_quote", { cart: pickup }));
    const missingIdentity = await setup("test", null);
    failure(await call(missingIdentity.client, "sandbox_order_quote", { cart: pickup }));
    const production = await setup("production");
    failure(await call(production.client, "sandbox_order_quote", { cart: pickup }));
  });
});
