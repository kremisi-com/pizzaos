// @vitest-environment node
import { expect, it } from "vitest";
import { createCustomerCouponGateway } from "./customer-engagement";
import { createReviewRequestOrderHook } from "./customer-engagement/review-requests";
import { cart, fixture, MemoryRepository, root, store } from "./operational-emails/emails.test-fixture";
import { withOrderPush } from "./order-push";
import { deriveEntityRealtimeProjection } from "./realtime/entity-projection";
import { deriveRealtimeProjection } from "./realtime/projection";

it("registra la vendita da banco senza creare effetti cliente o autorizzazioni per l'ospite", async () => {
  const repository = withOrderPush(new MemoryRepository());
  const f = await fixture({}, repository);
  await f.promotions.saveProgram(root, store.id, {
    enabled: true, pointsPerEuro: 1, rewardPoints: 100, rewardCents: 500, revision: 0
  });
  const input = { cart: cart(), surface: "board" as const };
  const quote = await f.service.operatorQuote(root, input);
  const order = await f.service.operatorOrder(root, {
    ...input, channel: "counter", fingerprint: quote.fingerprint, idempotencyKey: "counter-guest"
  });
  // Even an inconsistent legacy subscription must not receive guest transitions.
  await repository.transact(state => {
    state.orderPush = { messages: [], subscriptions: [{
      id: "legacy", customerId: order.customerId, storeId: store.id, origin: "https://example.test",
      sessionId: "legacy", active: true, createdAt: order.createdAt,
      subscription: { endpoint: "https://example.test/push", keys: { auth: "a", p256dh: "b" } }
    }] };
  });
  await f.service.action(root, order.id, { action: "prepare" });
  await f.service.action(root, order.id, { action: "ready" });
  const before = await repository.transact(state => structuredClone(state));
  await f.service.action(root, order.id, {
    action: "complete", collection: { method: "cash", expectedRevision: before.orders[order.id].revision }
  });
  const after = await repository.transact(state => structuredClone(state));
  expect(after).toMatchObject({
    analytics: { entries: { [order.id]: { status: "completed", totalCents: quote.totalCents } } },
    promotions: { terms: expect.not.objectContaining({ [order.id]: expect.anything() }), movements: [] },
    orderPush: { messages: [] }
  });
  expect((await f.emails.list(root, store.id)).messages).toEqual([]);
  const coupons = createCustomerCouponGateway(f.options);
  expect(await coupons.lastCompleted?.(store.id)).toEqual([]);
  const hook = createReviewRequestOrderHook({ admit: async () => { throw new Error("Unexpected admission"); } });
  await hook({ query() { throw new Error("Unexpected customer query"); } }, { before, after, now: f.options.now() });
  for (const project of [deriveEntityRealtimeProjection, deriveRealtimeProjection]) {
    const projection = project({ stores: after.stores, orders: after.orders });
    expect(projection.revisions).toContainEqual(expect.objectContaining({ scopeKind: "store", scopeId: store.id, topic: "orders" }));
    expect(projection.revisions.filter(item => item.scopeKind === "customer")).toEqual([]);
    expect(projection.grants.filter(item => item.scopeKind === "customer")).toEqual([]);
  }
});
