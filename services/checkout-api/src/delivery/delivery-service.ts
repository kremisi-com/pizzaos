import { fulfillmentWindow } from "@pizzaos/domain";
import type {
  AdminDeliveryItem,
  DeliveryAssignment,
  DeliveryDispatchAction,
  DeliveryDispatchOptions,
  DeliveryIssue,
  DeliveryRider,
  IndividualActor,
  IndividualErrorCode,
  IndividualOrder,
  RiderDelivery,
  RiderSession
} from "@pizzaos/domain";
import type { OrderingRepository, OrderingSelection } from "../ordering-contract";
import type { AnalyticsState } from "../analytics/journal";
import { randomUUID } from "node:crypto";
import { readOrdering } from "../ordering-read";
import { selectionAt } from "../ordering-scope";

export interface DeliveryData {
  riders: Record<string, DeliveryRider>;
  assignments: Record<string, DeliveryAssignment>;
  issues: Record<string, DeliveryIssue>;
}

export type DeliveryOrderingState = AnalyticsState & { delivery?: DeliveryData };

export interface DeliveryServiceOptions {
  repository: OrderingRepository;
  rebalanceReady?(state: DeliveryOrderingState, storeId: string, now: Date): void;
  superadminEmails: string[];
  now?: () => Date;
  id?: () => string;
  /** Rechecks isRiderProgressAllowed inside the canonical order transaction. */
  progress(actor: IndividualActor, orderId: string, action: "dispatch" | "complete", collection?: import("@pizzaos/domain").OperatorCollection): Promise<IndividualOrder>;
}

export interface DeliveryService {
  session(actor: IndividualActor | null): Promise<RiderSession>;
  deliveries(actor: IndividualActor | null): Promise<RiderDelivery[]>;
  riders(actor: IndividualActor | null, storeId: string): Promise<DeliveryRider[]>;
  inviteRider(actor: IndividualActor | null, storeId: string, email: string, name: string, activateExisting?: boolean): Promise<DeliveryRider>;
  setRiderActive(actor: IndividualActor | null, storeId: string, riderId: string, active: boolean): Promise<DeliveryRider>;
  assignments(actor: IndividualActor | null, storeId: string): Promise<AdminDeliveryItem[]>;
  dispatchOptions(actor: IndividualActor | null, orderId: string): Promise<DeliveryDispatchOptions>;
  assign(actor: IndividualActor | null, orderId: string, riderId: string, expectedRevision?: number): Promise<void>;
  dispatch(actor: IndividualActor | null, orderId: string): Promise<void>;
  complete(actor: IndividualActor | null, orderId: string, collection?: import("@pizzaos/domain").OperatorCollection): Promise<void>;
  reportFailure(actor: IndividualActor | null, orderId: string, note: string): Promise<void>;
}

/** Public errors have stable domain codes and Italian user-facing messages. */
export class DeliveryError extends Error {
  readonly code: IndividualErrorCode;
  readonly statusCode: number;
  constructor(code: IndividualErrorCode, message: string) {
    super(message);
    this.name = "DeliveryError";
    this.code = code;
    this.statusCode = code === "unauthorized" ? 401 : code === "forbidden" ? 403
      : code === "not_found" ? 404 : code === "invalid_input" ? 400 : code === "service_unavailable" ? 503 : 409;
  }
}

/** Pure guard called inside the transaction that applies the canonical transition. */
export function isRiderProgressAllowed(
  state: DeliveryOrderingState,
  actor: IndividualActor | null,
  order: IndividualOrder,
  action: string
): boolean {
  if (!actor || order.cart.mode !== "delivery" || !ownsAssignment(state, actor, order)) return false;
  if (lookup(state.delivery?.issues, order.id)) return false;
  if (action === "dispatch") return order.status === "ready" || order.status === "out_for_delivery";
  return action === "complete" && order.status === "out_for_delivery";
}

function fail(code: IndividualErrorCode, message: string): never {
  throw new DeliveryError(code, message);
}

function lookup<T>(records: Record<string, T> | undefined, key: string): T | undefined {
  return records && Object.hasOwn(records, key) ? records[key] : undefined;
}

function normalizedEmail(value: string): string {
  return value.trim().toLowerCase();
}

