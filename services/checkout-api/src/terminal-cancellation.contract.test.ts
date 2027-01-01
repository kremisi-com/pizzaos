// @vitest-environment node
// Independent observable contracts: no service or planner implementation knowledge.
import { describe, expect, it } from "vitest";
import type { IndividualActor, IndividualCart, IndividualOrder, IndividualStore } from "@pizzaos/domain";
import type { OrderingPayments, OrderingRepository, OrderingState, ProviderPayment, ProviderRefund } from "./ordering-contract";
import { createOrderingService } from "./ordering-service";
import { planRuntimeJobs } from "./jobs/planner";

const now = new Date("2026-12-01T10:00:00.000Z");
const owner: IndividualActor = { id: "owner", name: "Proprietaria", email: "owner@example.test" };
const customer: IndividualActor = { id: "customer", name: "Cliente", email: "customer@example.test" };

class MemoryRepository implements OrderingRepository {
  private state: OrderingState;
  private tail: Promise<void> = Promise.resolve();
  constructor(state: OrderingState = { stores: {}, memberships: [], orders: {}, idempotency: {}, events: [], cursor: 0 }) {
    this.state = structuredClone(state);
  }
  transact<T>(work: (state: OrderingState) => T | Promise<T>): Promise<T> {
    const operation = this.tail.then(async () => {
      const candidate = structuredClone(this.state);
      const result = await work(candidate);
      this.state = candidate;
      return structuredClone(result);
    });
    this.tail = operation.then(() => undefined, () => undefined);
    return operation;
  }
  snapshot(): Promise<OrderingState> { return this.transact(state => state); }
}

class Provider implements OrderingPayments {
  initial: ProviderPayment["status"] = "requires_action";
  refundStatus: ProviderRefund["status"] = "pending";
  payments = new Map<string, ProviderPayment>();
  cancellation = new Map<string, ProviderPayment["status"] | Error>();
  refunds = new Map<string, ProviderRefund>();
  createCalls: Parameters<OrderingPayments["create"]>[0][] = [];
  readCalls: string[] = [];
  cancelCalls: string[] = [];
  refundCalls: Parameters<OrderingPayments["refund"]>[0][] = [];
  readRefundCalls: string[] = [];
  private paymentKeys = new Map<string, string>();
  private refundKeys = new Map<string, string>();

  async create(input: Parameters<OrderingPayments["create"]>[0]): Promise<ProviderPayment> {
    this.createCalls.push(structuredClone(input));
    let id = this.paymentKeys.get(input.key);
    if (!id) {
      id = `intent-${this.payments.size + 1}`;
      this.paymentKeys.set(input.key, id);
      this.payments.set(id, { id, status: this.initial });
    }
    return this.value(id);
  }
  private value(id: string): ProviderPayment {
    const payment = this.payments.get(id);
    if (!payment) throw new Error(`Unknown fixture intent ${id}`);
    return { ...payment };
  }
  async read(id: string): Promise<ProviderPayment> { this.readCalls.push(id); return this.value(id); }
  async cancel(id: string): Promise<ProviderPayment> {
    this.cancelCalls.push(id);
    const result = this.cancellation.get(id) ?? "cancelled";
    if (result instanceof Error) throw result;
    this.set(id, result);
    return this.value(id);
  }
  async refund(input: Parameters<OrderingPayments["refund"]>[0]): Promise<ProviderRefund> {
    this.refundCalls.push(structuredClone(input));
    let id = this.refundKeys.get(input.key);
    if (!id) {
      id = `refund-${this.refunds.size + 1}`;
      this.refundKeys.set(input.key, id);
      this.refunds.set(id, { id, status: this.refundStatus });
    }
    const refund = this.refunds.get(id);
    if (!refund) throw new Error("Missing fixture refund");
    return { ...refund };
  }
  async readRefund(id: string): Promise<ProviderRefund> {
    this.readRefundCalls.push(id);
    const refund = this.refunds.get(id);
    if (!refund) throw new Error(`Unknown fixture refund ${id}`);
    return { ...refund };
  }
  set(id: string, status: ProviderPayment["status"]) { this.payments.set(id, { id, status }); }
  resetReadsAndCancels() { this.readCalls.length = 0; this.cancelCalls.length = 0; }
}

