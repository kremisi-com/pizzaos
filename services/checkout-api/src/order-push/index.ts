import type { DeliveryOrderingState } from "../delivery/delivery-service";
import { createHash, ECDH, randomUUID } from "node:crypto";
import type { IndividualActor, IndividualOrder, OrderPushConfiguration, PushSubscriptionData } from "@pizzaos/domain";
import type { OrderingRepository, OrderingState } from "../ordering-contract";
import type { JobOutcome } from "../jobs/contract";
import type { Diagnostics } from "../diagnostics";
import { OrderingError } from "../ordering-service";
import type { OrderPushPayload } from "./payload";
import type { OrderPushSubscription, OrderPushState } from "./contract";
import { selectionAt } from "../ordering-scope";
export type { OrderPushPayload } from "./payload";
export type { OrderPushState, OrderPushSubscription, OrderPushMessage } from "./contract";

export interface PushContext { rider?: boolean; actor: IndividualActor | null; origin: string; sessionId: string; }
export interface PushConfiguration { publicKey: string; privateKey: string; subject: string; }
export interface OrderPushSender { send(subscription: PushSubscriptionData, payload: OrderPushPayload): Promise<void>; }
export interface OrderPushOptions {
  repository: OrderingRepository; configuration: PushConfiguration | null; sender: OrderPushSender;
  isSessionActive(sessionId: string, customerId: string): Promise<boolean>; now?: () => Date; diagnostics?: Diagnostics;
}
const titles: Partial<Record<IndividualOrder["status"], string>> = {
  accepted: "Ordine accettato", preparing: "Ordine in preparazione", ready: "Ordine pronto al ritiro",
  out_for_delivery: "Ordine in consegna", completed: "Ordine completato", cancelled: "Ordine annullato",
  awaiting_customer: "La pizzeria attende una risposta"
};
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const pushData = (state: OrderingState): OrderPushState => state.orderPush ??= { subscriptions: [], messages: [] };

