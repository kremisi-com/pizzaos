import {
  addQuantity, fulfillmentWindow, type IndividualAddition, type IndividualCheckoutResult, type IndividualOrder,
  type IndividualStore
} from "@pizzaos/domain";
import type { GroupOrderingCapability, OrderingServiceOptions, OrderingState, ProviderPayment, ProviderRefund } from "./ordering-contract";
import { fail, record } from "./ordering-input";
import type { OrderingSelection } from "./ordering-selection";
import { changed, copy, getOrder, release, reservations, restorePrepaid, type State } from "./ordering-state";

function providerCancellationConfirmed(state: Pick<OrderingState, "providerCancellationConfirmations">, intentId: string | null | undefined): boolean {
  return typeof intentId === "string" && state.providerCancellationConfirmations?.[intentId] === true;
}
export function failedPaymentNeedsReconciliation(state: Pick<OrderingState, "providerCancellationConfirmations">, payment: Pick<IndividualOrder, "payment" | "providerIntentId">, forceRead = false): boolean {
  return payment.payment === "failed" && Boolean(payment.providerIntentId) && (forceRead || !providerCancellationConfirmed(state, payment.providerIntentId));
}
function observeProviderCancellation(state: OrderingState, payment: ProviderPayment): void {
  if (payment.status === "cancelled") (state.providerCancellationConfirmations ??= {})[payment.id] = true;
  else if (state.providerCancellationConfirmations) delete state.providerCancellationConfirmations[payment.id];
}

