import { createHash, randomUUID } from "node:crypto";
import type { IndividualActor, IndividualOrder, OperationalEmailDelivery, OperationalEmailErrorCode, OperationalEmailEvent } from "@pizzaos/domain";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { OrderingRepository, OrderingServiceOptions, OrderingState } from "../ordering-contract";
import { OrderingError } from "../ordering-service";
import { createPromotionsOrderingServices } from "../promotions";
import { emailText, groupPaymentEmailText, type RefundSnapshot } from "./snapshot";
import { validFrom, validRecipient } from "./validation";
import { readOrdering } from "../ordering-read";
import type { OperationalEmailOptions, OperationalEmailService } from "./contract";
import type { JobOutcome } from "../jobs/contract";
import { orderingSelectionError } from "../ordering-selection";
import { selectionAt } from "../ordering-scope";
export type { OperationalEmailMessage, OperationalEmailSender, OperationalEmailOptions, OperationalEmailService } from "./contract";
export { createSmtpOperationalEmailSender, readOperationalEmailConfiguration, EmailNotSubmittedError } from "./smtp";
interface RecordEntry extends OperationalEmailDelivery {
  excludesOrderNotes?: true;
  storeId: string; key: string; sequence: number; subject: string; text: string; messageId: string;
  queuePosition?: number;
  claim: string | null; leaseUntil: string | null;
}
interface State extends OrderingState {
  operationalEmails?: { messages: RecordEntry[]; revisions: Record<string, number>; sequence: number };
}
const titles: Record<OperationalEmailEvent, string> = {
  received: "Ordine ricevuto", accepted: "Ordine accettato", ready: "Ordine pronto", out_for_delivery: "Ordine in consegna",
  cancelled: "Ordine annullato", refund_succeeded: "Rimborso completato", refund_failed: "Rimborso da verificare", share_paid: "Quota pagata", rescheduled: "Orario ordine aggiornato"
};
const errorMessages: Record<OperationalEmailErrorCode, string> = {
  smtp_unavailable: "Invio email temporaneamente non disponibile. Verrà riprovato automaticamente.",
  not_configured: "Invio email non configurato. Contatta il responsabile della configurazione.",
  recipient_not_allowed: "Il destinatario non è autorizzato dalla configurazione email corrente."
};
function data(state: State) { return state.operationalEmails ??= { messages: [], revisions: {}, sequence: 0 }; }
function revision(state: State, storeId: string) { const values = data(state).revisions; return Object.hasOwn(values, storeId) ? values[storeId] : 0; }
function changed(state: State, record: RecordEntry, date: string) { record.updatedAt = date; data(state).revisions[record.storeId] = revision(state, record.storeId) + 1; }
export function emailRecipientHash(recipient: string): string { return createHash("sha256").update(recipient.trim().toLowerCase()).digest("hex"); }
function nextSequence(state: State, orderId: string, recipient: string): number {
  if (!state.__context) return ++data(state).sequence;
  const queueId = createHash("sha256").update(JSON.stringify([orderId, emailRecipientHash(recipient)])).digest("hex");
  const queue = state.__context.queues?.[`email:${queueId}`];
  if (!queue) throw orderingSelectionError();
  return queue.nextPosition++;
}
function enqueue(state: State, order: IndividualOrder, event: OperationalEmailEvent, scope: string, date: string, refund?: RefundSnapshot) {
  const outbox = data(state); const key = JSON.stringify([order.id, event, scope]);
  if (outbox.messages.some(record => record.key === key)) return;
  const hash = createHash("sha256").update(key).digest("hex");
  const sequence = nextSequence(state, order.id, order.contact.email);
  const record: RecordEntry = { id: `email-${hash}`, key, storeId: order.storeId, orderId: order.id, event,
    recipient: order.contact.email.trim().toLowerCase(), subject: `${titles[event]} · ${order.id}`, excludesOrderNotes: true, text: emailText(order, titles[event], date, state.stores[order.storeId].timeZone ?? "Europe/Rome", refund), messageId: `<${hash}@pizzaos.invalid>`,
    sequence, ...(state.__context ? { queuePosition: sequence } : {}), status: "pending", attempts: 0, createdAt: date, updatedAt: date, sentAt: null, nextAttemptAt: null, lastError: null, claim: null, leaseUntil: null };
  outbox.messages.push(record); changed(state, record, date);
}
function journal(state: State, previous: Map<string, IndividualOrder>, date: string) {
  for (const notification of state.groupPaymentNotifications ?? []) {
    const event = notification.status === "paid" ? "share_paid" : notification.status === "refunded" ? "refund_succeeded" : "refund_failed";
    const outbox = data(state);
    const key = JSON.stringify(["group", notification.id, event, notification.attempt]);
    if (outbox.messages.some(record => record.key === key)) continue;
    const hash = createHash("sha256").update(key).digest("hex");
    const sequence = nextSequence(state, notification.groupId, notification.payer.email);
    const record: RecordEntry = { id: `email-${hash}`, key, storeId: notification.storeId, orderId: notification.groupId, event,
      recipient: notification.payer.email.trim().toLowerCase(), subject: `${titles[event]} · ${notification.groupId}`,
      excludesOrderNotes: true, text: groupPaymentEmailText(notification, titles[event], state.stores[notification.storeId].timeZone ?? "Europe/Rome"), messageId: `<${hash}@pizzaos.invalid>`,
      sequence, ...(state.__context ? { queuePosition: sequence } : {}), status: "pending", attempts: 0, createdAt: date, updatedAt: date, sentAt: null, nextAttemptAt: null, lastError: null, claim: null, leaseUntil: null };
    outbox.messages.push(record); changed(state, record, date);
  }
  for (const order of Object.values(state.orders)) {
    if (order.operator || order.simulatedCard) continue;
    const old = previous.get(order.id);
    if (order.submittedAt && !old?.submittedAt) enqueue(state, order, "received", "", date);
    if (old?.status !== order.status) {
      if (order.status === "accepted") enqueue(state, order, "accepted", "", date);
      if (order.status === "ready" && order.cart.mode === "pickup") enqueue(state, order, "ready", "", date);
      if (order.status === "out_for_delivery" && order.cart.mode === "delivery") enqueue(state, order, "out_for_delivery", "", date);
      if (order.status === "cancelled") enqueue(state, order, "cancelled", "", date);
    }
    if (old && order.fulfillmentWindow && old.fulfillmentWindow?.slotId !== order.fulfillmentWindow.slotId) {
      enqueue(state, order, "rescheduled", String(order.revision), date);
    }
    const charge = (current: { payment: string; providerIntentId: string | null; refundAttempt: number }, before: { payment: string; refundAttempt: number } | undefined, amount: number, scope: string) => {
      if (!before || !current.providerIntentId || amount <= 0 || current.refundAttempt <= 0
        || (before.payment === current.payment && before.refundAttempt === current.refundAttempt)) return;
      if (current.payment === "refunded" || current.payment === "refund_failed") enqueue(state, order, current.payment === "refunded" ? "refund_succeeded" : "refund_failed", `${scope}:${current.refundAttempt}`, date, { amountCents: amount, scope: scope === "base" ? "Pagamento iniziale" : "Aggiunta" });
    };
    if (!order.settlement) charge(order, old, order.quote.totalCents - (order.additions ?? []).reduce((total, addition) => total + (addition.applied ? addition.deltaCents : 0), 0), "base");
    for (const addition of order.additions ?? []) charge(addition, old?.additions?.find(item => item.id === addition.id), addition.deltaCents, `addition:${addition.id}`);
  }
}
function bounded(value: number | undefined, fallback: number, max: number, name: string) {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value < 1 || value > max) throw new Error(`Configurazione email non valida: ${name}`);
  return value;
}
/** All consumers share an outbox decorator in the canonical transaction. */
export function createOperationalEmailServices(options: OrderingServiceOptions & { email: OperationalEmailOptions }) {
  const now = options.now ?? (() => new Date()); const email = options.email;
  const mode = email.mode ?? "test";
  if (mode !== "test" && mode !== "test_open" && mode !== "live") throw new Error("Configurazione email non valida: mode");
  if (email.environment !== undefined && email.environment !== "test" && email.environment !== "production") throw new Error("Configurazione email non valida: environment");
  if (mode === "live" && email.environment !== "production") throw new Error("Configurazione email non valida: environment");
  if (mode === "test_open" && email.environment !== "test") throw new Error("Configurazione email non valida: environment");
  const lease = bounded(email.leaseMs, 60_000, 3_600_000, "leaseMs");
  const base = bounded(email.retryBaseMs, 5000, 86_400_000, "retryBaseMs");
  const max = bounded(email.maxRetryMs, 900_000, 86_400_000, "maxRetryMs");
  const batch = bounded(email.batchSize, 10, 100, "batchSize");
  const decorated: OrderingRepository = { read: options.repository.read?.bind(options.repository), transact: (work, selection) => options.repository.transact(async (state, context) => {
    const previous = new Map(Object.values(state.orders).map(order => [order.id, structuredClone(order)]));
    const result = await work(state, context); journal(state, previous, now().toISOString()); return result;
  }, selection) };
  const services = createPromotionsOrderingServices({ ...options, repository: decorated });
  const repository = services.repository;
  const emails: OperationalEmailService = {
    list: (actor, storeId) => readOrdering(repository, (state: State) => {
      if (!actor) throw new OrderingError("unauthorized", "Accedi per continuare.");
      if (typeof storeId !== "string" || !storeId || storeId.length > 200 || ["__proto__", "constructor", "prototype"].includes(storeId)) throw new OrderingError("invalid_input", "Controlla la sede richiesta.");
      if (!Object.hasOwn(state.stores, storeId)) throw new OrderingError("not_found", "Sede non trovata.");
      const normalized = actor.email.trim().toLowerCase();
      if (!options.superadminEmails.some(item => item.trim().toLowerCase() === normalized) && !state.memberships.some(item => item.storeId === storeId && item.email.trim().toLowerCase() === normalized)) throw new OrderingError("forbidden", "Non hai accesso a questa sede.");
      return { revision: state.operationalEmails?.revisions[storeId] ?? 0, messages: (state.operationalEmails?.messages ?? []).filter(record => record.storeId === storeId && record.recipient !== "").sort((a, b) => a.sequence - b.sequence).map(({ id, orderId, event, recipient, status, attempts, createdAt, updatedAt, sentAt, nextAttemptAt, lastError }) => structuredClone({ id, orderId, event, recipient, status, attempts, createdAt, updatedAt, sentAt, nextAttemptAt, lastError })) };
    }, selectionAt({ kind: "email-list", operation: "overview", storeId, actorId: actor?.id, actorEmail: actor?.email }, now)),
    async dispatchFor(orderId, recipientHash): Promise<JobOutcome> {
      await dispatch({ orderId, recipientHash });
      return repository.transact((state: State) => {
        const next = data(state).messages.filter(record => record.orderId === orderId && emailRecipientHash(record.recipient) === recipientHash && record.status !== "sent")
          .sort((left, right) => (left.queuePosition ?? left.sequence) - (right.queuePosition ?? right.sequence))[0];
        if (!next) return { status: "done" };
        if (next.status === "blocked") return { status: "blocked", code: next.lastError?.code ?? "email_blocked" };
        const nextAttemptAt = Math.max(now().getTime(), Date.parse(next.nextAttemptAt ?? "") || 0, Date.parse(next.leaseUntil ?? "") || 0);
        return { status: "wait", nextAttemptAt: new Date(nextAttemptAt).toISOString() };
      }, selectionAt({ kind: "email", operation: "status", orderId, recipientHash }, now));
    },
    dispatch: () => dispatch()
  };
  async function dispatch(scope?: { orderId: string; recipientHash: string }) {
      const counts = { sent: 0, failed: 0, blocked: 0 }; const attempted = new Set<string>();
      for (let index = 0; index < batch; index++) {
        const record = await repository.transact(state => {
          const instant = now(); const date = instant.toISOString(); const blockedOrders = new Set<string>();
          for (const candidate of data(state).messages) {
            if (scope && (candidate.orderId !== scope.orderId || emailRecipientHash(candidate.recipient) !== scope.recipientHash)) continue;
            if (candidate.status === "sent") continue;
            const recipientOrder = JSON.stringify([candidate.orderId, candidate.recipient]);
            if (blockedOrders.has(recipientOrder)) continue;
            blockedOrders.add(recipientOrder);
            if (attempted.has(candidate.id) || (candidate.nextAttemptAt && Date.parse(candidate.nextAttemptAt) > instant.getTime()) || (candidate.leaseUntil && Date.parse(candidate.leaseUntil) > instant.getTime())) continue;
            candidate.claim = randomUUID(); candidate.leaseUntil = new Date(instant.getTime() + lease).toISOString(); candidate.status = "sending"; candidate.attempts++; changed(state, candidate, date);
            return structuredClone(candidate);
          }
          return null;
        }, selectionAt(scope ? { kind: "email", operation: "claim", orderId: scope.orderId, recipientHash: scope.recipientHash } : { kind: "maintenance", operation: "email-targets" }, now));
        if (!record) break; attempted.add(record.id);
        let error: OperationalEmailErrorCode | null = null;
        let failure: unknown;
        const recipients = new Set((email.testRecipients ?? []).map(value => value.trim().toLowerCase()).filter(value => validRecipient(value) && !value.includes("*")));
        if (!email.sender || !email.from || !validFrom(email.from)) error = "not_configured";
        else if (!validRecipient(record.recipient)) error = "recipient_not_allowed";
        else {
          try {
            const allowed = email.allowRecipient ? await email.allowRecipient(record.recipient) : mode !== "test" || recipients.has(record.recipient);
            if (!allowed) error = "recipient_not_allowed";
            else await email.sender.send({ to: record.recipient, from: email.from, messageId: record.messageId, subject: record.subject,
              // Older snapshots can contain arbitrary multiline notes. Never try to parse them out.
              text: record.excludesOrderNotes ? record.text : record.subject });
          }
          catch (cause) { error = "smtp_unavailable"; failure = cause; }
        }
        const finalized = await repository.transact(state => {
          const current = data(state).messages.find(item => item.id === record.id);
          if (!current || current.claim !== record.claim) return false;
          const instant = now(); const date = instant.toISOString(); current.claim = null; current.leaseUntil = null;
          if (error) {
            current.status = error === "smtp_unavailable" ? "retrying" : "blocked";
            current.lastError = { code: error, message: errorMessages[error] };
            current.nextAttemptAt = new Date(instant.getTime() + Math.min(max, base * 2 ** Math.min(current.attempts - 1, 30))).toISOString();
          } else { current.status = "sent"; current.sentAt = date; current.lastError = null; current.nextAttemptAt = null; }
          changed(state, current, date); return true;
        }, selectionAt({ kind: "email", operation: "finalize", orderId: record.orderId, recipientHash: emailRecipientHash(record.recipient), messageId: record.id }, now));
        if (finalized) {
          if (!error) counts.sent++; else if (error === "smtp_unavailable") counts.failed++; else counts.blocked++;
          if (error) options.diagnostics?.report(failure ?? new Error(), { operation: "email_dispatch", code: "email_delivery_failed",
            category: error === "smtp_unavailable" ? "dependency" : "operational", provider: "smtp", emailId: record.id, orderId: record.orderId, storeId: record.storeId, attempts: record.attempts });
        }
      }
      return counts;
  }
  return { ...services, emails };
}
export function registerOperationalEmailRoutes(app: FastifyInstance, options: { emails: OperationalEmailService; authenticate: (request: FastifyRequest) => Promise<IndividualActor | null> }): void {
  app.get<{ Params: { id: string } }>("/v1/pilot/stores/:id/emails", {
    preValidation: async request => {
      if (Object.keys(request.query as Record<string, unknown>).length || request.body !== undefined) throw new OrderingError("invalid_input", "La richiesta non ammette dati aggiuntivi.");
    }
  }, async (request, reply) => {
    reply.header("cache-control", "no-store"); return options.emails.list(await options.authenticate(request), request.params.id);
  });
}