/** Conservative provider allowlist prevents subscriptions from turning dispatch into an SSRF proxy. */
export function validatePushSubscription(value: PushSubscriptionData): void {
  const invalid = () => { throw new OrderingError("invalid_input", "Iscrizione notifiche non valida."); };
  if (!value || typeof value.endpoint !== "string" || value.endpoint.length > 4096 || !value.keys) return invalid();
  let url: URL;
  try { url = new URL(value.endpoint); } catch { return invalid(); }
  const allowed = ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"].includes(url.hostname)
    || /^(?:[a-z0-9-]+\.)*notify\.windows\.com$/.test(url.hostname);
  if (!allowed || url.protocol !== "https:" || url.port || url.username || url.password || url.hash) return invalid();
  const decode = (input: unknown, length: number) => typeof input === "string" && /^[A-Za-z0-9_-]+$/.test(input)
    && Buffer.from(input, "base64url").length === length && Buffer.from(input, "base64url").toString("base64url") === input;
  if (!decode(value.keys.p256dh, 65) || Buffer.from(value.keys.p256dh, "base64url")[0] !== 4 || !decode(value.keys.auth, 16)) invalid();
  try { ECDH.convertKey(Buffer.from(value.keys.p256dh, "base64url"), "prime256v1"); } catch { invalid(); }
}
function authorize(context: PushContext): IndividualActor {
  if (!context.actor || !context.sessionId) throw new OrderingError("unauthorized", "Accedi per attivare le notifiche.");
  let url: URL;
  try { url = new URL(context.origin); } catch { throw new OrderingError("forbidden", "Origine non consentita."); }
  if (url.origin !== context.origin || (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) {
    throw new OrderingError("forbidden", "Origine non consentita.");
  }
  return context.actor;
}
function storeExists(state: OrderingState, storeId: string): void {
  if (typeof storeId !== "string" || !storeId || storeId.length > 200) throw new OrderingError("invalid_input", "Sede non valida.");
  if (!Object.hasOwn(state.stores, storeId)) throw new OrderingError("not_found", "Sede non trovata.");
}
function journal(state: OrderingState, before: Map<string, IndividualOrder>, subscribers: OrderPushSubscription[], date: string): void {
  for (const order of Object.values(state.orders)) {
    if (order.operator || order.simulatedCard) continue;
    const old = before.get(order.id);
    if (!old || !order.submittedAt) continue;
    const events: { key: string; title: string }[] = [];
    const title = titles[order.status];
    if (old.status !== order.status && title && !(order.status === "ready" && order.cart.mode !== "pickup")
      && !(order.status === "out_for_delivery" && order.cart.mode !== "delivery")) events.push({ key: `status:${order.revision}:${order.status}`, title });
    const refund = (current: { payment: string; providerIntentId: string | null; refundAttempt: number }, previous: { payment: string; refundAttempt: number } | undefined, amount: number, scope: string) => {
      if (!previous || !current.providerIntentId || amount <= 0 || current.refundAttempt < 1 || (previous.payment === current.payment && previous.refundAttempt === current.refundAttempt)) return;
      if (current.payment === "refunded" || current.payment === "refund_failed") events.push({ key: `refund:${scope}:${current.refundAttempt}:${current.payment}`, title: current.payment === "refunded" ? "Rimborso completato" : "Rimborso da verificare" });
    };
    if (!order.settlement) refund(order, old, order.quote.totalCents, "base");
    else if (old.settlement) {
      if (order.settlement.refundedCents > old.settlement.refundedCents) events.push({ key: `settlement:${order.revision}:${order.settlement.refundedCents}:refunded`, title: "Rimborso completato" });
      if (order.settlement.refundFailedCents > old.settlement.refundFailedCents) events.push({ key: `settlement:${order.revision}:${order.settlement.refundFailedCents}:failed`, title: "Rimborso da verificare" });
    }
    for (const addition of order.settlement ? [] : order.additions ?? []) refund(addition, old.additions?.find(item => item.id === addition.id), addition.deltaCents, addition.id);
    for (const subscriber of subscribers) {
      if (subscriber.marketing || subscriber.riderId || !subscriber.active || subscriber.customerId !== order.customerId || subscriber.storeId !== order.storeId) continue;
      // Logout/unsubscribe in the same mutation must win over events recorded earlier in that mutation.
      if (!state.orderPush?.subscriptions.some(item => item.id === subscriber.id && item.active)) continue;
      for (const event of events) {
        const key = JSON.stringify([subscriber.id, order.id, event.key]); const data = pushData(state);
        if (data.messages.some(item => item.key === key)) continue;
        const id = digest(key);
        data.messages.push({ id, key, subscriptionId: subscriber.id, orderId: order.id,
          payload: { title: event.title, body: "Apri PizzaOS per seguire il tuo ordine.", orderId: order.id, tag: `order-push-${id}` },
          status: "pending", attempts: 0, createdAt: date, nextAttemptAt: null, claim: null, leaseUntil: null, lastError: null });
      }
    }
  }
}
/** Journals only newly observed canonical transitions inside the repository's original transaction. */
export function withOrderPush(repository: OrderingRepository, now: () => Date = () => new Date()): OrderingRepository {
  return { read: repository.read?.bind(repository), transact: (work, selection) => repository.transact(async (state, context) => {
    const before = new Map(Object.values(state.orders).map(order => [order.id, structuredClone(order)]));
    const previous = structuredClone((state as DeliveryOrderingState).delivery?.assignments ?? {});
    const subscribers = structuredClone(state.orderPush?.subscriptions ?? []);
    const result = await work(state, context);
    const date = now().toISOString();
    journal(state, before, subscribers, date);
    const delivery = (state as DeliveryOrderingState).delivery;
    for (const assignment of Object.values(delivery?.assignments ?? {})) {
      const order = state.orders[assignment.orderId];
      const old = previous[assignment.orderId];
      if (!order || order.simulatedCard || order.status !== "ready" || old?.riderId === assignment.riderId && old.assignedAt === assignment.assignedAt) continue;
      for (const sub of subscribers) {
        if (!sub.active || sub.riderId !== assignment.riderId || sub.storeId !== order.storeId) continue;
        const key = JSON.stringify([sub.id, order.id, assignment.riderId, order.revision, assignment.assignedAt]);
        const id = digest(key);
        const data = pushData(state);
        if (data.messages.some(message => message.id === id)) continue;
        data.messages.push({ id, key, orderId: order.id, subscriptionId: sub.id, assignmentVersion: assignment.assignedAt, subscriptionGeneration: sub.generation,
          payload: { title: "Nuova consegna assegnata", body: "", orderId: "", tag: "rider-" + id },
          status: "pending", attempts: 0, createdAt: date, nextAttemptAt: null, claim: null, leaseUntil: null, lastError: null });
      }
    }
    return result;
  }, selection) };
}
export function createOrderPushService(options: OrderPushOptions) {
  const { repository } = options; const now = options.now ?? (() => new Date());
  function nextMessage(state: OrderingState, subscriptionId: string) {
    return state.orderPush?.messages.find(item => item.subscriptionId === subscriptionId && item.status === "pending");
  }
  function membership(state: DeliveryOrderingState, context: PushContext, storeId: string) {
    if (!context.rider) return undefined;
    const rider = Object.values(state.delivery?.riders ?? {}).find(item => item.active && item.storeId === storeId &&
      item.email.trim().toLowerCase() === context.actor?.email.trim().toLowerCase());
    if (!rider) throw new OrderingError("forbidden", "Rider non abilitato.");
    return rider.id;
  }
  async function active(context: PushContext) {
    const actor = authorize(context);
    if (!await options.isSessionActive(context.sessionId, actor.id)) throw new OrderingError("unauthorized", "Accedi per attivare le notifiche.");
    return actor;
  }
  return {
    async configuration(context: PushContext, storeId: string, endpoint?: string, marketing = false): Promise<OrderPushConfiguration> {
      const actor = await active(context);
      return repository.transact(state => {
        storeExists(state, storeId);
        const riderId = membership(state, context, storeId);
        return { enabled: !!options.configuration, publicKey: options.configuration?.publicKey ?? null,
          subscribed: !!endpoint && !!options.configuration && !!state.orderPush?.subscriptions.some(item => !!item.marketing === marketing && item.riderId === riderId && item.active && item.customerId === actor.id && item.sessionId === context.sessionId
            && item.origin === context.origin && item.storeId === storeId && item.subscription.endpoint === endpoint) };
      }, selectionAt({ kind: "push", operation: "configuration", storeId, customerId: actor.id, actorId: actor.id, actorEmail: actor.email, sessionId: context.sessionId, origin: context.origin, endpointHash: endpoint ? digest(endpoint) : undefined }, now));
    },
    async subscribe(context: PushContext, storeId: string, subscription: PushSubscriptionData, marketing = false): Promise<{ id: string }> {
      const actor = await active(context); validatePushSubscription(subscription);
      if (!options.configuration) throw new OrderingError("service_unavailable", "Notifiche temporaneamente non disponibili.");
      // Check old session outside the ordering lock; authorization is checked again by the sender before every delivery.
      const conflicts = await repository.transact(state => (state.orderPush?.subscriptions ?? []).filter(item => item.active && item.subscription.endpoint === subscription.endpoint && item.customerId !== actor.id), selectionAt({ kind: "push", operation: "subscribe", storeId, customerId: actor.id, actorId: actor.id, actorEmail: actor.email, sessionId: context.sessionId, origin: context.origin, endpointHash: digest(subscription.endpoint) }, now));
      for (const conflict of conflicts) if (await options.isSessionActive(conflict.sessionId, conflict.customerId)) throw new OrderingError("forbidden", "Questo dispositivo è già collegato a un altro account.");
      return repository.transact(state => {
        storeExists(state, storeId); const data = pushData(state);
        const riderId = membership(state, context, storeId);
        for (const conflict of data.subscriptions.filter(item => item.active && item.subscription.endpoint === subscription.endpoint && item.customerId !== actor.id)) {
          if (!conflicts.some(item => item.id === conflict.id && item.sessionId === conflict.sessionId)) throw new OrderingError("forbidden", "Questo dispositivo è già collegato a un altro account.");
          conflict.active = false;
        }
        const found = data.subscriptions.find(item => !!item.marketing === marketing && item.riderId === riderId && item.customerId === actor.id && item.origin === context.origin && item.storeId === storeId && item.subscription.endpoint === subscription.endpoint);
        if (found) {
          if (!found.active || found.sessionId !== context.sessionId) for (const message of data.messages) if (message.subscriptionId === found.id && message.status === "pending") message.status = "skipped";
          if (riderId && (!found.active || found.sessionId !== context.sessionId)) found.generation = randomUUID();
          found.active = true; found.sessionId = context.sessionId; found.subscription = structuredClone(subscription); return { id: found.id }; }
        const id = randomUUID();
        data.subscriptions.push({ id, ...(marketing ? { marketing: true as const } : {}), ...(riderId ? { riderId, generation: randomUUID() } : {}), customerId: actor.id, storeId, origin: context.origin, sessionId: context.sessionId, subscription: structuredClone(subscription), active: true, createdAt: now().toISOString() });
        return { id };
      }, selectionAt({ kind: "push", operation: "subscribe", storeId, customerId: actor.id, actorId: actor.id, actorEmail: actor.email, sessionId: context.sessionId, origin: context.origin, endpointHash: digest(subscription.endpoint) }, now));
    },
    async unsubscribe(context: PushContext, storeId: string, endpoint: string, marketing = false): Promise<void> {
      const actor = await active(context);
      await repository.transact(state => {
        storeExists(state, storeId);
        for (const item of state.orderPush?.subscriptions ?? []) if (!!item.marketing === marketing && item.customerId === actor.id && item.sessionId === context.sessionId && item.origin === context.origin && item.storeId === storeId && item.subscription.endpoint === endpoint) item.active = false;
        for (const message of state.orderPush?.messages ?? []) if (message.status === "pending" && !state.orderPush?.subscriptions.some(item => item.id === message.subscriptionId && item.active)) message.status = "skipped";
      }, selectionAt({ kind: "push", operation: "unsubscribe", storeId, customerId: actor.id, actorId: actor.id, actorEmail: actor.email, sessionId: context.sessionId, origin: context.origin, endpointHash: digest(endpoint) }, now));
    },
    async deactivateSession(sessionId: string): Promise<void> {
      await repository.transact(state => {
        const subscriptions = state.orderPush?.subscriptions ?? [];
        for (const item of subscriptions) if (item.sessionId === sessionId) item.active = false;
        for (const message of state.orderPush?.messages ?? []) if (message.status === "pending" && subscriptions.some(item => item.id === message.subscriptionId && item.sessionId === sessionId)) message.status = "skipped";
      }, selectionAt({ kind: "push", operation: "deactivate-session", sessionId }, now));
    },
    async dispatchFor(subscriptionId: string): Promise<JobOutcome> {
      const claimed = await repository.transact(state => {
        const message = nextMessage(state, subscriptionId);
        if (!message) return null;
        const subscription = state.orderPush?.subscriptions.find(item => item.id === subscriptionId);
        if (!subscription?.active) { for (const item of state.orderPush?.messages ?? []) if (item.subscriptionId === subscriptionId && item.status === "pending") item.status = "skipped"; return null; }
        const instant = now().getTime(); const due = Math.max(Date.parse(message.nextAttemptAt ?? "") || 0, Date.parse(message.leaseUntil ?? "") || 0);
        if (due > instant) return { wait: new Date(due).toISOString() };
        if (!options.configuration) return { blocked: true };
        message.claim = randomUUID(); message.leaseUntil = new Date(instant + 60_000).toISOString(); message.attempts++;
        return { message: structuredClone(message), subscription: structuredClone(subscription) };
      }, selectionAt({ kind: "push", operation: "claim", subscriptionId }, now));
      if (!claimed) return { status: "done" };
      if ("wait" in claimed && claimed.wait) return { status: "wait", nextAttemptAt: claimed.wait };
      if (!("message" in claimed) || !claimed.message || !claimed.subscription) return { status: "blocked", code: "push_not_configured" };
      let result: "obsolete" | "sent" | "expired" | "inactive" | "retry" | "blocked" = "sent";
      let status = 0;
      let retryAfterMs = 0;
      try {
        if (!await options.isSessionActive(claimed.subscription.sessionId, claimed.subscription.customerId)) result = "inactive";
        else {
          const { subscription, message } = claimed;
          const recipient = subscription.riderId;
          const valid = !recipient || await repository.transact((state: DeliveryOrderingState) => {
            const assignment = state.delivery?.assignments?.[message.orderId];
            const current = state.orderPush?.subscriptions.find(item => item.id === subscription.id);
            return current?.active && current.sessionId === subscription.sessionId && current.generation === message.subscriptionGeneration &&
              current.riderId === subscription.riderId && state.orders[message.orderId]?.storeId === subscription.storeId &&
              state.orders[message.orderId]?.status === "ready" && assignment?.riderId === subscription.riderId &&
              assignment?.assignedAt === message.assignmentVersion && !!state.delivery?.riders?.[recipient]?.active;
          }, selectionAt({ kind: "delivery", operation: "assign", orderId: message.orderId,
            storeId: subscription.storeId, riderId: subscription.riderId }, now));
          if (valid) await options.sender.send(subscription.subscription, message.payload);
          else result = "obsolete";
        }
      } catch (error) {
        if (error && typeof error === "object" && "statusCode" in error && typeof error.statusCode === "number") status = error.statusCode;
        if (error && typeof error === "object" && "retryAfter" in error && typeof error.retryAfter === "string" && error.retryAfter.length <= 100) {
          const seconds = /^\d+$/.test(error.retryAfter) ? Number(error.retryAfter) * 1000 : Date.parse(error.retryAfter) - now().getTime();
          if (Number.isFinite(seconds)) retryAfterMs = Math.max(0, Math.min(900_000, seconds));
        }
        result = status === 404 || status === 410 ? "expired" : status >= 300 && status < 500 && status !== 429 ? "blocked" : "retry";
        options.diagnostics?.record("push_delivery_failed", { operation: "push_dispatch", orderId: claimed.message.orderId, attempts: claimed.message.attempts, provider: "web_push", code: result === "expired" ? "push_endpoint_expired" : "push_delivery_failed", category: "operational" });
      }
      return repository.transact(state => {
        const message = state.orderPush?.messages.find(item => item.id === claimed.message.id);
        if (!message || message.status !== "pending") return { status: "done" };
        if (message.claim !== claimed.message.claim) return { status: "wait", nextAttemptAt: message.leaseUntil ?? message.nextAttemptAt ?? now().toISOString() };
        const subscription = state.orderPush?.subscriptions.find(item => item.id === subscriptionId);
        message.claim = null; message.leaseUntil = null;
        const superseded = subscription?.sessionId !== claimed.subscription.sessionId ||
          subscription?.generation !== claimed.subscription.generation ||
          (subscription?.riderId && subscription.generation !== message.subscriptionGeneration);
        if (superseded) message.status = "skipped";
        else if (result === "expired" || result === "inactive") {
          if (subscription) subscription.active = false;
          for (const item of state.orderPush?.messages ?? []) if (item.subscriptionId === subscriptionId && item.status === "pending") item.status = "skipped";
        } else if (result === "obsolete") message.status = "skipped";
        else if (result === "sent") message.status = "sent";
        else if (result === "blocked" || message.attempts >= 10) { message.status = "blocked"; message.lastError = status ? `push_http_${status}` : "push_delivery_failed"; }
        else { message.lastError = status === 429 ? "push_rate_limited" : "push_delivery_failed"; message.nextAttemptAt = new Date(now().getTime() + Math.max(retryAfterMs, Math.min(900_000, 5000 * 2 ** Math.min(8, message.attempts - 1)))).toISOString(); }
        const next = nextMessage(state, subscriptionId);
        return next ? { status: "wait", nextAttemptAt: next.nextAttemptAt ?? now().toISOString() } : { status: "done" };
      }, selectionAt({ kind: "push", operation: "finalize", subscriptionId, messageId: claimed.message.id }, now));
    }
  };
}
export type OrderPushService = ReturnType<typeof createOrderPushService>;