function authenticated(actor: IndividualActor | null): IndividualActor {
  if (!actor || !actor.id || !actor.email?.trim()) fail("unauthorized", "Accedi per continuare.");
  return actor;
}

function text(value: string, max: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > max) fail("invalid_input", "Valore non valido.");
  return value.trim();
}

function identifier(value: string): string {
  const result = text(value, 200);
  if (result !== value || ["__proto__", "prototype", "constructor"].includes(result)) fail("invalid_input", "Identificatore non valido.");
  return result;
}

function ownsAssignment(state: DeliveryOrderingState, actor: IndividualActor, order: IndividualOrder): boolean {
  const assignment = lookup(state.delivery?.assignments, order.id);
  const rider = assignment ? lookup(state.delivery?.riders, assignment.riderId) : undefined;
  return Boolean(rider?.active && rider.storeId === order.storeId && normalizedEmail(rider.email) === normalizedEmail(actor.email));
}

function actionable(order: IndividualOrder): order is IndividualOrder & { status: "ready" | "out_for_delivery" } {
  return order.cart.mode === "delivery" && (order.status === "ready" || order.status === "out_for_delivery");
}

function ensureData(state: DeliveryOrderingState): DeliveryData {
  state.delivery ??= { riders: {}, assignments: {}, issues: {} };
  // Entity selections materialize only the requested collections.
  state.delivery.riders ??= {};
  state.delivery.assignments ??= {};
  state.delivery.issues ??= {};
  return state.delivery;
}

function assignmentOf(state: DeliveryOrderingState, orderId: string) {
  return lookup(state.delivery?.assignments, orderId);
}

export function readOperatorDispatch(input: Record<string, unknown>): DeliveryDispatchAction {
  const { riderId, expectedAssignment } = input;
  if (riderId !== null && typeof riderId !== "string") fail("invalid_input", "Scegli un rider o conferma la partenza senza rider.");
  if (typeof riderId === "string") identifier(riderId);
  if (expectedAssignment === null) return { action: "dispatch", riderId, expectedAssignment };
  if (typeof expectedAssignment !== "object" || expectedAssignment === undefined || Array.isArray(expectedAssignment)
    || !("riderId" in expectedAssignment) || typeof expectedAssignment.riderId !== "string"
    || !("assignedAt" in expectedAssignment) || typeof expectedAssignment.assignedAt !== "string"
    || Object.keys(expectedAssignment).length !== 2) fail("invalid_input", "Assegnazione attesa non valida.");
  return { action: "dispatch", riderId, expectedAssignment: {
    riderId: identifier(expectedAssignment.riderId), assignedAt: text(expectedAssignment.assignedAt, 64),
  } };
}

export function assignRider(state: DeliveryOrderingState, order: IndividualOrder, riderId: string, instant: Date): boolean {
  const rider = lookup(state.delivery?.riders, riderId);
  if (!rider) fail("not_found", "Rider non trovato.");
  if (rider.storeId !== order.storeId || !rider.active) fail("forbidden", "Scegli un rider attivo della stessa sede.");
  if (order.status === "ready" && (rider.unavailable || rider.returningFrom)) fail("invalid_transition", "Rider non disponibile.");
  if (assignmentOf(state, order.id)?.riderId === riderId && !lookup(state.delivery?.issues, order.id)) return false;
  const data = ensureData(state);
  data.assignments[order.id] = { orderId: order.id, riderId, assignedAt: instant.toISOString() };
  delete data.issues[order.id];
  return true;
}

/** Applies the explicit rider choice inside the canonical order transition. */
export function applyOperatorDispatch(state: DeliveryOrderingState, order: IndividualOrder, input: DeliveryDispatchAction, instant: Date): void {
  const current = assignmentOf(state, order.id);
  if (current?.riderId !== input.expectedAssignment?.riderId || current?.assignedAt !== input.expectedAssignment?.assignedAt) {
    fail("revision_conflict", "L’assegnazione del rider è cambiata. Verifica la scelta e conferma di nuovo.");
  }
  if (input.riderId !== null) {
    assignRider(state, order, input.riderId, instant);
  } else if (current) {
    const data = ensureData(state);
    delete data.assignments[order.id];
    delete data.issues[order.id];
  }
}

