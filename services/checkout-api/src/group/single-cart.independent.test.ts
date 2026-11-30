// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { IndividualActor, IndividualLine, IndividualStore } from "@pizzaos/domain";
import type { OrderingPayments, OrderingRepository, OrderingState, ProviderPayment, ProviderRefund } from "../ordering-contract";
import { createOrderingService } from "../ordering-service";
import { createGroupOrderingService } from "./group-service";

// Feature expectations come exclusively from the approved REQUIREMENTS.md and
// CONTRACT_DESIGN.md. Infrastructure follows the existing contract-test fixture.
const storeId = "single-cart-store";
const host: IndividualActor = { id: "host", name: "Andrea", email: "host@example.test" };
const guest: IndividualActor = { id: "guest", name: "Giulia", email: "guest@example.test" };
const other: IndividualActor = { id: "other", name: "Luca", email: "other@example.test" };
const operator: IndividualActor = { id: "operator", name: "Operatore", email: "operator@example.test" };
const hostAccess = { actor: host, capability: "host-browser" };
const guestAccess = { actor: guest, capability: "guest-browser" };
const otherAccess = { actor: other, capability: "other-browser" };
const fulfillment = { mode: "pickup" as const, slotId: "evening", notes: "" };
const line = (productId = "pizza", quantity = 1): IndividualLine => ({ productId, quantity, optionIds: [], notes: "" });

function store(id = storeId): IndividualStore {
  return {
    id, name: "Pizzeria", latitude: 45, longitude: 9, acceptingOrders: true,
    deliveryBands: [{ upToKm: 10, feeCents: 200, minimumCents: 0 }],
    ingredients: [{ id: "dough", name: "Impasto", stock: 10 }],
    products: [
      { id: "pizza", name: "Pizza", description: "", priceCents: 800, available: true, allergens: [], ingredients: { dough: 1 }, options: [{ id: "choice", name: "Impasto a scelta", priceCents: 0, ingredients: {} }] },
      { id: "second", name: "Seconda pizza", description: "", priceCents: 900, available: true, allergens: [], ingredients: { dough: 1 }, options: [] },
    ],
    slots: [{ id: "evening", startsAt: "2030-11-27T20:00:00.000Z", capacity: 10 }],
  };
}

function repository() {
  let state: OrderingState = {
    stores: { [storeId]: store(), "other-store": store("other-store") },
    memberships: [{ storeId, email: operator.email }], orders: {}, idempotency: {}, events: [], cursor: 0,
  };
  let tail: Promise<unknown> = Promise.resolve();
  const port: OrderingRepository = {
    transact<T>(work: (draft: OrderingState) => T | Promise<T>): Promise<T> {
      const transaction = tail.then(async () => {
        const draft = structuredClone(state);
        const result = await work(draft);
        state = structuredClone(draft);
        return structuredClone(result);
      });
      tail = transaction.catch(() => undefined);
      return transaction;
    },
  };
  return { port, snapshot: () => structuredClone(state) };
}

function provider() {
  const intents = new Map<string, ProviderPayment>();
  const creates = new Map<string, ProviderPayment>();
  const refunds = new Map<string, ProviderRefund>();
  const refundCalls: { intentId: string; key: string; amountCents?: number }[] = [];
  let paymentStatus: ProviderPayment["status"] = "paid";
  let refundStatus: ProviderRefund["status"] = "succeeded";
  let loseRefundResponse = false;
  const port: OrderingPayments = {
    async create(input) {
      let payment = creates.get(input.key);
      if (!payment) {
        payment = { id: `intent-${creates.size + 1}`, status: paymentStatus, clientSecret: "private-provider-secret" };
        creates.set(input.key, payment);
        intents.set(payment.id, payment);
      }
      return structuredClone(payment);
    },
    async read(id) {
      const payment = intents.get(id);
      if (!payment) throw new Error("Intent not found");
      return structuredClone(payment);
    },
    async cancel(id) {
      const payment = intents.get(id);
      if (!payment) throw new Error("Intent not found");
      if (payment.status !== "paid") payment.status = "cancelled";
      return structuredClone(payment);
    },
    async refund(input) {
      refundCalls.push(input);
      let refund = refunds.get(input.key);
      if (!refund) {
        refund = { id: `refund-${refunds.size + 1}`, status: refundStatus };
        refunds.set(input.key, refund);
      }
      if (loseRefundResponse) { loseRefundResponse = false; throw new Error("Refund response lost"); }
      return structuredClone(refund);
    },
    async readRefund(id) {
      const refund = [...refunds.values()].find(item => item.id === id);
      if (!refund) throw new Error("Refund not found");
      return structuredClone(refund);
    },
  };
  return {
    port, intents, refunds, refundCalls,
    paymentStatus: (value: ProviderPayment["status"]) => { paymentStatus = value; },
    refundStatus: (value: ProviderRefund["status"]) => { refundStatus = value; },
    loseRefundResponse: () => { loseRefundResponse = true; },
  };
}