/** One set of in-flight operations per service. The caller retains authoritative transaction selection. */
export function createOrderPayments(
  options: Pick<OrderingServiceOptions, "payments" | "diagnostics">,
  now: () => Date,
  transact: <T>(work: (state: State) => T | Promise<T>, selection: OrderingSelection) => Promise<T>,
  groupCallbacks: Partial<Pick<Parameters<GroupOrderingCapability["attach"]>[0], "refundOrder">>
) {

  const inFlight = new Map<string, Promise<IndividualCheckoutResult>>();
  const refundInFlight = new Map<string, Promise<void>>();
  const additionInFlight = new Map<string, Promise<IndividualCheckoutResult>>();
  const additionRefundInFlight = new Map<string, Promise<void>>();

  function submitted(order: IndividualOrder) {
    const instant = now().getTime(); const minutes = (Date.parse(order.quote.slotStartsAt) - instant) / 60_000;
    const timeout = order.cart.slotId === null || minutes <= 30 ? 5 : minutes <= 90 ? 10 : 15;
    order.status = "awaiting_acceptance"; order.submittedAt = new Date(instant).toISOString();
    order.acceptanceDeadline = new Date(instant + timeout * 60_000).toISOString(); order.reservationExpiresAt = null;
  }
  function cancelOrder(state: State, order: IndividualOrder) {
    if (order.status === "cancelled") return;
    order.status = "cancelled"; release(order);
    if (order.settlement) { order.settlement.cashDueCents = 0; if (order.settlement.paidCents > 0) { order.payment = "refund_pending"; order.refundAttempt = Math.max(1, order.refundAttempt); } }
    if (order.simulatedCard && order.payment === "paid" && !order.providerIntentId) {
      order.payment = "refunded";
      order.refundAttempt = 1;
    }
    if (order.method === "card" && order.payment === "paid" && order.providerIntentId) { order.payment = "refund_pending"; order.refundAttempt = Math.max(1, order.refundAttempt); }
    for (const addition of order.additions ?? []) {
      if (addition.method === "card" && addition.payment === "paid") { addition.payment = "refund_pending"; addition.refundAttempt = Math.max(1, addition.refundAttempt); }
    }
    changed(order);
  }
  function deadlineExpired(order: IndividualOrder) {
    return order.status === "awaiting_acceptance" && order.acceptanceDeadline !== null && Date.parse(order.acceptanceDeadline) <= now().getTime();
  }

  function unresolvedAddition(addition: IndividualAddition) {
    return !addition.applied && ["processing", "requires_action"].includes(addition.payment);
  }

  function getAddition(order: IndividualOrder, additionId: string): IndividualAddition {
    const addition = order.additions?.find(item => item.id === additionId);
    if (!addition) fail("not_found", "Aggiunta non trovata.");
    return addition;
  }
  function mergeAddition(state: State, order: IndividualOrder, addition: IndividualAddition) {
    if (addition.applied) return;
    order.cart.lines.push(...copy(addition.lines)); order.quote = copy(addition.quote);
    const base = reservations(state)[order.id] ?? { slotId: fulfillmentWindow(order).slotId, ingredients: {} };
    for (const [ingredientId, quantity] of Object.entries(reservations(state)[addition.id]?.ingredients ?? {})) {
      base.ingredients[ingredientId] = addQuantity(base.ingredients[ingredientId] ?? 0, quantity);
    }
    reservations(state)[order.id] = base;
    if (order.settlement) { if (addition.method === "cash") order.settlement.cashDueCents += addition.deltaCents; else order.settlement.paidCents += addition.deltaCents; }
    addition.applied = true; addition.reservationReleased = true; addition.reservationExpiresAt = null;
  }

  async function refundAddition(orderId: string, additionId: string): Promise<void> {
    const existing = additionRefundInFlight.get(additionId); if (existing) return existing;
    const task = (async () => {
      const original = await transact(state => copy(getAddition(getOrder(state, orderId), additionId)), { kind: "order", operation: "refund", orderId, additionId });
      if (original.payment !== "refund_pending" || !original.providerIntentId) return;
      let remote: ProviderRefund;
      try {
        remote = original.refundId ? await options.payments.readRefund(original.refundId)
          : await options.payments.refund({ intentId: original.providerIntentId, key: `refund-addition:${original.id}:${original.refundAttempt}` });
      } catch (error) {
        options.diagnostics?.report(error, { operation: "addition_refund", orderId, additionId, provider: "stripe", code: "refund_failed", category: record(error) && error.definitive === true ? "operational" : "dependency" });
        if (!original.refundId && record(error) && error.definitive === true) {
          await transact(state => {
            const order = getOrder(state, orderId); const addition = getAddition(order, additionId);
            if (addition.payment === "refund_pending" && addition.refundAttempt === original.refundAttempt && addition.refundId === null) {
              addition.payment = "refund_failed"; changed(order);
            }
          }, { kind: "order", operation: "refund", orderId, additionId });
        }
        return;
      }
      await transact(state => {
        const order = getOrder(state, orderId); const addition = getAddition(order, additionId);
        if (addition.payment !== "refund_pending" || addition.refundAttempt !== original.refundAttempt) return;
        const status = remote.status === "succeeded" ? "refunded" : remote.status === "failed" ? "refund_failed" : "refund_pending";
        if (addition.refundId !== remote.id || addition.payment !== status) { addition.refundId = remote.id; addition.payment = status; changed(order); }
      }, { kind: "order", operation: "refund", orderId, additionId });
      if (remote.status === "failed") options.diagnostics?.report(new Error(), { operation: "addition_refund", orderId, additionId, provider: "stripe", code: "refund_failed", category: "operational" });
    })();
    additionRefundInFlight.set(additionId, task);
    try { await task; } finally { if (additionRefundInFlight.get(additionId) === task) additionRefundInFlight.delete(additionId); }
  }

  async function additionPayment(orderId: string, additionId: string, forceRead = false): Promise<IndividualCheckoutResult> {
    const existing = additionInFlight.get(additionId); if (existing) return existing;
    const task = (async () => {
      const original = await transact(state => {
        const order = getOrder(state, orderId); const addition = getAddition(order, additionId);
        return { order: copy(order), addition: copy(addition), cancellationConfirmed: providerCancellationConfirmed(state, addition.providerIntentId) };
      }, { kind: "order", operation: "reconcile", orderId, additionId });
      const addition = original.addition;
      if (addition.payment === "refund_pending") {
        await refundAddition(orderId, additionId); return { order: await transact(state => copy(getOrder(state, orderId)), { kind: "order", operation: "reconcile", orderId, additionId }) };
      }
      if (addition.method === "cash" || ["refunded", "refund_failed"].includes(addition.payment)
        || (addition.payment === "failed" && (!addition.providerIntentId || original.cancellationConfirmed && !forceRead))
        || (addition.applied && original.order.status !== "cancelled")) return { order: original.order };
      const handleProviderFailure = async (error: unknown): Promise<IndividualCheckoutResult> => {
        options.diagnostics?.report(error, { operation: "addition_payment", orderId, additionId, storeId: original.order.storeId, provider: "stripe", code: record(error) && error.definitive === true ? "payment_declined" : "payment_uncertain", category: record(error) && error.definitive === true ? "expected" : "dependency" });
        if (!addition.providerIntentId && record(error) && error.definitive === true) {
          await transact(state => {
            const order = getOrder(state, orderId); const current = getAddition(order, additionId);
            if (!current.providerIntentId && unresolvedAddition(current)) { current.payment = "failed"; current.reservationReleased = true; current.reservationExpiresAt = null; changed(order); }
          }, { kind: "order", operation: "reconcile", orderId, additionId });
        }
        return { order: await transact(state => copy(getOrder(state, orderId)), { kind: "order", operation: "reconcile", orderId, additionId }) };
      };
      let remote: ProviderPayment;
      try {
        remote = addition.providerIntentId ? await options.payments.read(addition.providerIntentId)
          : await options.payments.create({ orderId: original.order.id, totalCents: addition.deltaCents, key: `addition:${addition.id}`, reservedAt: addition.createdAt, ...(addition.stripeAccount ? { stripeAccount: addition.stripeAccount } : {}) });
      } catch (error) { return handleProviderFailure(error); }
      if ((original.order.status === "cancelled" || (addition.reservationExpiresAt && Date.parse(addition.reservationExpiresAt) <= now().getTime())) && ["processing", "requires_action"].includes(remote.status)) {
        if (forceRead && original.cancellationConfirmed) {
          const observed = remote;
          await transact(state => {
            const current = getAddition(getOrder(state, orderId), additionId);
            if (current.providerIntentId !== observed.id) fail("service_unavailable", "Tentativo aggiunta incoerente.");
            observeProviderCancellation(state, observed);
          }, { kind: "order", operation: "reconcile", orderId, additionId });
        }
        try { remote = await options.payments.cancel(remote.id); }
        catch (error) { return handleProviderFailure(error); }
      }
      const result = await transact(state => {
        const order = getOrder(state, orderId); const current = getAddition(order, additionId); const before = JSON.stringify(order);
        if (current.providerIntentId && current.providerIntentId !== remote.id) fail("service_unavailable", "Tentativo aggiunta incoerente.");
        current.providerIntentId = remote.id;
        observeProviderCancellation(state, remote);
        if (deadlineExpired(order)) cancelOrder(state, order);
        if (remote.status === "paid") {
          if (order.status === "cancelled") {
            if (!["refund_pending", "refunded", "refund_failed"].includes(current.payment)) { current.payment = "refund_pending"; current.refundAttempt = Math.max(1, current.refundAttempt); }
            current.reservationReleased = true; current.reservationExpiresAt = null;
          } else if (!current.applied && !["refund_pending", "refunded", "refund_failed"].includes(current.payment)) {
            current.payment = "paid"; mergeAddition(state, order, current);
          }
        } else if (!current.applied && !["refund_pending", "refunded", "refund_failed"].includes(current.payment)) {
          if (remote.status === "failed" || remote.status === "cancelled") {
            current.payment = "failed"; current.reservationReleased = true; current.reservationExpiresAt = null;
          } else current.payment = remote.status;
        }
        if (JSON.stringify(order) !== before) changed(order);
        return { order: copy(order), ...(current.payment === "requires_action" && order.status !== "cancelled" && remote.clientSecret ? { clientSecret: remote.clientSecret, ...(remote.stripeAccount ? { stripeAccount: remote.stripeAccount } : {}), ...(remote.authenticationRequired ? { authenticationRequired: true } : {}) } : {}) };
      }, { kind: "order", operation: "reconcile", orderId, additionId });
      if (result.order.payment === "refund_pending") await refundOrder(orderId);
      await refundAddition(orderId, additionId);
      return { ...result, order: await transact(state => copy(getOrder(state, orderId)), { kind: "order", operation: "reconcile", orderId, additionId }) };
    })();
    additionInFlight.set(additionId, task);
    try { return await task; } finally { if (additionInFlight.get(additionId) === task) additionInFlight.delete(additionId); }
  }

  async function settleAdditions(orderId: string, forceRead = false): Promise<IndividualCheckoutResult> {
    const additionIds = await transact(state => {
      const order = getOrder(state, orderId);
      return (order.additions ?? []).filter(addition => unresolvedAddition(addition) || addition.payment === "refund_pending"
        || (order.status === "cancelled" && failedPaymentNeedsReconciliation(state, addition, forceRead))).map(addition => addition.id);
    }, { kind: "order", operation: "reconcile", orderId });
    let pendingPayment: Pick<IndividualCheckoutResult, "clientSecret" | "stripeAccount" | "authenticationRequired"> | undefined;
    for (const additionId of additionIds) {
      const { clientSecret, stripeAccount, authenticationRequired } = await additionPayment(orderId, additionId, forceRead);
      if (clientSecret && !pendingPayment) pendingPayment = { clientSecret, ...(stripeAccount ? { stripeAccount } : {}), ...(authenticationRequired ? { authenticationRequired: true } : {}) };
    }
    const settled = await transact(state => copy(getOrder(state, orderId)), { kind: "order", operation: "reconcile", orderId });
    if (settled.settlement && settled.status === "cancelled") await groupCallbacks.refundOrder?.(orderId);
    return { order: await transact(state => copy(getOrder(state, orderId)), { kind: "order", operation: "reconcile", orderId }), ...pendingPayment };
  }

  async function applyPayment(orderId: string, payment: ProviderPayment): Promise<IndividualCheckoutResult> {
    return transact(state => {
      const order = getOrder(state, orderId); const before = JSON.stringify(order);
      if (order.providerIntentId && order.providerIntentId !== payment.id) fail("service_unavailable", "Tentativo pagamento incoerente.");
      order.providerIntentId = payment.id;
      observeProviderCancellation(state, payment);
      if (payment.status === "paid") {
        if (order.status === "cancelled") {
          if (!["refund_pending", "refunded", "refund_failed"].includes(order.payment)) {
            order.payment = "refund_pending"; order.refundAttempt = Math.max(1, order.refundAttempt);
          }
        } else if (order.status === "pending_payment") { order.payment = "paid"; if (order.settlement) order.settlement.paidCents = order.quote.totalCents; submitted(order); }
      } else if (order.status === "pending_payment") {
        if (payment.status === "failed" || payment.status === "cancelled") {
          order.payment = "failed"; order.status = "cancelled"; if (order.settlement) restorePrepaid(state, order); release(order);
        } else { order.payment = payment.status; }
      }
      if (JSON.stringify(order) !== before) changed(order);
      return { order: copy(order), ...(order.status === "pending_payment" && order.payment === "requires_action" && payment.clientSecret ? { clientSecret: payment.clientSecret, ...(payment.stripeAccount ? { stripeAccount: payment.stripeAccount } : {}), ...(payment.authenticationRequired ? { authenticationRequired: true } : {}) } : {}) };
    }, { kind: "order", operation: "reconcile", orderId, providerIds: [payment.id] });
  }

  async function refundOrder(orderId: string): Promise<void> {
    const existing = refundInFlight.get(orderId); if (existing) return existing;
    const task = (async () => {
      const original = await transact(state => copy(getOrder(state, orderId)), { kind: "order", operation: "refund", orderId });
      if (original.settlement) { await groupCallbacks.refundOrder?.(orderId); return; }
      if (original.payment !== "refund_pending" || !original.providerIntentId) return;
      let result: ProviderRefund;
      try {
        result = original.refundId ? await options.payments.readRefund(original.refundId)
          : await options.payments.refund({ intentId: original.providerIntentId, key: `refund:${original.id}:${original.refundAttempt}` });
      } catch (error) {
        options.diagnostics?.report(error, { operation: "refund", orderId, storeId: original.storeId, provider: "stripe", code: "refund_failed", category: record(error) && error.definitive === true ? "operational" : "dependency" });
        if (!original.refundId && record(error) && error.definitive === true) {
          await transact(state => {
            const order = getOrder(state, orderId);
            if (order.payment === "refund_pending" && order.refundAttempt === original.refundAttempt && order.refundId === null) {
              order.payment = "refund_failed"; changed(order);
            }
          }, { kind: "order", operation: "refund", orderId });
        }
        return;
      }
      await transact(state => {
        const order = getOrder(state, orderId);
        if (order.payment !== "refund_pending" || order.refundAttempt !== original.refundAttempt) return;
        const payment = result.status === "succeeded" ? "refunded" : result.status === "failed" ? "refund_failed" : "refund_pending";
        if (order.refundId !== result.id || order.payment !== payment) { order.refundId = result.id; order.payment = payment; changed(order); }
      }, { kind: "order", operation: "refund", orderId });
      if (result.status === "failed") options.diagnostics?.report(new Error(), { operation: "refund", orderId, provider: "stripe", code: "refund_failed", category: "operational" });
    })();
    refundInFlight.set(orderId, task);
    try { await task; } finally { if (refundInFlight.get(orderId) === task) refundInFlight.delete(orderId); }
  }

  async function paymentOrder(orderId: string, forceRead = false): Promise<IndividualCheckoutResult> {
    const existing = inFlight.get(orderId); if (existing) return existing;
    const task = (async () => {
      const snapshot = await transact(state => {
        const order = getOrder(state, orderId);
        return { order: copy(order), cancellationConfirmed: providerCancellationConfirmed(state, order.providerIntentId) };
      }, { kind: "order", operation: "reconcile", orderId });
      const original = snapshot.order;
      if (original.simulatedCard || original.method === "cash" || (original.payment === "paid" && !original.providerIntentId) || ((original.settlement?.remainingCents ?? original.quote.totalCents) === 0 && !original.providerIntentId) || ["refunded", "refund_failed"].includes(original.payment)) return { order: original };
      if (original.payment === "failed" && snapshot.cancellationConfirmed && !forceRead) return { order: original };
      if (original.payment === "refund_pending") {
        await refundOrder(orderId); return { order: await transact(state => copy(getOrder(state, orderId)), { kind: "order", operation: "reconcile", orderId }) };
      }
      let remote: ProviderPayment;
      try {
        remote = original.providerIntentId ? await options.payments.read(original.providerIntentId)
          : await options.payments.create({ orderId: original.id, totalCents: original.settlement?.remainingCents ?? original.quote.totalCents, key: `payment:${original.id}`, ...(original.wallet ? { wallet: original.wallet } : {}), reservedAt: original.createdAt, ...(original.stripeAccount ? { stripeAccount: original.stripeAccount } : {}) });
      } catch (error) {
        options.diagnostics?.report(error, { operation: "payment", orderId, storeId: original.storeId, provider: "stripe", code: record(error) && error.definitive === true ? "payment_declined" : "payment_uncertain", category: record(error) && error.definitive === true ? "expected" : "dependency" });
        if (!original.providerIntentId && record(error) && error.definitive === true) {
          return transact(state => {
            const order = getOrder(state, orderId);
            if (order.status === "pending_payment" && order.providerIntentId === null) {
              order.status = "cancelled"; order.payment = "failed"; if (order.settlement) restorePrepaid(state, order); release(order); changed(order);
            }
            return { order: copy(order) };
          }, { kind: "order", operation: "reconcile", orderId });
        }
        return { order: original };
      }
      const result = await applyPayment(orderId, remote);
      if (result.order.payment === "refund_pending") {
        await refundOrder(orderId); return { order: await transact(state => copy(getOrder(state, orderId)), { kind: "order", operation: "reconcile", orderId }) };
      }
      return result;
    })();
    inFlight.set(orderId, task);
    try { return await task; } finally { if (inFlight.get(orderId) === task) inFlight.delete(orderId); }
  }

  async function expireOrder(orderId: string): Promise<void> {
    const original = await transact(state => {
      const order = getOrder(state, orderId);
      if (deadlineExpired(order)) cancelOrder(state, order);
      return copy(order);
    }, { kind: "order", operation: "reconcile", orderId });
    if (original.payment === "refund_pending") await refundOrder(orderId);
    if (original.status === "pending_payment" && original.reservationExpiresAt && Date.parse(original.reservationExpiresAt) <= now().getTime()) {
      // Never release a reservation while the provider can still settle the charge.
      const reconciled = await paymentOrder(orderId);
      if (reconciled.order.status !== "pending_payment" || !reconciled.order.providerIntentId) return;
      try {
        const remote = await options.payments.cancel(reconciled.order.providerIntentId);
        const result = await applyPayment(orderId, remote);
        if (result.order.payment === "refund_pending") await refundOrder(orderId);
      } catch (error) {
        options.diagnostics?.report(error, { operation: "cancel_payment", orderId, provider: "stripe", code: "payment_uncertain", category: "dependency" });
        // Keep reservation and recover on the next tick.
      }
    }
  }

  async function paymentAvailability(store: IndividualStore) {
    if (store.acceptingCards && store.checkoutCard && await options.payments.acceptsSatispay?.(store.checkoutCard)) store.acceptsSatispay = true;
    return store;
  }

  return {
    submitted, deadlineExpired, cancelOrder, unresolvedAddition, mergeAddition,
    expireOrder, paymentOrder, refundOrder, additionPayment, refundAddition, settleAdditions, paymentAvailability
  };
}