function dispatchOptions(state: DeliveryOrderingState, order: IndividualOrder): DeliveryDispatchOptions {
  const current = assignmentOf(state, order.id);
  const riders = Object.values(state.delivery?.riders ?? {})
    .filter(rider => rider.storeId === order.storeId && rider.active)
    .sort((a, b) => a.name.localeCompare(b.name, "it") || a.id.localeCompare(b.id))
    .map(({ id, name }) => ({ id, name }));
  const enabled = (riderId: string | undefined) => riders.find(rider => rider.id === riderId)?.id;
  let suggestedRiderId = enabled(current?.riderId) ?? (riders.length === 1 ? riders[0].id : null);
  if (suggestedRiderId === null && riders.length > 1) {
    const latest = Object.values(state.analytics?.entries ?? {})
      .filter(entry => {
        const delivered = lookup(state.orders, entry.orderId);
        return entry.storeId === order.storeId && entry.status === "completed" && Number.isFinite(Date.parse(entry.occurredAt))
          && delivered?.status === "completed" && delivered.cart.mode === "delivery" && assignmentOf(state, entry.orderId);
      })
      .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt) || Number(a.orderId < b.orderId) - Number(a.orderId > b.orderId))[0];
    if (latest) suggestedRiderId = enabled(assignmentOf(state, latest.orderId)?.riderId) ?? null;
  }
  return { status: order.status, riders, suggestedRiderId,
    assignment: current ? { riderId: current.riderId, assignedAt: current.assignedAt } : null };
}

function changed(order: IndividualOrder): void {
  order.revision += 1;
}

function getOrder(state: DeliveryOrderingState, orderId: string): IndividualOrder {
  const order = lookup(state.orders, identifier(orderId));
  if (!order) fail("not_found", "Ordine non trovato.");
  return order;
}

function requireAssignment(state: DeliveryOrderingState, actor: IndividualActor, order: IndividualOrder): void {
  if (!ownsAssignment(state, actor, order)) fail("forbidden", "La consegna non è assegnata a te.");
}

function toRiderDelivery(state: DeliveryOrderingState, order: IndividualOrder & { status: "ready" | "out_for_delivery" }): RiderDelivery {
  const store = lookup(state.stores, order.storeId);
  const address = order.cart.address;
  const window = fulfillmentWindow(order);
  if (!store || !address) fail("service_unavailable", "Dati della consegna incompleti. Contatta il ristorante.");
  return {
    orderId: order.id,
    storeId: order.storeId,
    storeName: store.name,
    storeLocation: { latitude: store.latitude, longitude: store.longitude },
    status: order.status,
    slotStartsAt: window.slotStartsAt,
    ...(window.slotEndsAt === undefined ? {} : { slotEndsAt: window.slotEndsAt }),
    address: { text: address.text, latitude: address.latitude, longitude: address.longitude },
    contact: { name: order.contact.name, phone: order.contact.phone },
    notes: order.cart.deliveryInstructions ?? "",
    items: order.quote.lines.map(line => ({ name: line.name, quantity: line.quantity })),
    ...(order.operator?.cashOnly && { cashOnly: true as const }),
    ...(order.operator && order.payment === "cash_due" ? { collectionRevision: order.revision } : {}),
    cashDueCents: order.settlement?.cashDueCents ?? (order.method === "cash" && order.payment === "cash_due" ? order.quote.totalCents : 0),
    issue: structuredClone(lookup(state.delivery?.issues, order.id) ?? null)
  };
}

