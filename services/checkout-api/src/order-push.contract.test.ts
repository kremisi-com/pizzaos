import { createECDH } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { IndividualActor, IndividualOrder, IndividualStore } from "@pizzaos/domain";
import type { OrderingRepository, OrderingState } from "./ordering-contract";
import { createOrderPushService, withOrderPush } from "./order-push";
import { planRuntimeJobs } from "./jobs/planner";

const buyer: IndividualActor = { id: "push-buyer", email: "buyer@pizzaos.test", name: "Cliente" };
const other: IndividualActor = { id: "other-buyer", email: "other@pizzaos.test", name: "Altro cliente" };
const origin = "https://ordini.pizzaos.test";
const context = { actor: buyer, origin, sessionId: "buyer-session" };
const store: IndividualStore = { id: "push-store", name: "Sede test", latitude: 45, longitude: 9,
  acceptingOrders: true, deliveryBands: [], ingredients: [], products: [], slots: [] };
const configuration = { publicKey: "test-public-key", privateKey: "test-private-key", subject: "mailto:push@pizzaos.test" };
const ec = createECDH("prime256v1");
const keys = { p256dh: ec.generateKeys().toString("base64url"), auth: Buffer.alloc(16, 7).toString("base64url") };
const subscription = (suffix = "a") => ({ endpoint: `https://fcm.googleapis.com/fcm/send/pizzaos-test-${suffix}`, keys });

function order(status: IndividualOrder["status"] = "awaiting_acceptance"): IndividualOrder {
  return { id: "push-order", storeId: store.id, customerId: buyer.id,
    cart: { storeId: store.id, lines: [], mode: "pickup", slotId: "slot", notes: "Nota privata" },
    quote: { fingerprint: "quote", subtotalCents: 1000, deliveryCents: 0, totalCents: 1000,
      slotId: "slot", slotStartsAt: "2026-11-30T19:00:00.000Z", lines: [] },
    contact: { name: buyer.name, email: buyer.email, phone: "+393331234567" },
    status, payment: "cash_due", method: "cash", notes: "Nota privata", createdAt: "2026-11-30T12:00:00.000Z",
    submittedAt: "2026-11-30T12:00:00.000Z", acceptanceDeadline: null, reservationExpiresAt: null,
    reservationReleased: false, unavailableProductIds: [], providerIntentId: null, refundId: null, refundAttempt: 0, revision: 1 };
}

/** Clone before work and commit only on success, including a failed commit boundary. */
class MemoryRepository implements OrderingRepository {
  private state: OrderingState = { stores: { [store.id]: store }, memberships: [], orders: { "push-order": order() }, idempotency: {}, events: [], cursor: 0 };
  private tail: Promise<unknown> = Promise.resolve();
  failNextCommit = false;
  inTransaction = false;
  transact<T>(work: (state: OrderingState) => T | Promise<T>): Promise<T> {
    const pending = this.tail.then(async () => {
      const draft = structuredClone(this.state);
      this.inTransaction = true;
      try {
        const result = await work(draft);
        if (this.failNextCommit) { this.failNextCommit = false; throw new Error("Commit interrotto"); }
        this.state = draft;
        return result;
      } finally { this.inTransaction = false; }
    });
    this.tail = pending.catch(() => undefined);
    return pending;
  }
  snapshot() { return this.transact(state => structuredClone(state)); }
}

function fixture(config: typeof configuration | null = configuration) {
  let time = Date.parse("2026-11-30T12:00:00.000Z");
  const now = () => new Date(time);
  const memory = new MemoryRepository();
  const repository = withOrderPush(memory, now);
  const sessions = new Set([context.sessionId, "other-session"]);
  const sent: { subscription: ReturnType<typeof subscription>; payload: unknown }[] = [];
  let send: () => Promise<void> = async () => undefined;
  const service = createOrderPushService({ repository, configuration: config, now,
    isSessionActive: async (sessionId, customerId) => sessions.has(sessionId) &&
      (sessionId.startsWith("buyer-") ? customerId === buyer.id : customerId === other.id),
    sender: { async send(target, payload) {
      expect(memory.inTransaction).toBe(false);
      sent.push({ subscription: structuredClone(target), payload: structuredClone(payload) });
      await send();
    } },
  });
  return { memory, repository, service, sessions, sent,
    sender(callback: () => Promise<void>) { send = callback; },
    advanceTo(value: string) { time = Date.parse(value); },
    async transition(status: IndividualOrder["status"], payment?: IndividualOrder["payment"]) {
      await repository.transact(state => {
        const current = state.orders["push-order"]!;
        current.status = status; current.revision++;
        if (payment) current.payment = payment;
      });
    },
    async jobs() { const snapshot = await memory.snapshot(); return planRuntimeJobs({ ...snapshot }, now()).filter(job => job.kind === "push"); },
  };
}