function serviceFor(repository: OrderingRepository, payments: OrderingPayments, clock = { instant: now }) {
  let sequence = 0;
  return createOrderingService({ repository, payments, superadminEmails: [owner.email], now: () => new Date(clock.instant), id: () => `order-${++sequence}` });
}

const store: IndividualStore = {
  id: "store", name: "Sede", latitude: 41.9, longitude: 12.5, acceptingOrders: true,
  deliveryBands: [], ingredients: [{ id: "dough", name: "Impasto", stock: 20 }],
  products: [{ id: "pizza", name: "Pizza", description: "Pizza classica", priceCents: 800, available: true, allergens: [], ingredients: { dough: 1 }, options: [] }],
  slots: [{ id: "slot", startsAt: new Date(now.getTime() + 20 * 60_000).toISOString(), capacity: 20 }]
};
const cart: IndividualCart = { storeId: store.id, lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "" }], mode: "pickup", slotId: "slot", notes: "" };

async function fixture(initial: ProviderPayment["status"] = "requires_action", configuration = store) {
  const repository = new MemoryRepository();
  const payments = new Provider();
  payments.initial = initial;
  const clock = { instant: new Date(now) };
  const service = serviceFor(repository, payments, clock);
  await service.saveStore(owner, structuredClone(configuration));
  const quote = await service.quote(cart);
  const { order } = await service.checkout(customer, { cart, fingerprint: quote.fingerprint, phone: "3331234567", method: "card", idempotencyKey: "original" });
  return { repository, payments, service, order, clock };
}

function intent(order: Pick<IndividualOrder, "providerIntentId">): string {
  if (!order.providerIntentId) throw new Error("Fixture requires a real provider intent ID");
  return order.providerIntentId;
}

async function legacyFixture() {
  const f = await fixture();
  // A prior persisted version can have cancelled/failed without provider cancellation evidence.
  await f.repository.transact(state => {
    state.orders[f.order.id] = { ...f.order, status: "cancelled", payment: "failed", reservationReleased: true, reservationExpiresAt: null, acceptanceDeadline: null };
  });
  f.payments.resetReadsAndCancels();
  return f;
}

async function orderJobs(repository: MemoryRepository, orderId: string) {
  const state = await repository.snapshot();
  return planRuntimeJobs({ ...state }, now).filter(job => job.kind === "order" && job.entityId === orderId);
}

function restoredRepository(state: OrderingState) {
  return new MemoryRepository(JSON.parse(JSON.stringify(state)) as OrderingState);
}

async function expectQuietAfterRestart(f: Awaited<ReturnType<typeof legacyFixture>>) {
  const originalId = intent(f.order);
  expect(await orderJobs(f.repository, f.order.id)).toEqual([]);
  const state = await f.repository.snapshot();
  expect(state.orders[f.order.id]).toMatchObject({ providerIntentId: originalId, status: "cancelled", quote: f.order.quote, cart: f.order.cart });
  f.payments.resetReadsAndCancels();
  expect(await f.service.reconcileJob(f.order.id)).toEqual({ status: "done" });
  const restartedRepository = restoredRepository(await f.repository.snapshot());
  const restarted = serviceFor(restartedRepository, f.payments, f.clock);
  expect(await restarted.reconcileJob(f.order.id)).toEqual({ status: "done" });
  expect(await orderJobs(restartedRepository, f.order.id)).toEqual([]);
  expect(f.payments.readCalls).toEqual([]);
  expect(f.payments.cancelCalls).toEqual([]);
  expect((await restartedRepository.snapshot()).orders[f.order.id].providerIntentId).toBe(originalId);
  expect(f.payments.createCalls).toHaveLength(1);
}