function harness() {
  const repo = repository();
  const payments = provider();
  let sequence = 0;
  const now = () => new Date("2026-11-30T18:00:00.000Z");
  const id = () => `single-${++sequence}`;
  const ordering = createOrderingService({ repository: repo.port, payments: payments.port, superadminEmails: [], now, id });
  const restart = () => createGroupOrderingService({ repository: repo.port, ordering, payments: payments.port, now, id, token: () => `invite-${++sequence}` });
  return { repo, payments, ordering, service: restart(), restart };
}

async function joinedCart(h: ReturnType<typeof harness>) {
  const group = await h.service.create(hostAccess, { storeId, lines: [line()], idempotencyKey: "create" });
  const joined = await h.service.join(guestAccess, group.id, { inviteToken: group.inviteToken!, lines: [line("second")], idempotencyKey: "join" });
  return { group, joined };
}

describe("single operational cart: independent public contract", () => {
  it("serializes concurrent creates, recovers the winner and rejects another group in the same store", async () => {
    const h = harness();
    const input = { storeId, lines: [line()], idempotencyKey: "create" };
    const [first, retry] = await Promise.all([h.service.create(hostAccess, input), h.service.create(hostAccess, input)]);
    expect(retry.id).toBe(first.id);
    await expect(h.service.create(hostAccess, { ...input, idempotencyKey: "different-create" })).rejects.toMatchObject({ code: "group_conflict" });
    const context = await h.restart().context({ actor: host }, storeId);
    expect(context.activeId).toBe(first.id);
    expect(context.groups.map(group => group.id)).toEqual([first.id]);
    const otherStore = await h.service.create(hostAccess, { ...input, storeId: "other-store", idempotencyKey: "other-store-create" });
    expect((await h.service.context(hostAccess, "other-store")).activeId).toBe(otherStore.id);
    expect((await h.service.context(hostAccess, storeId)).activeId).toBe(first.id);
  });

  it("rejects joining another group without mutating either contribution", async () => {
    const h = harness();
    const { group, joined } = await joinedCart(h);
    const otherGroup = await h.service.create(otherAccess, { storeId, lines: [], idempotencyKey: "other-create" });
    await expect(h.service.join(guestAccess, otherGroup.id, { inviteToken: otherGroup.inviteToken!, lines: [line("pizza", 2)], idempotencyKey: "wrong-join" })).rejects.toMatchObject({ code: "group_conflict" });
    const retained = await h.service.read(guestAccess, group.id);
    expect(retained.participants.find(person => person.id === joined.participantId)?.lines).toEqual([line("second")]);
    expect((await h.service.read(otherAccess, otherGroup.id)).participants).toHaveLength(1);
    expect((await h.restart().context({ actor: guest }, storeId)).groups.map(item => item.id)).toEqual([group.id]);
  });

  it("never transfers the original choices again when a delayed join retry arrives after explicit leave", async () => {
    const h = harness();
    const group = await h.service.create(hostAccess, { storeId, lines: [line()], idempotencyKey: "create" });
    const input = { inviteToken: group.inviteToken!, lines: [line("second", 2)], idempotencyKey: "join" };
    const joined = await h.service.join(guestAccess, group.id, input);
    await h.service.leave(guestAccess, group.id, { revision: joined.revision, idempotencyKey: "leave" });
    // A stale response may be rejected after explicit departure; it must never
    // perform the already acknowledged transfer a second time.
    await h.restart().join({ actor: guest }, group.id, input).catch(() => undefined);
    expect(await h.service.context({ actor: guest }, storeId)).toMatchObject({ activeId: null, groups: [] });
    const afterReplay = await h.service.read(hostAccess, group.id);
    expect(afterReplay.participants.map(person => person.id)).toEqual([group.participantId]);
    expect(afterReplay.participants.flatMap(person => person.lines)).toEqual([line()]);
    const fresh = await h.service.join(guestAccess, group.id, { ...input, lines: [], idempotencyKey: "fresh-join" });
    expect(fresh.participantId).not.toBe(joined.participantId);
    expect(fresh.participants.find(person => person.id === fresh.participantId)?.lines).toEqual([]);
  });

  it("rejects a changed confirmed join payload under the original key without acknowledging another transfer", async () => {
    const h = harness();
    const group = await h.service.create(hostAccess, { storeId, lines: [line()], idempotencyKey: "create" });
    const input = { inviteToken: group.inviteToken!, lines: [line("second")], idempotencyKey: "join" };
    const joined = await h.service.join(guestAccess, group.id, input);
    await expect(h.restart().join({ actor: guest }, group.id, { ...input, lines: [line("pizza", 2)] })).rejects.toMatchObject({ code: "idempotency_conflict" });
    const retained = await h.service.read(guestAccess, group.id);
    expect(retained.participants.find(person => person.id === joined.participantId)?.lines).toEqual(input.lines);
    expect(retained.revision).toBe(joined.revision);
    await h.service.leave(guestAccess, group.id, { revision: retained.revision, idempotencyKey: "leave" });
    await expect(h.restart().join({ actor: guest }, group.id, { ...input, lines: [] })).rejects.toMatchObject({ code: "idempotency_conflict" });
    expect(await h.service.context(guestAccess, storeId)).toMatchObject({ activeId: null, groups: [] });
  });

  it("preserves exact transferred choices and leaves an unpaid participant explicitly and idempotently", async () => {
    const h = harness();
    const choices = [{ ...line("pizza", 2), optionIds: ["choice"], notes: "Ben cotte" }];
    const group = await h.service.create(hostAccess, { storeId, lines: choices, idempotencyKey: "create" });
    expect(group.participants[0].lines).toEqual(choices);
    const joined = await h.service.join(guestAccess, group.id, { inviteToken: group.inviteToken!, lines: [line("second")], idempotencyKey: "join" });
    await expect(h.service.leave(guestAccess, group.id, { revision: group.revision, idempotencyKey: "stale" })).rejects.toMatchObject({ code: "revision_conflict" });
    const input = { revision: joined.revision, idempotencyKey: "leave" };
    const [left, concurrentRetry] = await Promise.all([
      h.service.leave(guestAccess, group.id, input), h.service.leave(guestAccess, group.id, input),
    ]);
    expect(left).toMatchObject({ activeId: null, groups: [] });
    expect(concurrentRetry).toEqual(left);
    expect(await h.restart().leave({ actor: guest }, group.id, input)).toEqual(left);
    const remaining = await h.service.read(hostAccess, group.id);
    expect(remaining.revision).toBeGreaterThan(joined.revision);
    expect(remaining.participants.map(person => person.id)).toEqual([group.participantId]);
    expect(remaining.participants[0].lines).toEqual(choices);
    const rejoined = await h.service.join(guestAccess, group.id, { inviteToken: group.inviteToken!, lines: [], idempotencyKey: "rejoin" });
    expect(rejoined.participantId).not.toBe(joined.participantId);
    expect(rejoined.participants.find(person => person.id === rejoined.participantId)?.lines).toEqual([]);
    expect(h.payments.refundCalls).toEqual([]);
  });

  it("enforces leave/cancel roles and detects changed payloads on an already completed leave", async () => {
    const h = harness();
    const { group, joined } = await joinedCart(h);
    await expect(h.service.leave(hostAccess, group.id, { revision: joined.revision, idempotencyKey: "host-leave" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(h.service.cancel(guestAccess, group.id, { revision: joined.revision, idempotencyKey: "guest-cancel" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(h.service.rename(guestAccess, group.id, { revision: joined.revision, name: "Nome diverso" })).rejects.toMatchObject({ code: "forbidden" });
    expect((await h.service.read(guestAccess, group.id)).participants.find(person => person.id === joined.participantId)?.name).toBe(guest.name);
    await h.service.leave(guestAccess, group.id, { revision: joined.revision, idempotencyKey: "leave" });
    await expect(h.restart().leave(guestAccess, group.id, { revision: joined.revision + 1, idempotencyKey: "leave" })).rejects.toMatchObject({ code: "idempotency_conflict" });
  });

  it("keeps a paid departure current and immutable until the pending refund succeeds", async () => {
    const h = harness();
    const { group, joined } = await joinedCart(h);
    const paid = await h.service.payShare(guestAccess, group.id, { revision: joined.revision, idempotencyKey: "pay" });
    h.payments.refundStatus("pending");
    const input = { revision: paid.group.revision, idempotencyKey: "leave" };
    const pending = await h.service.leave(guestAccess, group.id, input);
    expect(pending.activeId).toBe(group.id);
    expect(pending.groups).toHaveLength(1);
    expect(pending.groups[0].exitStatus).toBe("refund_pending");
    expect(pending.groups[0].participants.find(person => person.id === joined.participantId)?.lines).toEqual([line("second")]);
    const recoveredPending = await h.restart().context({ actor: guest }, storeId);
    expect(recoveredPending.groups[0].exitStatus).toBe("refund_pending");
    await expect(h.service.replaceLines(guestAccess, group.id, { participantId: joined.participantId!, revision: recoveredPending.groups[0].revision, lines: [] })).rejects.toMatchObject({ code: expect.any(String) });
    await expect((async () => {
      const quote = await h.service.quote(hostAccess, group.id, { revision: recoveredPending.groups[0].revision, fulfillment });
      return h.service.checkout(hostAccess, group.id, { revision: quote.revision, fingerprint: quote.quote.fingerprint, fulfillment, phone: "3331234567", method: "cash", idempotencyKey: "pending-exit-checkout" });
    })()).rejects.toMatchObject({ code: "checkout_pending" });
    for (const refund of h.payments.refunds.values()) refund.status = "succeeded";
    const left = await h.restart().leave({ actor: guest }, group.id, input);
    expect(left).toMatchObject({ activeId: null, groups: [] });
    expect((await h.service.read(hostAccess, group.id)).participants.some(person => person.id === joined.participantId)).toBe(false);
    expect(h.payments.refunds.size).toBe(1);
    await expect(h.restart().leave(guestAccess, group.id, input)).resolves.toEqual(left);
    expect(h.payments.refunds.size).toBe(1);
  });

  it("distinguishes failed departure refunds and permits an explicit retry without losing choices", async () => {
    const h = harness();
    const { group, joined } = await joinedCart(h);
    const paid = await h.service.payShare(guestAccess, group.id, { revision: joined.revision, idempotencyKey: "pay" });
    h.payments.refundStatus("failed");
    const failed = await h.service.leave(guestAccess, group.id, { revision: paid.group.revision, idempotencyKey: "leave" });
    expect(failed.activeId).toBe(group.id);
    expect(failed.groups[0].exitStatus).toBe("refund_failed");
    expect(failed.groups[0].participants.find(person => person.id === joined.participantId)?.lines).toEqual([line("second")]);
    expect((await h.restart().context({ actor: guest }, storeId)).groups[0].exitStatus).toBe("refund_failed");
    h.payments.refundStatus("succeeded");
    const retry = { revision: failed.groups[0].revision, idempotencyKey: "retry-leave" };
    await expect(h.restart().leave(guestAccess, group.id, retry)).resolves.toMatchObject({ activeId: null, groups: [] });
    await expect(h.restart().leave(guestAccess, group.id, retry)).resolves.toMatchObject({ activeId: null, groups: [] });
    expect([...h.payments.refunds.values()].filter(refund => refund.status === "succeeded")).toHaveLength(1);
    expect((await h.service.read(hostAccess, group.id)).participants.some(person => person.id === joined.participantId)).toBe(false);
  });

  it("recovers a lost successful refund response after restart without another refund", async () => {
    const h = harness();
    const { group, joined } = await joinedCart(h);
    const paid = await h.service.payShare(guestAccess, group.id, { revision: joined.revision, idempotencyKey: "pay" });
    h.payments.loseRefundResponse();
    const input = { revision: paid.group.revision, idempotencyKey: "leave" };
    await h.service.leave(guestAccess, group.id, input).catch(() => undefined);
    await expect(h.restart().leave({ actor: guest }, group.id, input)).resolves.toMatchObject({ activeId: null, groups: [] });
    expect(h.payments.refunds.size).toBe(1);
    expect((await h.service.read(hostAccess, group.id)).participants.some(person => person.id === joined.participantId)).toBe(false);
    expect(JSON.stringify(h.repo.snapshot())).not.toContain("private-provider-secret");
  });

  it("cancels for everyone immediately while retaining paid financial history and pending refunds by ID", async () => {
    const h = harness();
    const { group, joined } = await joinedCart(h);
    const guestPaid = await h.service.payShare(guestAccess, group.id, { revision: joined.revision, idempotencyKey: "guest-pay" });
    const hostPaid = await h.service.payShare(hostAccess, group.id, { revision: guestPaid.group.revision, idempotencyKey: "host-pay" });
    h.payments.refundStatus("pending");
    const input = { revision: hostPaid.group.revision, idempotencyKey: "cancel" };
    const cancelled = await h.service.cancel(hostAccess, group.id, input);
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.participants.flatMap(person => person.lines)).toEqual([]);
    for (const access of [hostAccess, guestAccess]) {
      expect(await h.restart().context(access, storeId)).toMatchObject({ activeId: null, groups: [] });
    }
    const historical = await h.restart().read({ actor: host }, group.id);
    expect(historical.status).toBe("cancelled");
    expect(historical.payments).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: guestPaid.payment.id, amountCents: 900, status: "refund_pending" }),
      expect.objectContaining({ id: hostPaid.payment.id, amountCents: 800, status: "refund_pending" }),
    ]));
    expect(h.payments.refunds.size).toBe(2);
    expect(new Set(h.payments.refundCalls.map(call => call.intentId)).size).toBe(2);
    expect((await h.restart().cancel(hostAccess, group.id, input)).id).toBe(group.id);
    expect(h.payments.refunds.size).toBe(2);
    await expect(h.service.cancel(hostAccess, group.id, { ...input, revision: input.revision + 1 })).rejects.toMatchObject({ code: "idempotency_conflict" });
    expect((await h.service.create(hostAccess, { storeId, lines: [], idempotencyKey: "fresh-cart" })).participants[0].lines).toEqual([]);
    expect(await h.ordering.orders(operator, storeId)).toEqual([]);
  });

  it("requires revision checks for cancel and refuses cancellation of submitted orders", async () => {
    const h = harness();
    const { group, joined } = await joinedCart(h);
    await expect(h.service.cancel(hostAccess, group.id, { revision: group.revision, idempotencyKey: "stale-cancel" })).rejects.toMatchObject({ code: "revision_conflict" });
    const quote = await h.service.quote(hostAccess, group.id, { revision: joined.revision, fulfillment });
    const submitted = await h.service.checkout(hostAccess, group.id, { revision: quote.revision, fingerprint: quote.quote.fingerprint, fulfillment, phone: "3331234567", method: "cash", idempotencyKey: "submit" });
    const snapshot = await h.service.read(hostAccess, group.id);
    await expect(h.service.cancel(hostAccess, group.id, { revision: snapshot.revision, idempotencyKey: "submitted-cancel" })).rejects.toMatchObject({ code: "forbidden" });
    expect((await h.ordering.orders(operator, storeId)).find(order => order.id === submitted.order.id)?.status).toBe("awaiting_acceptance");
    expect(h.payments.refundCalls).toEqual([]);
  });

  it("blocks departure and host cancellation while a payment result is unresolved", async () => {
    const h = harness();
    const { group, joined } = await joinedCart(h);
    h.payments.paymentStatus("processing");
    const pending = await h.service.payShare(guestAccess, group.id, { revision: joined.revision, idempotencyKey: "pay" });
    await expect(h.service.leave(guestAccess, group.id, { revision: pending.group.revision, idempotencyKey: "leave" })).rejects.toMatchObject({ code: "checkout_pending" });
    await expect(h.service.cancel(hostAccess, group.id, { revision: pending.group.revision, idempotencyKey: "cancel" })).rejects.toMatchObject({ code: "checkout_pending" });
    expect((await h.service.context(guestAccess, storeId)).activeId).toBe(group.id);
    expect(h.payments.refundCalls).toEqual([]);
  });

  it("keeps the server group name stable across guest nicknames, mutations and restart; account rename is forbidden", async () => {
    const h = harness();
    const group = await h.service.create(hostAccess, { storeId, lines: [line()], idempotencyKey: "create" });
    expect(group.name.trim().split(/\s+/)).toHaveLength(2);
    expect(group.name).not.toBe(host.name);
    const anonymous = { actor: null, capability: "anonymous-browser" };
    const joined = await h.service.join(anonymous, group.id, { inviteToken: group.inviteToken!, lines: [], idempotencyKey: "anonymous-join" });
    const renamed = await h.service.rename(anonymous, group.id, { revision: joined.revision, name: "Ospite curioso" });
    expect(renamed.participants.find(person => person.id === joined.participantId)?.name).toBe("Ospite curioso");
    expect(renamed.name).toBe(group.name);
    await expect(h.service.rename(hostAccess, group.id, { revision: renamed.revision, name: "Nome diverso" })).rejects.toMatchObject({ code: "forbidden" });
    const changed = await h.service.replaceLines(hostAccess, group.id, { participantId: group.participantId!, revision: renamed.revision, lines: [line("pizza", 2)] });
    expect(changed.name).toBe(group.name);
    const recovered = await h.restart().read({ actor: host }, group.id);
    expect(recovered.name).toBe(group.name);
    expect(recovered.participants.find(person => person.id === group.participantId)?.name).toBe(host.name);
    expect((await h.ordering.session(host)).actor?.name).toBe(host.name);
    expect(JSON.stringify(await h.service.context(hostAccess, storeId))).not.toContain("private-provider-secret");
  });
});