it("non accoda push a cliente e rider per un pagamento simulato", async () => {
  const f = fixture();
  type State = import("./delivery/delivery-service").DeliveryOrderingState;
  await f.memory.transact((state: State) => {
    state.delivery = { riders: { r: { id: "r", storeId: store.id, active: true, name: buyer.name, email: buyer.email } }, assignments: {}, issues: {} };
    const item = state.orders["push-order"];
    item.simulatedCard = true;
    item.method = "card";
    item.payment = "paid";
    item.cart.mode = "delivery";
  });
  await f.service.subscribe(context, store.id, subscription());
  await f.service.subscribe({ ...context, rider: true }, store.id, subscription("rider"));
  await f.transition("accepted");
  await f.repository.transact((state: State) => {
    const item = state.orders["push-order"];
    item.status = "ready";
    state.delivery!.assignments[item.id] = { orderId: item.id, riderId: "r", assignedAt: "2026-11-30T12:01:00Z" };
  });
  await f.transition("out_for_delivery");
  expect((await f.memory.snapshot()).orderPush?.messages).toEqual([]);
});

it("avvisa il rider dopo l’assegnazione e scarta notifiche superate senza dati cliente", async () => {
  const f = fixture();
  const riderContext = { ...context, rider: true };
  await expect(f.service.subscribe(riderContext, store.id, subscription())).rejects.toMatchObject({ code: "forbidden" });
  type State = import("./delivery/delivery-service").DeliveryOrderingState;
  await f.memory.transact((state: State) => {
    state.delivery = { riders: { r: { id: "r", storeId: store.id, active: true, name: buyer.name, email: buyer.email } }, assignments: {}, issues: {} };
  });
  const { id } = await f.service.subscribe(riderContext, store.id, subscription());
  const assign = (assignedAt: string) => f.repository.transact((state: State) => {
    const item = state.orders["push-order"];
    item.status = "ready";
    item.cart.mode = "delivery";
    item.revision++;
    state.delivery!.assignments[item.id] = { orderId: item.id, riderId: "r", assignedAt };
  });
  await assign("2026-11-30T12:01:00Z");
  await f.service.dispatchFor(id);
  await f.service.dispatchFor(id);
  expect(f.sent).toHaveLength(1);
  expect(f.sent[0].payload).toMatchObject({ title: "Nuova consegna assegnata", body: "", orderId: "" });
  await assign("2026-11-30T12:02:00Z");
  await f.service.unsubscribe(riderContext, store.id, subscription().endpoint);
  await f.service.subscribe(riderContext, store.id, subscription());
  await f.service.dispatchFor(id);
  expect(f.sent).toHaveLength(1);
  await assign("2026-11-30T12:03:00Z");
  await f.memory.transact((state: State) => { delete state.delivery!.assignments["push-order"]; });
  await f.service.dispatchFor(id);
  expect(f.sent).toHaveLength(1);
});

it("un dispositivo abilitato solo per offerte non riceve gli ordini e mantiene le iscrizioni separate", async () => {
  const f = fixture();
  const endpoint = subscription();
  await f.service.subscribe(context, store.id, endpoint, true);
  expect((await f.service.configuration(context, store.id, endpoint.endpoint)).subscribed).toBe(false);
  await f.transition("accepted");
  expect(await f.jobs()).toEqual([]);
  await f.service.subscribe(context, store.id, endpoint);
  await f.service.unsubscribe(context, store.id, endpoint.endpoint, true);
  expect((await f.service.configuration(context, store.id, endpoint.endpoint, true)).subscribed).toBe(false);
  expect((await f.service.configuration(context, store.id, endpoint.endpoint)).subscribed).toBe(true);
});