describe("annullamento carta terminale: contratto durevole indipendente", () => {
  it("riconosce una cancellazione autorevole letta senza perdere ID o ricominciare dopo riavvio", async () => {
    const f = await legacyFixture();
    const id = intent(f.order);
    expect(await orderJobs(f.repository, f.order.id)).toHaveLength(1);
    f.payments.set(id, "cancelled");
    expect(await f.service.reconcileJob(f.order.id)).toEqual({ status: "done" });
    expect(f.payments.readCalls).toContain(id);
    await expectQuietAfterRestart(f);
  });

  it("termina quando cancel conferma cancelled e conserva lo storico nel salvataggio serializzato", async () => {
    const f = await fixture();
    const id = intent(f.order);
    f.clock.instant = new Date(now.getTime() + 10 * 60_000);
    f.payments.set(id, "requires_action");
    expect(await f.service.reconcileJob(f.order.id)).toEqual({ status: "done" });
    expect(f.payments.cancelCalls).toContain(id);
    await expectQuietAfterRestart(f);
  });

  it.each(["processing", "failed"] as const)("il legacy cancelled/failed resta ritentabile con provider %s sul medesimo ID", async status => {
    const f = await legacyFixture();
    const id = intent(f.order);
    f.payments.set(id, status);
    f.payments.cancellation.set(id, status);
    expect(await orderJobs(f.repository, f.order.id)).toHaveLength(1);
    expect(await f.service.reconcileJob(f.order.id)).toMatchObject({ status: "wait" });
    expect(await orderJobs(f.repository, f.order.id)).toHaveLength(1);
    const restartedRepository = restoredRepository(await f.repository.snapshot());
    const restarted = serviceFor(restartedRepository, f.payments);
    expect(await restarted.reconcileJob(f.order.id, 1)).toMatchObject({ status: "wait" });
    expect(await orderJobs(restartedRepository, f.order.id)).toHaveLength(1);
    expect(f.payments.readCalls.length).toBeGreaterThan(0);
    expect(new Set([...f.payments.readCalls, ...f.payments.cancelCalls])).toEqual(new Set([id]));
    expect((await restartedRepository.snapshot()).orders[f.order.id]).toMatchObject({ providerIntentId: id, status: "cancelled" });
    expect(f.payments.createCalls).toHaveLength(1);
    expect(f.payments.refundCalls).toEqual([]);
  });

  it("un errore di cancellazione conserva lavoro e ID finché il provider non conferma", async () => {
    const f = await fixture();
    const id = intent(f.order);
    f.clock.instant = new Date(now.getTime() + 10 * 60_000);
    f.payments.set(id, "requires_action");
    f.payments.cancellation.set(id, new Error("Temporary provider cancellation failure"));
    expect(await f.service.reconcileJob(f.order.id)).toMatchObject({ status: "wait" });
    expect(f.payments.cancelCalls).toContain(id);
    expect(await orderJobs(f.repository, f.order.id)).toHaveLength(1);
    expect((await f.repository.snapshot()).orders[f.order.id].providerIntentId).toBe(id);
    f.payments.cancellation.set(id, "cancelled");
    expect(await f.service.reconcileJob(f.order.id, 1)).toEqual({ status: "done" });
    await expectQuietAfterRestart(f);
  });

  it("continua solo le aggiunte incerte senza rileggere quella già annullata con certezza", async () => {
    const f = await fixture("paid");
    const additionIds: string[] = [];
    for (const [index, status] of (["failed", "processing"] as const).entries()) {
      f.payments.initial = status;
      const quote = await f.service.additionQuote(customer, f.order.id, cart.lines);
      const result = await f.service.additions(customer, f.order.id, { lines: cart.lines, fingerprint: quote.fingerprint, idempotencyKey: `addition-${index}` });
      const addition = result.order.additions?.[index];
      if (!addition) throw new Error("Public addition fixture was not created");
      additionIds.push(intent(addition));
      f.payments.cancellation.set(intent(addition), status);
    }
    const [certainId, uncertainId] = additionIds;
    if (!certainId || !uncertainId) throw new Error("Two provider intents required by fixture");
    f.payments.refundStatus = "succeeded";
    await f.service.action(customer, f.order.id, { action: "cancel" });
    f.payments.resetReadsAndCancels();
    f.payments.set(certainId, "cancelled");
    expect(await f.service.reconcileJob(f.order.id)).toMatchObject({ status: "wait" });
    expect(f.payments.readCalls).toContain(certainId);
    expect(await orderJobs(f.repository, f.order.id)).toHaveLength(1);
    f.payments.resetReadsAndCancels();
    const restartedRepository = restoredRepository(await f.repository.snapshot());
    const restarted = serviceFor(restartedRepository, f.payments);
    expect(await restarted.reconcileJob(f.order.id, 1)).toMatchObject({ status: "wait" });
    expect(f.payments.readCalls).not.toContain(certainId);
    expect(f.payments.cancelCalls).not.toContain(certainId);
    expect(f.payments.readCalls).toContain(uncertainId);
    f.payments.set(uncertainId, "cancelled");
    expect(await restarted.reconcileJob(f.order.id, 2)).toEqual({ status: "done" });
    expect(await orderJobs(restartedRepository, f.order.id)).toEqual([]);
    const saved = (await restartedRepository.snapshot()).orders[f.order.id];
    expect(saved.providerIntentId).toBe(intent(f.order));
    expect(saved.additions?.map(addition => addition.providerIntentId)).toEqual(additionIds);
    expect(f.payments.createCalls).toHaveLength(3);
  });

  it("rimborsa il 3DS abbandonato dopo il recupero autenticato senza liberare di nuovo l'ultima disponibilità", async () => {
    const f = await fixture("requires_action", {
      ...store, ingredients: store.ingredients.map(item => ({ ...item, stock: 1 })),
      products: [...store.products, { ...store.products[0], id: "drink", ingredients: {} }],
      slots: store.slots.map(slot => ({ ...slot, capacity: 1 })),
    });
    const drink = { ...cart, lines: [{ ...cart.lines[0], productId: "drink" }] };
    const original = intent(f.order);
    expect(f.order).toMatchObject({ status: "pending_payment", payment: "requires_action" });
    f.payments.payments.set(original, { id: original, status: "requires_action", clientSecret: "test", authenticationRequired: true });
    expect(await f.service.reconcile(customer, f.order.id)).toMatchObject({ authenticationRequired: true });
    f.clock.instant = new Date(Date.parse(f.order.reservationExpiresAt!) + 1000);
    f.payments.cancellation.set(original, new Error("Cancellation timeout"));
    await f.service.tick();
    expect((await f.service.orders(customer))[0]).toMatchObject({ reservationReleased: false });
    await expect(f.service.quote(cart)).rejects.toMatchObject({ code: "inventory_changed" });
    await expect(f.service.quote(drink)).rejects.toMatchObject({ code: "slot_unavailable" });

    f.payments.cancellation.set(original, "cancelled");
    await f.service.tick();
    expect((await f.service.orders(customer))[0]).toMatchObject({ status: "cancelled", reservationReleased: true });
    const quote = await f.service.quote(cart);
    f.payments.initial = "paid";
    const { order: second } = await f.service.checkout(customer, {
      cart, fingerprint: quote.fingerprint, phone: "3331234567", method: "card", idempotencyKey: "replacement",
    });
    expect(second).toMatchObject({ status: "awaiting_acceptance", payment: "paid", reservationReleased: false });
    expect(intent(second)).not.toBe(original);
    const before = await f.repository.snapshot();
    f.payments.set(original, "paid");
    const restarted = serviceFor(restoredRepository(before), f.payments, f.clock);
    await restarted.tick();
    expect(f.payments.refundCalls).toHaveLength(0);
    const { order: pending } = await restarted.reconcile(customer, f.order.id);
    expect(pending).toMatchObject({ status: "cancelled", payment: "refund_pending", reservationReleased: true });
    expect(f.payments.refunds.size).toBe(1);
    const [refundId] = f.payments.refunds.keys();
    f.payments.refunds.set(refundId, { id: refundId, status: "succeeded" });
    await restarted.tick();
    await restarted.reconcile(customer, f.order.id);
    const orders = await restarted.orders(customer);
    expect(orders).toHaveLength(2);
    expect(orders.find(order => order.id === f.order.id)).toMatchObject({
      status: "cancelled", payment: "refunded", reservationReleased: true, quote: f.order.quote,
    });
    expect(orders.find(order => order.id === second.id)).toEqual(second);
    await expect(restarted.quote(cart)).rejects.toMatchObject({ code: "inventory_changed" });
    await expect(restarted.quote(drink)).rejects.toMatchObject({ code: "slot_unavailable" });
    expect(f.payments.refundCalls).toEqual([expect.objectContaining({ intentId: original })]);
  });

  it("un incasso tardivo rimborsa una volta e resta attivo soltanto finché il rimborso è pendente", async () => {
    const f = await legacyFixture();
    const id = intent(f.order);
    f.payments.set(id, "paid");
    expect(await f.service.reconcileJob(f.order.id)).toMatchObject({ status: "wait" });
    expect(await orderJobs(f.repository, f.order.id)).toHaveLength(1);
    const pending = (await f.repository.snapshot()).orders[f.order.id];
    expect(pending).toMatchObject({ status: "cancelled", payment: "refund_pending", providerIntentId: id });
    if (!pending.refundId) throw new Error("Late payment requires a durable refund ID");
    const restartedRepository = restoredRepository(await f.repository.snapshot());
    const restarted = serviceFor(restartedRepository, f.payments);
    expect(await restarted.reconcileJob(f.order.id, 1)).toMatchObject({ status: "wait" });
    expect(f.payments.refunds.size).toBe(1);
    expect(new Set(f.payments.refundCalls.map(call => call.key)).size).toBe(1);
    expect(new Set(f.payments.refundCalls.map(call => call.intentId))).toEqual(new Set([id]));
    f.payments.refunds.set(pending.refundId, { id: pending.refundId, status: "succeeded" });
    expect(await restarted.reconcileJob(f.order.id, 2)).toEqual({ status: "done" });
    expect(await orderJobs(restartedRepository, f.order.id)).toEqual([]);
    expect((await restartedRepository.snapshot()).orders[f.order.id]).toMatchObject({ status: "cancelled", payment: "refunded", providerIntentId: id, refundId: pending.refundId, quote: f.order.quote });
    expect(f.payments.refunds.size).toBe(1);
    expect(f.payments.createCalls).toHaveLength(1);
  });

  it("riprende la verifica dell'aggiunta se un recupero autenticato riceve una nuova incertezza dopo cancelled", async () => {
    const f = await fixture("paid");
    f.payments.initial = "processing";
    const quote = await f.service.additionQuote(customer, f.order.id, cart.lines);
    const added = await f.service.additions(customer, f.order.id, { lines: cart.lines, fingerprint: quote.fingerprint, idempotencyKey: "newer-uncertainty" });
    const addition = added.order.additions?.[0];
    if (!addition) throw new Error("Public addition fixture was not created");
    const additionId = intent(addition);
    f.payments.refundStatus = "succeeded";
    await f.service.action(customer, f.order.id, { action: "cancel" });
    expect(await f.service.reconcileJob(f.order.id)).toEqual({ status: "done" });
    expect(await orderJobs(f.repository, f.order.id)).toEqual([]);

    f.payments.resetReadsAndCancels();
    f.payments.set(additionId, "processing");
    f.payments.cancellation.set(additionId, new Error("Temporary provider cancellation failure"));
    await f.service.reconcile(customer, f.order.id);
    expect(f.payments.readCalls).toContain(additionId);
    expect(f.payments.cancelCalls).toContain(additionId);
    expect(await orderJobs(f.repository, f.order.id)).toHaveLength(1);
    expect(await f.service.reconcileJob(f.order.id)).toMatchObject({ status: "wait" });
    const saved = (await f.repository.snapshot()).orders[f.order.id];
    expect(saved).toMatchObject({ status: "cancelled", providerIntentId: intent(f.order), quote: f.order.quote });
    expect(saved.additions?.map(entry => entry.providerIntentId)).toEqual([additionId]);
    expect(f.payments.createCalls).toHaveLength(2);
    expect(f.payments.refunds.size).toBe(1);
    expect(new Set(f.payments.refundCalls.map(call => call.intentId))).toEqual(new Set([intent(f.order)]));
  });
});