export function createDeliveryService(options: DeliveryServiceOptions): DeliveryService {
  const now = options.now ?? (() => new Date());
  const id = options.id ?? randomUUID;
  const superadminEmails = new Set(options.superadminEmails.map(normalizedEmail));
  const transact = <T>(work: (state: DeliveryOrderingState) => T | Promise<T>, selection: OrderingSelection): Promise<T> => options.repository.transact(work, selectionAt(selection, now));
  const read = <T>(work: (state: DeliveryOrderingState) => T | Promise<T>, selection: OrderingSelection): Promise<T> => readOrdering(options.repository, work, selectionAt(selection, now));

  function operator(state: DeliveryOrderingState, actor: IndividualActor, storeId: string): void {
    identifier(storeId);
    const email = normalizedEmail(actor.email);
    if (!superadminEmails.has(email) && !state.memberships.some(membership => membership.storeId === storeId && normalizedEmail(membership.email) === email)) {
      fail("forbidden", "Questa operazione è riservata agli operatori della sede.");
    }
    if (!lookup(state.stores, storeId)) fail("not_found", "Sede non trovata.");
  }

  async function progress(actor: IndividualActor | null, orderId: string, action: "dispatch" | "complete", collection?: import("@pizzaos/domain").OperatorCollection): Promise<void> {
    const user = authenticated(actor);
    await transact(state => {
      const order = getOrder(state, orderId);
      requireAssignment(state, user, order);
      if (!isRiderProgressAllowed(state, user, order, action)) fail("invalid_transition", "La consegna richiede l'intervento del ristorante o non consente questo passaggio.");
    }, { kind: "order", operation: "authorize", orderId, actorId: user.id, actorEmail: user.email });
    // The canonical gateway must repeat the guard under its write lock.
    // This preliminary read never grants permission across a reassignment race.
    if (collection === undefined) await options.progress(user, orderId, action);
    else await options.progress(user, orderId, action, collection);
  }

  return {
    async session(actor) {
      if (!actor) return { actor: null, storeIds: [] };
      const user = authenticated(actor);
      return read(state => ({ actor: structuredClone(user), storeIds: [...new Set(Object.values(state.delivery?.riders ?? {})
        .filter(rider => rider.active && normalizedEmail(rider.email) === normalizedEmail(user.email))
        .map(rider => rider.storeId))].sort() }), { kind: "delivery", operation: "session", actorId: user.id, actorEmail: user.email });
    },

    async deliveries(actor) {
      const user = authenticated(actor);
      return read(state => Object.values(state.orders)
        .filter(order => actionable(order) && ownsAssignment(state, user, order))
        .sort((first, second) => {
          if (first.operationalSequence && second.operationalSequence) {
            return first.operationalSequence.departureId.localeCompare(second.operationalSequence.departureId)
              || first.operationalSequence.position - second.operationalSequence.position;
          }
          if (first.operationalSequence || second.operationalSequence) return first.operationalSequence ? -1 : 1;
          return fulfillmentWindow(first).slotStartsAt.localeCompare(fulfillmentWindow(second).slotStartsAt) || first.id.localeCompare(second.id);
        })
        .filter(actionable)
        .map(order => toRiderDelivery(state, order)), { kind: "delivery", operation: "deliveries", actorId: user.id, actorEmail: user.email });
    },

    async riders(actor, storeId) {
      const user = authenticated(actor);
      return read(state => {
        operator(state, user, storeId);
        return structuredClone(Object.values(state.delivery?.riders ?? {}).filter(rider => rider.storeId === storeId)
          .sort((first, second) => first.name.localeCompare(second.name, "it") || first.id.localeCompare(second.id)));
      }, { kind: "delivery", operation: "riders", actorId: user.id, actorEmail: user.email, storeId });
    },

    async inviteRider(actor, storeId, inputEmail, inputName, activateExisting) {
      const user = authenticated(actor);
      const email = normalizedEmail(text(inputEmail, 254));
      const name = text(inputName, 120);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("invalid_input", "Indirizzo email non valido.");
      return transact(state => {
        operator(state, user, storeId);
        const data = ensureData(state);
        const existing = Object.values(data.riders).find(rider => rider.storeId === storeId && normalizedEmail(rider.email) === email);
        if (activateExisting && (superadminEmails.has(email) || state.memberships.some(membership =>
          membership.storeId === storeId && normalizedEmail(membership.email) === email))) {
          fail("forbidden", "Il rider di prova deve essere distinto dagli operatori della sede.");
        }
        if (existing) {
          if (activateExisting) existing.active = true;
          return structuredClone(existing);
        }
        const riderId = identifier(id());
        if (lookup(data.riders, riderId)) fail("service_unavailable", "Identificatore rider già esistente.");
        const rider: DeliveryRider = { id: riderId, storeId, email, name, active: true };
        data.riders[riderId] = rider;
        return structuredClone(rider);
      }, { kind: "delivery", operation: "invite", actorId: user.id, actorEmail: user.email, storeId, riderEmail: email });
    },

    async setRiderActive(actor, storeId, riderId, active) {
      const user = authenticated(actor);
      identifier(riderId);
      if (typeof active !== "boolean") fail("invalid_input", "Stato rider non valido.");
      return transact(state => {
        operator(state, user, storeId);
        const rider = lookup(state.delivery?.riders, riderId);
        if (!rider) fail("not_found", "Rider non trovato.");
        if (rider.storeId !== storeId) fail("forbidden", "Il rider appartiene a un'altra sede.");
        rider.active = active;
        options.rebalanceReady?.(state, storeId, now());
        return structuredClone(rider);
      }, { kind: "delivery", operation: "activate", actorId: user.id, actorEmail: user.email, storeId, riderId });
    },

    async assignments(actor, storeId) {
      const user = authenticated(actor);
      return read(state => {
        operator(state, user, storeId);
        return Object.values(state.delivery?.assignments ?? {})
          .filter(assignment => lookup(state.orders, assignment.orderId)?.storeId === storeId)
          .sort((first, second) => first.orderId.localeCompare(second.orderId))
          .map(assignment => ({ orderId: assignment.orderId, riderId: assignment.riderId,
            issue: structuredClone(lookup(state.delivery?.issues, assignment.orderId) ?? null) }));
      }, { kind: "delivery", operation: "assignments", actorId: user.id, actorEmail: user.email, storeId });
    },

    async assign(actor, orderId, riderId, expectedRevision) {
      const user = authenticated(actor);
      identifier(riderId);
      await transact(state => {
        const order = getOrder(state, orderId);
        operator(state, user, order.storeId);
        if (expectedRevision !== undefined && expectedRevision !== order.revision) fail("revision_conflict", "L’assegnazione del rider è cambiata. Verifica la scelta e conferma di nuovo.");
        if (!actionable(order)) fail("invalid_transition", "Puoi assegnare solo consegne pronte o già in consegna.");
        const instant = now();
        if (!assignRider(state, order, riderId, instant)) return;
        changed(order);
        if (order.status === "out_for_delivery" && state.delivery) {
          const rider = state.delivery.riders[riderId];
          rider.returningFrom ??= randomUUID();
          rider.availabilityVersion = randomUUID();
          for (const ready of Object.values(state.orders)) {
            if (ready.storeId === order.storeId && ready.status === "ready" &&
              state.delivery.assignments[ready.id]?.riderId === riderId) {
              delete state.delivery.assignments[ready.id];
              changed(ready);
            }
          }
          options.rebalanceReady?.(state, order.storeId, instant);
        }
      }, { kind: "delivery", operation: "assign", actorId: user.id, actorEmail: user.email, orderId, riderId });
    },

    async dispatchOptions(actor, orderId) {
      const user = authenticated(actor);
      return read(state => {
        const order = getOrder(state, orderId);
        operator(state, user, order.storeId);
        if (order.cart.mode !== "delivery") fail("invalid_transition", "Questo ordine è per il ritiro.");
        return dispatchOptions(state, order);
      }, { kind: "delivery", operation: "dispatch-options", actorId: user.id, actorEmail: user.email, orderId });
    },

    dispatch(actor, orderId) { return progress(actor, orderId, "dispatch"); },
    complete(actor, orderId, collection) { return progress(actor, orderId, "complete", collection); },

    async reportFailure(actor, orderId, inputNote) {
      const user = authenticated(actor);
      const note = text(inputNote, 2000);
      await transact(state => {
        const order = getOrder(state, orderId);
        requireAssignment(state, user, order);
        if (order.cart.mode !== "delivery" || order.status !== "out_for_delivery") fail("invalid_transition", "Puoi segnalare un problema solo durante la consegna.");
        const data = ensureData(state);
        if (lookup(data.issues, orderId)?.note === note) return;
        data.issues[orderId] = { note, reportedAt: now().toISOString() };
        changed(order);
      }, { kind: "delivery", operation: "failure", actorId: user.id, actorEmail: user.email, orderId });
    }
  };
}