describe("order push public contract", () => {
  it("reports configuration for only this endpoint, session, origin and store", async () => {
    const f = fixture();
    await f.service.subscribe(context, store.id, subscription());
    expect(await f.service.configuration(context, store.id, subscription().endpoint)).toMatchObject({ enabled: true, publicKey: configuration.publicKey, subscribed: true });
    expect((await f.service.configuration(context, store.id)).subscribed).toBe(false);
    expect((await f.service.configuration(context, store.id, subscription("b").endpoint)).subscribed).toBe(false);
    f.sessions.add("buyer-replacement");
    expect((await f.service.configuration({ ...context, sessionId: "buyer-replacement" }, store.id, subscription().endpoint)).subscribed).toBe(false);
    await f.memory.transact(state => { state.stores["other-store"] = { ...store, id: "other-store" }; });
    expect((await f.service.configuration(context, "other-store", subscription().endpoint)).subscribed).toBe(false);
    expect((await f.service.configuration({ ...context, origin: "https://altro.pizzaos.test" }, store.id, subscription().endpoint)).subscribed).toBe(false);
    expect((await f.service.configuration({ ...context, sessionId: "other-session", actor: other }, store.id, subscription().endpoint)).subscribed).toBe(false);
    await expect(f.service.configuration(context, "missing-store")).rejects.toThrow();
  });

  it("does not enable an unconfigured provider", async () => {
    const f = fixture(null);
    expect(await f.service.configuration(context, store.id)).toEqual({ enabled: false, publicKey: null, subscribed: false });
    await expect(f.service.subscribe(context, store.id, subscription())).rejects.toThrow();
  });

  it.each([
    { ...context, actor: null }, { ...context, sessionId: "" },
    { ...context, sessionId: "expired" }, { ...context, origin: "http://example.com" },
  ])("rejects unauthenticated or invalid context %#", async denied => {
    const f = fixture();
    await expect(f.service.subscribe(denied, store.id, subscription())).rejects.toThrow();
    await expect(f.service.configuration(denied, store.id)).rejects.toThrow();
  });

  it("does not let another active account take over an endpoint; logout permits explicit reassociation", async () => {
    const f = fixture();
    const second = { actor: other, origin, sessionId: "other-session" };
    await f.service.subscribe(context, store.id, subscription());
    await expect(f.service.subscribe(second, store.id, subscription())).rejects.toThrow();
    // Either a denied response or an idempotent no-op preserves the owner's endpoint.
    await f.service.unsubscribe(second, store.id, subscription().endpoint).catch(() => undefined);
    expect((await f.service.configuration(context, store.id, subscription().endpoint)).subscribed).toBe(true);
    f.sessions.delete(context.sessionId);
    await f.service.subscribe(second, store.id, subscription());
    expect((await f.service.configuration(second, store.id, subscription().endpoint)).subscribed).toBe(true);
  });

  it.each([
    "http://fcm.googleapis.com/fcm/send/test", "https://localhost/push", "https://127.0.0.1/push",
    "https://10.0.0.1/push", "https://192.168.1.1/push", "https://[::1]/push",
    "https://user:secret@fcm.googleapis.com/fcm/send/test", "https://example.com/push",
    "https://fcm.googleapis.com.evil.test/fcm/send/test",
  ])("rejects unsupported or unsafe endpoint %s", async endpoint => {
    const f = fixture();
    await expect(f.service.subscribe(context, store.id, { ...subscription(), endpoint })).rejects.toThrow();
  });

  it.each([
    { ...keys, p256dh: "bad" }, { ...keys, auth: "bad" },
    { ...keys, p256dh: Buffer.alloc(65).toString("base64url") },
  ])("requires the Web Push key lengths and uncompressed EC marker %#", async invalidKeys => {
    const f = fixture();
    await expect(f.service.subscribe(context, store.id, { ...subscription(), keys: invalidKeys })).rejects.toThrow();
  });

  it.each(["accepted", "preparing", "ready", "out_for_delivery", "completed", "cancelled", "awaiting_customer"] as const)("sends exactly one minimal update for %s outside order transactions", async status => {
    const f = fixture();
    if (status === "out_for_delivery") await f.memory.transact(state => {
      state.orders["push-order"]!.cart.mode = "delivery";
      state.orders["push-order"]!.cart.address = { text: "Via privata 1", latitude: 45, longitude: 9 };
    });
    const { id } = await f.service.subscribe(context, store.id, subscription());
    await f.transition(status);
    expect(f.sent).toHaveLength(0);
    const jobs = await f.jobs();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ kind: "push", entityId: id });
    expect(JSON.stringify(jobs)).not.toContain(subscription().endpoint);
    await f.service.dispatchFor(id);
    await f.service.dispatchFor(id);
    expect(f.sent).toHaveLength(1);
    await f.repository.transact(state => { state.orders["push-order"]!.notes = "Nota aggiornata"; state.orders["push-order"]!.revision++; });
    await f.service.dispatchFor(id);
    expect(f.sent).toHaveLength(1);
    const payload = JSON.stringify(f.sent[0]!.payload);
    expect(payload).toContain("push-order");
    for (const secret of [buyer.email, "+393331234567", "Nota privata", subscription().endpoint, configuration.privateKey, configuration.subject, keys.auth, keys.p256dh]) expect(payload).not.toContain(secret);
  });

  it.each(["refunded", "refund_failed"] as const)("notifies terminal refund outcome %s once", async payment => {
    const f = fixture();
    await f.memory.transact(state => { state.orders["push-order"] = { ...order("cancelled"), method: "card", payment: "refund_pending", providerIntentId: "intent-test", refundId: "refund-test", refundAttempt: 1 }; });
    const { id } = await f.service.subscribe(context, store.id, subscription());
    await f.transition("cancelled", payment);
    await f.service.dispatchFor(id);
    await f.service.dispatchFor(id);
    expect(f.sent).toHaveLength(1);
  });

  it.each(["refundedCents", "refundFailedCents"] as const)("notifies the group host when the public settlement %s increases", async field => {
    const f = fixture();
    await f.memory.transact(state => {
      state.orders["push-order"]!.settlement = { groupId: "group-test", prepaidCents: 500,
        remainingCents: 500, paidCents: 500, cashDueCents: 500, refundedCents: 0,
        refundPendingCents: 500, refundFailedCents: 0 };
    });
    const host = await f.service.subscribe(context, store.id, subscription());
    const participant = await f.service.subscribe({ actor: other, sessionId: "other-session", origin }, store.id, subscription("participant"));
    await f.repository.transact(state => {
      const current = state.orders["push-order"]!;
      current.settlement![field] = 500;
      current.settlement!.refundPendingCents = 0;
      current.revision++;
    });
    await f.service.dispatchFor(host.id);
    await f.service.dispatchFor(participant.id);
    await f.service.dispatchFor(host.id);
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0]!.subscription.endpoint).toBe(subscription().endpoint);
    expect(JSON.stringify(f.sent[0]!.payload)).not.toContain(other.email);
  });

  it("does not replay historical transitions, pending submission, quota events or note revisions", async () => {
    const f = fixture();
    await f.transition("accepted");
    const { id } = await f.service.subscribe(context, store.id, subscription());
    await f.service.dispatchFor(id);
    expect(f.sent).toHaveLength(0);
    await f.memory.transact(state => { state.orders["push-order"] = order("pending_payment"); });
    await f.transition("awaiting_acceptance");
    await f.repository.transact(state => {
      state.orders["push-order"]!.notes = "Nuova nota"; state.orders["push-order"]!.revision++;
      state.groupPaymentNotifications = [{ id: "quota", groupId: "group", storeId: store.id,
        payer: { name: buyer.name, email: buyer.email }, participantName: buyer.name, amountCents: 500,
        status: "paid", occurredAt: "2026-11-30T12:00:00.000Z", lines: [], attempt: 1 }];
    });
    await f.service.dispatchFor(id);
    expect(f.sent).toHaveLength(0);
    expect(await f.jobs()).toHaveLength(0);
    await f.transition("accepted");
    await f.service.dispatchFor(id);
    expect(f.sent).toHaveLength(1);
  });

  it("targets only the canonical buyer, with one update per browser despite repeated registration", async () => {
    const f = fixture();
    const a = await f.service.subscribe(context, store.id, subscription());
    const repeated = await f.service.subscribe(context, store.id, subscription());
    expect(repeated.id).toBe(a.id);
    const b = await f.service.subscribe(context, store.id, subscription("b"));
    const outsider = await f.service.subscribe({ actor: other, sessionId: "other-session", origin }, store.id, subscription("outsider"));
    await f.transition("accepted");
    for (const id of [a.id, a.id, b.id, outsider.id]) await f.service.dispatchFor(id);
    expect(f.sent.map(value => value.subscription.endpoint).sort()).toEqual([subscription().endpoint, subscription("b").endpoint].sort());
  });

  it("rolls back the canonical transition and outbox together when persistence fails", async () => {
    const f = fixture();
    const { id } = await f.service.subscribe(context, store.id, subscription());
    const before = await f.memory.snapshot();
    f.memory.failNextCommit = true;
    await expect(f.transition("accepted")).rejects.toThrow("Commit interrotto");
    expect(await f.memory.snapshot()).toEqual(before);
    await f.service.dispatchFor(id);
    expect(f.sent).toHaveLength(0);
    await f.transition("accepted");
    await f.service.dispatchFor(id);
    expect(f.sent).toHaveLength(1);
  });

  it.each(["unsubscribe", "expired"] as const)("blocks queued delivery after %s", async mode => {
    const f = fixture();
    const { id } = await f.service.subscribe(context, store.id, subscription());
    await f.transition("accepted");
    if (mode === "unsubscribe") await f.service.unsubscribe(context, store.id, subscription().endpoint);
    else f.sessions.delete(context.sessionId);
    await f.service.dispatchFor(id);
    expect(f.sent).toHaveLength(0);
  });

  it.each([404, 410])("deactivates a dead endpoint after HTTP %s without changing the order", async statusCode => {
    const f = fixture();
    const { id } = await f.service.subscribe(context, store.id, subscription());
    await f.transition("accepted");
    const before = (await f.memory.snapshot()).orders;
    f.sender(async () => { throw Object.assign(new Error("Provider failure"), { statusCode }); });
    await f.service.dispatchFor(id);
    await f.service.dispatchFor(id);
    expect(f.sent).toHaveLength(1);
    expect((await f.service.configuration(context, store.id, subscription().endpoint)).subscribed).toBe(false);
    expect((await f.memory.snapshot()).orders).toEqual(before);
  });

  it.each([429, 503])("persists bounded retries for HTTP %s and preserves orders", async statusCode => {
    const f = fixture();
    const { id } = await f.service.subscribe(context, store.id, subscription());
    await f.transition("accepted");
    const before = (await f.memory.snapshot()).orders;
    f.sender(async () => { throw Object.assign(new Error("Provider failure"), { statusCode }); });
    let outcome = await f.service.dispatchFor(id);
    expect(outcome.status).toBe("wait");
    await f.service.dispatchFor(id);
    expect(f.sent).toHaveLength(1);
    for (let attempt = 0; outcome.status === "wait" && attempt < 100; attempt++) {
      f.advanceTo(outcome.nextAttemptAt);
      outcome = await f.service.dispatchFor(id);
    }
    expect(outcome.status).not.toBe("wait");
    expect(f.sent.length).toBeLessThan(100);
    expect((await f.memory.snapshot()).orders).toEqual(before);
  });

  it("serializes concurrent dispatch using a persisted lease", async () => {
    const f = fixture();
    const { id } = await f.service.subscribe(context, store.id, subscription());
    await f.transition("accepted");
    let release: () => void = () => undefined;
    let entered: () => void = () => undefined;
    const sending = new Promise<void>(resolve => { entered = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    f.sender(async () => { entered(); await held; });
    const first = f.service.dispatchFor(id);
    await sending;
    try { await f.service.dispatchFor(id); expect(f.sent).toHaveLength(1); }
    finally { release(); await first; }
    await f.service.dispatchFor(id);
    expect(f.sent).toHaveLength(1);
  });
});
