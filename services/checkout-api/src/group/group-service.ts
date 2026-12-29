import { requireCurrentDocuments } from "../customer-documents";
import { currentDeliveryCoordinates } from "@pizzaos/domain";
import {snapshotOven} from "../oven-capacity";
import { operationalOrderView } from "../operational-board";
import { hash, stable } from "../group-fingerprint";
import { randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import type { GroupCheckout, GroupContext, GroupCreate, GroupFulfillment, GroupOperationalOrder, GroupOrderingApi, GroupParticipant, GroupPaymentResult, GroupQuote, GroupSharePayment, GroupSnapshot, IndividualActor, IndividualCart, IndividualCheckoutResult, IndividualLine } from "@pizzaos/domain";
import { restrictedLine } from "../customer-classification";
import type { GroupCanonicalContext, OrderingPayments, OrderingRepository, OrderingService, OrderingState, ProviderPayment } from "../ordering-contract";
import { GroupOrderingError, fail, fulfillment, identifier, invalid, lines, revision, shape, text } from "./group-validation";
import type { Diagnostics } from "../diagnostics";
import type { JobOutcome } from "../jobs/contract";
import { paymentRetryDelay } from "../jobs/retry";
import { orderingCommercialRevision, selectionAt } from "../ordering-scope";
import { orderingSelectionError } from "../ordering-selection";
import type { OrderingReservationPlan, OrderingSelection, OrderingRequestSelection } from "../ordering-selection";
import { readOrdering } from "../ordering-read";
import { reconcileOfferUsage } from "../store-promotions/state";
import { requireRestaurantOrderAccess } from "../restaurant-order-access";
import { linePrices, lockedLinePrice, newPriceWindow, priceTokenValid, priceView, priceWindowKey, PRICE_EXTENSION_MS, reviewPriceLine, transferReviewedPrice } from "../cart-prices";
import type { PriceLine, PriceWindow } from "../cart-prices";
import type { CartPriceView, GroupPriceRequest, GroupPriceTransfer } from "@pizzaos/domain";
export { GroupOrderingError } from "./group-validation";

export interface GroupAccess { actor: IndividualActor | null; capability?: string; networkKey?: string; }
type Input<K extends keyof GroupOrderingApi> = Parameters<NonNullable<GroupOrderingApi[K]>>;
export interface GroupOrderingService {
  prices(access: GroupAccess, id: string, input: GroupPriceRequest): Promise<GroupSnapshot>;
  context(access: GroupAccess, storeId: string): Promise<GroupContext>;
  assertIndividualCart(access: GroupAccess, storeId: string): Promise<void>;
  leave(access: GroupAccess, id: string, input: Input<"leave">[1]): Promise<GroupContext>;
  cancel(access: GroupAccess, id: string, input: Input<"cancel">[1]): Promise<GroupSnapshot>;
  cleanupDevelopment(input: { environment: string; apply: boolean; unpaidOnly?: boolean }): Promise<DevelopmentGroupCleanupReport>;
  create(access: GroupAccess, input: GroupCreate): Promise<GroupSnapshot>;
  read(access: GroupAccess, id: string, inviteToken?: string): Promise<GroupSnapshot>;
  join(access: GroupAccess, id: string, input: Input<"join">[1]): Promise<GroupSnapshot>;
  transfer(access: GroupAccess, id: string, input: Input<"transfer">[1]): Promise<GroupSnapshot>;
  rename(access: GroupAccess, id: string, input: Input<"rename">[1]): Promise<GroupSnapshot>;
  replaceLines(access: GroupAccess, id: string, input: Input<"replaceLines">[1]): Promise<GroupSnapshot>;
  removeParticipant(access: GroupAccess, id: string, input: Input<"removeParticipant">[1]): Promise<GroupSnapshot>;
  close(access: GroupAccess, id: string, input: Input<"close">[1]): Promise<GroupSnapshot>;
  quote(access: GroupAccess, id: string, input: Input<"quote">[1]): Promise<GroupQuote>;
  checkout(access: GroupAccess, id: string, input: GroupCheckout): Promise<IndividualCheckoutResult>;
  recover(access: GroupAccess, id: string): Promise<IndividualCheckoutResult>;
  payShare(access: GroupAccess, id: string, input: Input<"payShare">[1]): Promise<GroupPaymentResult>;
  reconcileShare(access: GroupAccess, id: string, paymentId: string): Promise<GroupPaymentResult>;
  refundShare(access: GroupAccess, id: string, input: Input<"refundShare">[1]): Promise<GroupSnapshot>;
  operations(actor: IndividualActor | null, storeId: string): Promise<GroupOperationalOrder[]>;
  refund(actor: IndividualActor | null, id: string, input: { paymentId?: string; idempotencyKey: string; cashReturned?: boolean }): Promise<GroupOperationalOrder>;
  tick(): Promise<void>;
  /** Trusted durable execution. Only the selected group/payment may be reconciled. */
  reconcileJob(kind: "group-payment" | "group-checkout" | "group-settlement", groupId: string, paymentId?: string, attempt?: number): Promise<JobOutcome>;
}
export interface DevelopmentGroupCleanupReport {
  applied: boolean;
  groups: { id: string; storeId: string; status: GroupSnapshot["status"]; outcome: "would_cancel" | "cancelled" | "blocked" | "submitted";
    refunds: { paid: number; pending: number; failed: number; refunded: number } }[];
}
interface Member extends GroupParticipant { actorId?: string; capabilityHash?: string; exitPaymentId?: string; }
interface Charge extends GroupSharePayment {
  actor: IndividualActor; compositionHash?: string; key: string; clientKey: string; kind: "share" | "balance";
  recipe: Record<string, number>; quotedLines: NonNullable<GroupParticipant["quotedLines"]>;
  orderId?: string; productCents?: number; providerId?: string; reservedAt?: string; expiresAt?: string; refundId?: string; refundKey?: string; refundAttempt?: number;
  stripeAccount?: string;
}
interface Frozen { inputDigest?: string; input: GroupCheckout; cart: IndividualCart; actor: IndividualActor; pricing: GroupCanonicalContext; }
interface RecordGroup {
  priceWindow?: PriceWindow;
  createdAt?: string;
  id: string; name?: string; storeId: string; hostId?: string; revision: number; status: GroupSnapshot["status"];
  inviteToken: string; inviteHash: string; participants: Member[]; payments?: Charge[];
  canonicalKey: string; creationKey?: string; creationHash?: string; fulfillment?: GroupFulfillment;
  orderRefundAttempts?: Record<string, number>;
  confirmed?: { revision: number; fingerprint: string; fulfillmentHash: string };
  declinedSimulations?: { actorId: string; key: string; digest: string; orderId: string }[];
  frozen?: Frozen; orderId?: string; previousOrderIds?: string[]; checkoutCompleted?: boolean;
}
interface Transition { fingerprint: string; groupId: string; paymentIds: string[]; }
interface GroupState extends OrderingState { groupTransfers?: Record<string, { fingerprint: string; participantId: string }>; groupJoins?: Record<string, { fingerprint: string; groupId: string; participantId: string }>; groupTransitions?: Record<string, Transition>; groupRefundRequests?: Record<string, { fingerprint: string; paymentIds: string[] }>; groups?: Record<string, RecordGroup>; groupContexts?: Record<string, string | null>; groupLimits?: Record<string, number[]>; }
function matches(secret: string | undefined, digest: string): boolean { return typeof secret === "string" && secret.length <= 500 && digest.length === 64 && timingSafeEqual(Buffer.from(hash(secret), "hex"), Buffer.from(digest, "hex")); }
function scope(access: GroupAccess): string { if (access.actor) return `actor:${access.actor.id}`; if (access.capability) return `guest:${hash(access.capability)}`; return fail("unauthorized", 401, "Riapri il carrello per continuare."); }
function member(group: RecordGroup, access: GroupAccess): Member | undefined {
  const actorMember = access.actor && group.participants.find(person => person.actorId === access.actor!.id || (person.host && group.hostId === access.actor!.id));
  if (actorMember) return actorMember;
  const own = group.participants.find(person => person.capabilityHash && matches(access.capability, person.capabilityHash));
  if (own?.actorId && own.actorId !== access.actor?.id) return undefined;
  return own;
}
function requireHost(group: RecordGroup, access: GroupAccess): Member { const own = member(group, access); if (!own?.host) fail("forbidden", 403, "Solo il creatore può gestire il gruppo."); return own; }
function editable(group: RecordGroup) { if (group.frozen || group.status === "submitted" || group.status === "cancelled") fail("checkout_pending", 409, "Il carrello è in conferma o è già stato concluso."); }
function expected(group: RecordGroup, value: number) { if (group.revision !== value) fail("revision_conflict", 409, "Il gruppo è cambiato: aggiorna il riepilogo."); }
function busyCharge(group: RecordGroup, participantId: string) { return group.participants.find(person => person.id === participantId)?.exitPaymentId || group.payments?.find(payment => payment.participantId === participantId && ["processing", "requires_action", "paid"].includes(payment.status)); }
function publicPayment(payment: Charge, canRefund: boolean, own = false): GroupSharePayment { return { ...(payment.simulatedCard ? { simulatedCard: true } : {}), id: payment.id, participantId: payment.participantId, participantName: payment.participantName, amountCents: payment.amountCents, status: payment.status, method: payment.method ?? "card", ...(payment.wallet ? { wallet: payment.wallet } : {}), ...(own && payment.stripeAccount ? { stripeAccount: payment.stripeAccount } : {}), canRefund, own }; }
function publicSnapshot(group: RecordGroup, access: GroupAccess, invitation?: string): GroupSnapshot {
  const own = member(group, access);
  const historical = Boolean(access.actor && group.payments?.some(payment => payment.actor.id === access.actor!.id));
  if (!own && !historical && !matches(invitation, group.inviteHash)) fail("forbidden", 403, "Invito o accesso personale non valido.");
  const payments = (group.payments ?? []).map(payment => publicPayment(payment, group.status !== "submitted" && !group.frozen && payment.actor.id === access.actor?.id && ["paid", "refund_failed"].includes(payment.status), payment.actor.id === access.actor?.id));
  const exitPayment = own?.exitPaymentId ? group.payments?.find(payment => payment.id === own.exitPaymentId) : undefined;
  return { id: group.id, name: group.name ?? "Gruppo", storeId: group.storeId, status: group.status, revision: group.revision,
    participants: group.participants.map(person => { const current = [...payments].reverse().find(payment => payment.participantId === person.id && !["refunded", "failed"].includes(payment.status)); const quoted = group.payments?.find(payment => payment.id === current?.id)?.quotedLines; return { id: person.id, name: person.name, host: person.host, lines: structuredClone(person.lines), ...(current ? { payment: current } : {}), ...(quoted?.length ? { quotedLines: structuredClone(quoted) } : {}) }; }),
    role: own?.host ? "host" : own ? "participant" : "visitor", participantId: own?.id ?? null,
    ...(own ? { inviteToken: group.inviteToken } : {}), ...(group.orderId ? { orderId: group.orderId } : {}), checkoutPending: Boolean(group.frozen && !group.checkoutCompleted),
    ...(own?.host && group.fulfillment ? { fulfillment: structuredClone(group.fulfillment) } : {}), payments,
    ...(exitPayment ? { exitStatus: exitPayment.status === "refund_failed" ? "refund_failed" as const : "refund_pending" as const } : {}) };
}
function projection(group: RecordGroup): GroupOperationalOrder {
  const all = (group.payments ?? []).map(payment => publicPayment(payment, ["paid", "refund_failed"].includes(payment.status)));
  return { id: group.id, ...(group.createdAt ? { createdAt: group.createdAt } : {}), storeId: group.storeId, status: group.status, revision: group.revision, participants: group.participants.map(person => { const paid = group.payments?.find(payment => payment.participantId === person.id && payment.status === "paid"); return { id: person.id, name: person.name, host: person.host, lines: structuredClone(person.lines), ...(paid ? { payment: all.find(payment => payment.id === paid.id), quotedLines: structuredClone(paid.quotedLines) } : {}) }; }), payments: all, ...(group.orderId ? { orderId: group.orderId } : {}) };
}
export function groupStoreId(state: OrderingState, groupId: string): string | undefined { const records = (state as GroupState).groups; return records && Object.hasOwn(records, groupId) ? records[groupId].storeId : undefined; }
/** Transaction-local guard for a canonical individual submission; guest capabilities remain private transport input. */
export function assertIndividualCartState(state: OrderingState, access: GroupAccess, storeId: string): void {
  if (state.__context && state.__context.activeGroupIds === undefined) throw orderingSelectionError();
  if (Object.values((state as GroupState).groups ?? {}).some(group => group.storeId === storeId && !["submitted", "cancelled"].includes(group.status) && member(group, access))) {
    fail("group_conflict", 409, "Il carrello appartiene al gruppo corrente. Riapri il carrello per continuare.");
  }
}
export function validateGroupInput(operation: keyof GroupOrderingApi | "refund", value: unknown): void {
  if (operation === "create") { shape(value, ["storeId", "lines", "idempotencyKey"], ["fulfillment", "priceToken"]); identifier(value.storeId); lines(value.lines); text(value.idempotencyKey); if (value.fulfillment !== undefined) fulfillment(value.fulfillment); if (value.priceToken !== undefined && !priceTokenValid(value.priceToken)) invalid(); }
  else if (operation === "join" || operation === "transfer") {
    const priceFields = ["priceRevision", "expectedPrices"];
    if (operation === "join") { shape(value, ["inviteToken"], ["lines", "idempotencyKey", ...priceFields]); text(value.inviteToken, 500); }
    else { shape(value, ["revision", "lines", "idempotencyKey"], priceFields); revision(value.revision); }
    if (value.lines !== undefined) lines(value.lines);
    if (value.idempotencyKey !== undefined) text(value.idempotencyKey);
    if (value.priceRevision !== undefined) text(value.priceRevision);
    if (value.expectedPrices !== undefined && (!Array.isArray(value.expectedPrices) || !Array.isArray(value.lines) || value.lines.length !== value.expectedPrices.length
      || value.expectedPrices.some(price => price !== null && (!Number.isSafeInteger(price) || price < 0)))) invalid();
  }
  else if (operation === "prices") {
    shape(value, ["action", "revision"], ["participantId", "lineIndex"]);
    if (value.action !== "extend" && value.action !== "renew" && value.action !== "review") invalid();
    text(value.revision);
    if (value.participantId !== undefined) identifier(value.participantId);
    if (value.lineIndex !== undefined && (!Number.isSafeInteger(value.lineIndex) || Number(value.lineIndex) < 0)) invalid();
  }
  else if (operation === "rename") { shape(value, ["name", "revision"]); text(value.name, 120); revision(value.revision); }
  else if (operation === "replaceLines") {
    shape(value, ["participantId", "revision", "lines"], ["expectedPrices"]); identifier(value.participantId); revision(value.revision); lines(value.lines);
    if (value.expectedPrices !== undefined && (!Array.isArray(value.expectedPrices) || (value.lines as unknown[]).length !== value.expectedPrices.length
      || value.expectedPrices.some(price => price !== null && (!Number.isSafeInteger(price) || price < 0)))) invalid();
  }
  else if (operation === "removeParticipant") { shape(value, ["participantId", "revision"]); identifier(value.participantId); revision(value.revision); }
  else if (operation === "close") { shape(value, ["revision"]); revision(value.revision); }
  else if (operation === "quote") { shape(value, ["revision", "fulfillment"]); revision(value.revision); fulfillment(value.fulfillment); }
  else if (operation === "checkout") { shape(value, ["revision", "fingerprint", "fulfillment", "phone", "method", "idempotencyKey"], ["simulation"]); if (value.simulation !== undefined && (value.method !== "card" || (value.simulation !== "paid" && value.simulation !== "declined"))) invalid(); revision(value.revision); text(value.fingerprint); text(value.phone, 100); text(value.idempotencyKey); fulfillment(value.fulfillment); if (value.method !== "cash" && value.method !== "card") invalid(); }
  else if (operation === "payShare") {
    shape(value, ["revision", "idempotencyKey"], ["wallet", "simulation", "expectedCents"]); revision(value.revision); text(value.idempotencyKey);
    if (value.wallet !== undefined && value.wallet !== "satispay") invalid();
    if (value.simulation !== undefined ? (value.wallet !== undefined || !Number.isSafeInteger(value.expectedCents)
      || value.simulation !== "paid" && value.simulation !== "declined") : value.expectedCents !== undefined) invalid();
  }
  else if (operation === "leave" || operation === "cancel") { shape(value, ["revision", "idempotencyKey"]); revision(value.revision); text(value.idempotencyKey); }
  else if (operation === "refundShare" || operation === "refund") { shape(value, operation === "refundShare" ? ["paymentId", "idempotencyKey"] : ["idempotencyKey"], operation === "refund" ? ["paymentId", "cashReturned"] : []); if (value.paymentId !== undefined) identifier(value.paymentId); text(value.idempotencyKey); if (value.cashReturned !== undefined && typeof value.cashReturned !== "boolean") invalid(); }
  else if (operation === "recover" || operation === "reconcileShare") shape(value, []);
}

export function createGroupOrderingService(options: { requireCoordinateTime?: boolean; repository: OrderingRepository; ordering: OrderingService; payments?: OrderingPayments; now?: () => Date; id?: () => string; token?: () => string; diagnostics?: Diagnostics }): GroupOrderingService {
  function checkCoordinateAge(value?: { address?: { coordinatesAt?: number } }) {
    const point = value?.address;
    if (point && (options.requireCoordinateTime || point.coordinatesAt !== undefined) &&
        !currentDeliveryCoordinates(point.coordinatesAt, now().getTime())) invalid();
  }
  const repository: OrderingRepository = { read: options.repository.read?.bind(options.repository), transact: (work, selection) => options.repository.transact(async (state, context) => {
    const previous = new Set(Object.keys(state.orders)); const result = await work(state, context); reconcileOfferUsage(state, previous); return result;
  }, selection) };
  const now = options.now ?? (() => new Date()); const id = options.id ?? randomUUID; const token = options.token ?? (() => randomBytes(32).toString("base64url"));
  const capability = () => { if (!options.ordering.group) fail("service_unavailable", 503, "Servizio gruppi non disponibile."); return options.ordering.group; };
  const provider = () => { if (!options.payments) fail("service_unavailable", 503, "Pagamento non disponibile."); return options.payments; };
  const inFlight = new Map<string, Promise<ProviderPayment | undefined>>();
  function touch(group: RecordGroup) { group.revision++; delete group.confirmed; }
  const pricesChanged = () => fail("price_changed", 409, "I prezzi o le scelte sono cambiati. Ricontrolla il carrello prima di continuare.");
  function unpaidLines(group: RecordGroup): PriceLine[] {
    return group.participants.flatMap(person => busyCharge(group, person.id) ? [] :
      person.lines.map((line, lineIndex) => ({ participantId: person.id, line, lineIndex })));
  }
  function pricesIn(state: GroupState, group: RecordGroup): CartPriceView {
    const store = state.stores[group.storeId];
    return priceView(group.priceWindow, capability().priceCatalog(state, group.storeId), unpaidLines(group), now().getTime(),
      line => Boolean(store && restrictedLine(store, line)));
  }
  function snapshot(state: GroupState, group: RecordGroup, access: GroupAccess, invitation?: string): GroupSnapshot {
    const result = publicSnapshot(group, access, invitation);
    if (operational(group) && !group.frozen && options.ordering.group) {
      result.prices = { ...pricesIn(state, group), catalog: capability().priceDisplay(state, group.storeId, group.priceWindow) };
    }
    return result;
  }
  function startWindow(state: GroupState, group: RecordGroup) {
    if (!group.priceWindow && unpaidLines(group).length) group.priceWindow = newPriceWindow(group.storeId, capability().priceCatalog(state, group.storeId), now().getTime());
  }
  function validateTransferPrices(state: GroupState, group: RecordGroup, input: GroupPriceTransfer, rows: GroupCreate["lines"]) {
    if (!rows.length) return;
    if (input.priceRevision && pricesIn(state, group).revision !== input.priceRevision) pricesChanged();
    if (!input.expectedPrices) return;
    const catalog = capability().priceCatalog(state, group.storeId);
    const window = group.priceWindow;
    for (const [lineIndex, line] of rows.entries()) {
      if (line.promotionActivationId) continue;
      const current = window && window.expiresAt > now().getTime()
        ? lockedLinePrice(window, catalog, { line, lineIndex }) : linePrices(catalog, line);
      if (input.expectedPrices[lineIndex] !== (current?.unitCents ?? null)) pricesChanged();
    }
  }
  function limit(state: GroupState, key: string, maximum: number) {
    const limits = state.groupLimits ??= {};
    const instants = (limits[key] ?? []).filter(value => value > now().getTime() - 600000);
    if (instants.length >= maximum) fail("rate_limited", 429, "Troppe richieste. Attendi qualche minuto e riprova.");
    limits[key] = [...instants, now().getTime()];
  }
  function nickname(group?: RecordGroup): string {
    const foods = ["Basilico", "Pomodoro", "Carciofo", "Peperone", "Rosmarino", "Oliva", "Rucola", "Mozzarella"];
    const moods = ["Allegro", "Felice", "Gentile", "Vivace", "Gioioso", "Solare", "Sorridente", "Curioso"];
    const used = new Set(group?.participants.map(person => person.name));
    const names = foods.flatMap(food => moods.map(mood => `${food} ${mood}`));
    const available = names.filter(name => !used.has(name));
    const choices = available.length ? available : names;
    return choices[randomInt(choices.length)]!;
  }
  function records(state: GroupState) {
    return state.groups ??= {};
  }
  function get(state: GroupState, groupId: string) {
    if (state.__context && !state.__context.loadedGroupIds.has(groupId) && !state.__context.createdGroupIds.has(groupId)) throw orderingSelectionError();
    identifier(groupId); const groups = records(state); if (!Object.hasOwn(groups, groupId)) fail("not_found", 404, "Gruppo non disponibile.");
    const group = groups[groupId]; group.payments ??= [];
    Reflect.deleteProperty(group, "deadline"); group.name ??= nickname();
    for (const person of group.participants) if (person.host && group.hostId && !person.actorId) person.actorId = group.hostId;
    return group;
  }
  function pointer(access: GroupAccess, storeId: string) { return hash([scope(access), storeId]); }
  function operational(group: RecordGroup) { return !["submitted", "cancelled"].includes(group.status); }
  function memberships(state: GroupState, access: GroupAccess, storeId: string) {
    return Object.values(records(state)).filter(group => group.storeId === storeId && operational(group) && member(group, access));
  }
  function ensureCurrent(state: GroupState, access: GroupAccess, storeId: string, groupId?: string) {
    if (memberships(state, access, storeId).some(group => group.id !== groupId)) fail("group_conflict", 409, "Lascia o annulla il gruppo corrente prima di entrare in un altro gruppo.");
    if (state.__context && state.__context.pendingIndividualCheckoutOrderIds === undefined) throw orderingSelectionError();
    const pending = state.__context ? state.__context.pendingIndividualCheckoutOrderIds!.length > 0
      : access.actor && Object.values(state.orders).some(order => order.customerId === access.actor!.id && order.storeId === storeId && !order.settlement && !order.submittedAt && order.status === "pending_payment" && ["processing", "requires_action"].includes(order.payment));
    if (pending) fail("checkout_pending", 409, "Recupera il pagamento individuale in corso prima di entrare nel gruppo.");
  }
  function bindIdentity(state: GroupState, group: RecordGroup, access: GroupAccess) {
    const own = member(group, access);
    if (!own || !access.actor || own.actorId) return;
    if (memberships(state, access, group.storeId).some(other => other.id !== group.id)) return;
    own.actorId = access.actor.id; own.name = access.actor.name;
    if (own.host) group.hostId = access.actor.id;
  }
  function needsGroupWrite(group: RecordGroup, access: GroupAccess) {
    const own = member(group, access);
    return !group.name || !group.payments || Object.hasOwn(group, "deadline")
      || group.participants.some(person => person.host && group.hostId && !person.actorId)
      || Boolean(access.actor && own && !own.actorId) || Boolean(group.orderId || group.frozen);
  }
  function contextIn(state: GroupState, access: GroupAccess, storeId: string): GroupContext {
    identifier(storeId); if (!Object.hasOwn(state.stores, storeId)) fail("not_found", 404, "Sede non disponibile.");
    const groups = memberships(state, access, storeId);
    const contexts = state.groupContexts ??= {}; const key = pointer(access, storeId);
    const guestKey = access.capability ? hash([`guest:${hash(access.capability)}`, storeId]) : undefined;
    if (!Object.hasOwn(contexts, key) && guestKey && Object.hasOwn(contexts, guestKey)) contexts[key] = contexts[guestKey];
    const active = groups.find(group => group.id === contexts[key]) ?? groups.find(group => access.actor && group.participants.some(person => person.actorId === access.actor!.id)) ?? groups[0];
    if (active && groups.length === 1) { bindIdentity(state, active, access); contexts[key] = active.id; }
    return { activeId: active?.id ?? null, groups: active ? [snapshot(state, active, access)] : [],
      ...(groups.length > 1 ? { conflicts: groups.filter(group => group.id !== active?.id).map(group => snapshot(state, group, access)) } : {}) };
  }
  function transitionRequest(state: GroupState, access: GroupAccess, groupId: string, operation: "leave" | "cancel", input: { revision: number; idempotencyKey: string }) {
    const requests = state.groupTransitions ??= {};
    const principals = [scope(access), ...(access.capability ? [`guest:${hash(access.capability)}`] : [])];
    const keys = [...new Set(principals)].map(principal => hash([principal, input.idempotencyKey]));
    const fingerprint = hash([operation, groupId, input]);
    const previous = keys.map(key => requests[key]).find(Boolean);
    if (previous && previous.fingerprint !== fingerprint) fail("idempotency_conflict", 409, "Questa richiesta riguarda già un'altra operazione.");
    return { previous, save(paymentIds: string[]) { for (const key of keys) requests[key] = { fingerprint, groupId, paymentIds }; } };
  }
  function finishDepartures(group: RecordGroup) {
    const remaining = group.participants.filter(person => !person.exitPaymentId || group.payments?.find(payment => payment.id === person.exitPaymentId)?.status !== "refunded");
    if (remaining.length !== group.participants.length) { group.participants = remaining; touch(group); }
  }
  function principals(access: GroupAccess): string[] {
    return [...new Set([...(access.actor ? [`actor:${access.actor.id}`] : []), ...(access.capability ? [`guest:${hash(access.capability)}`] : [])])];
  }
  function groupSelection(access: GroupAccess, groupId: string, operation: Extract<OrderingSelection, { kind: "group" }>["operation"], key?: string): Extract<OrderingSelection, { kind: "group" }> {
    const keys = principals(access);
    let collection: OrderingRequestSelection["collection"] | undefined;
    if (operation === "join") collection = "groupJoins";
    if (operation === "transfer") collection = "groupTransfers";
    if (operation === "leave" || operation === "cancel") collection = "groupTransitions";
    if (operation === "refund") collection = "groupRefundRequests";
    const requests: OrderingRequestSelection[] = [];
    if (key && collection) {
      const requestKeys = collection === "groupRefundRequests" ? access.actor ? [hash([access.actor.id, key])] : [] : keys.map(principal => hash([principal, key]));
      for (const requestKey of requestKeys) requests.push({ collection, key: requestKey });
    }
    return { kind: "group", operation, groupId, actorId: access.actor?.id, actorEmail: access.actor?.email, principals: keys, requests, networkKey: access.networkKey };
  }
  async function work<T>(groupId: string, action: (group: RecordGroup, state: GroupState) => T | Promise<T>, selection: OrderingSelection = { kind: "group", operation: "reconcile", groupId }) {
    return repository.transact(async (state: GroupState) => {
      const group = get(state, groupId);
      return action(group, state);
    }, selectionAt(selection, now));
  }
  function cart(group: RecordGroup, details: GroupFulfillment): IndividualCart {
    return { storeId: group.storeId, ...structuredClone(details), lines: group.participants.flatMap(person => person.lines.map(line => ({ ...structuredClone(line), notes: `Per ${person.name}${line.notes ? ` · ${line.notes}` : ""}` }))) };
  }
  function assertPublicLines(state: GroupState, storeId: string, lines: IndividualLine[]) {
    const store = state.stores[storeId];
    if (store && lines.some(line => restrictedLine(store, line))) {
      fail("product_unavailable", 409, "Un prodotto del carrello non è disponibile per gli ordini di gruppo.");
    }
  }
  function pricing(group: RecordGroup): GroupCanonicalContext {
    let index = 0; const context: GroupCanonicalContext = { groupId: group.id, reservationIds: [], lockedLines: [], prepaidCents: 0,
      lineCustomerIds: group.participants.flatMap(person => person.lines.map(() => person.actorId ?? null)),
      ...(group.priceWindow ? { priceWindow: group.priceWindow, priceParticipants: group.participants.flatMap(person => person.lines.map(() => person.id)) } : {}) };
    for (const person of group.participants) {
      const paid = group.payments?.find(payment => payment.participantId === person.id && payment.kind === "share" && payment.status === "paid");
      if (paid?.simulatedCard) context.simulatedPrepaidCents = (context.simulatedPrepaidCents ?? 0) + paid.amountCents;
      if (paid) { (context.prepaidStripeAccounts ??= []).push(paid.stripeAccount ?? null); context.prepaidCents += paid.amountCents; context.reservationIds.push(paid.id); for (let n = 0; n < person.lines.length; n++) context.lockedLines.push({ index: index + n, line: paid.quotedLines[n], recipe: n === 0 ? paid.recipe : {} }); }
      index += person.lines.length;
    }
    return context;
  }
  function updateSettlement(group: RecordGroup, state: GroupState) {
    const orderIds = new Set([group.orderId, ...(group.payments ?? []).map(payment => payment.orderId)].filter((value): value is string => Boolean(value)));
    for (const orderId of orderIds) {
      const order = state.orders[orderId]; if (!order?.settlement) continue;
      const before = stable([order.settlement, order.payment]);
    const charges = (group.payments ?? []).filter(payment => payment.orderId === order.id); const additions = (order.additions ?? []).filter(addition => addition.applied); const sum = (statuses: string[]) => charges.filter(payment => statuses.includes(payment.status)).reduce((value, payment) => value + payment.amountCents, 0);
    order.settlement.refundedCents = sum(["refunded"]) + additions.filter(addition => addition.payment === "refunded").reduce((total, addition) => total + addition.deltaCents, 0); order.settlement.refundedProductCents = charges.filter(payment => payment.status === "refunded").reduce((total, payment) => total + (payment.productCents ?? payment.amountCents), 0) + additions.filter(addition => addition.payment === "refunded").reduce((total, addition) => total + addition.deltaCents, 0); order.settlement.refundPendingCents = sum(["refund_pending"]) + additions.filter(addition => addition.payment === "refund_pending").reduce((total, addition) => total + addition.deltaCents, 0); order.settlement.refundFailedCents = sum(["refund_failed"]) + additions.filter(addition => addition.payment === "refund_failed").reduce((total, addition) => total + addition.deltaCents, 0); order.settlement.paidCents = sum(["paid", "refund_pending", "refund_failed", "refunded"]) + additions.filter(addition => ["paid", "cash_paid", "refunded", "refund_pending", "refund_failed"].includes(addition.payment)).reduce((total, addition) => total + addition.deltaCents, 0);
    if (order.status === "cancelled" || order.simulatedCard && order.settlement.refundedCents === order.quote.totalCents && order.quote.totalCents > 0) order.payment = order.settlement.refundFailedCents ? "refund_failed" : order.settlement.refundPendingCents ? "refund_pending" : order.settlement.refundedCents ? "refunded" : order.payment;
      if (before !== stable([order.settlement, order.payment])) order.revision++;
    }
  }
  function notify(group: RecordGroup, state: GroupState, payment: Charge) {
    if (payment.simulatedCard || !["paid", "refunded", "refund_failed"].includes(payment.status)) return;
    const status = payment.status as "paid" | "refunded" | "refund_failed";
    const notifications = state.groupPaymentNotifications ??= [];
    const notificationId = `${payment.id}:${status}:${payment.refundAttempt ?? 0}`;
    if (notifications.some(event => event.id === notificationId)) return;
    notifications.push({ id: notificationId, groupId: group.id, storeId: group.storeId, payer: { name: payment.actor.name, email: payment.actor.email }, participantName: payment.participantName ?? "", amountCents: payment.amountCents, status, occurredAt: now().toISOString(), lines: structuredClone(payment.quotedLines), attempt: payment.refundAttempt ?? 0 });
  }
  async function settleCharge(groupId: string, paymentId: string): Promise<ProviderPayment | undefined> {
    const existing = inFlight.get(paymentId); if (existing) return existing;
    const task = (async () => {
      const charge = await work(groupId, group => structuredClone(group.payments!.find(payment => payment.id === paymentId)));
      if (!charge || !["processing", "requires_action"].includes(charge.status) || charge.method === "cash") return;
      let remote: ProviderPayment;
      try {
        remote = charge.providerId ? await provider().read(charge.providerId) : await provider().create({ orderId: groupId, totalCents: charge.amountCents, key: charge.key, ...(charge.wallet ? { wallet: charge.wallet } : {}), reservedAt: charge.reservedAt, ...(charge.stripeAccount ? { stripeAccount: charge.stripeAccount } : {}) });
        if (charge.expiresAt && Date.parse(charge.expiresAt) <= now().getTime() && ["processing", "requires_action"].includes(remote.status)) remote = await provider().cancel(remote.id);
      } catch (failure) {
        options.diagnostics?.report(failure, { operation: "group_payment", code: "payment_uncertain", provider: "stripe", category: "dependency", orderId: groupId });
        if (failure && typeof failure === "object" && "definitive" in failure && failure.definitive === true) await work(groupId, (group, state) => { const current = group.payments!.find(payment => payment.id === paymentId)!; current.status = "failed"; delete state.groupReservations?.[current.id]; touch(group); });
        return;
      }
      await work(groupId, (group, state) => {
        const current = group.payments!.find(payment => payment.id === paymentId)!; if (!["processing", "requires_action"].includes(current.status)) return;
        const status = remote.status === "cancelled" ? "failed" : remote.status; const changed = current.status !== status || current.providerId !== remote.id;
        current.providerId = remote.id; current.status = status; if (status === "paid") delete current.expiresAt; if (status === "failed") delete state.groupReservations?.[current.id]; if (changed) { touch(group); if (status === "paid") notify(group, state, current); }
      });
      return remote;
    })();
    inFlight.set(paymentId, task); try { return await task; } finally { inFlight.delete(paymentId); }
  }
  async function settleRefund(groupId: string, paymentId: string) {
    const original = await work(groupId, group => structuredClone(group.payments!.find(payment => payment.id === paymentId)));
    if (!original || original.status !== "refund_pending" || !original.providerId || original.method === "cash") return;
    try {
      const result = original.refundId ? await provider().readRefund(original.refundId) : await provider().refund({ intentId: original.providerId, amountCents: original.amountCents, key: original.refundKey! });
      await work(groupId, (group, state) => {
        const current = group.payments!.find(payment => payment.id === paymentId)!; if (current.refundKey !== original.refundKey || current.status !== "refund_pending") return;
        const status = result.status === "succeeded" ? "refunded" : result.status === "failed" ? "refund_failed" : "refund_pending";
        if (current.refundId !== result.id || current.status !== status) {
          current.refundId = result.id; current.status = status; touch(group); finishDepartures(group); notify(group, state, current); updateSettlement(group, state);
        }
      });
    } catch (failure) {
      options.diagnostics?.report(failure, { operation: "group_refund", code: "payment_uncertain", provider: "stripe", category: "dependency", orderId: groupId });
      if (failure && typeof failure === "object" && "definitive" in failure && failure.definitive === true) await work(groupId, (group, state) => { const current = group.payments!.find(payment => payment.id === paymentId)!; if (current.refundKey === original.refundKey) { current.status = "refund_failed"; touch(group); notify(group, state, current); updateSettlement(group, state); } });
    }
  }
  function refundRequest(state: GroupState, principal: string, groupId: string, input: { paymentId?: string; idempotencyKey: string; cashReturned?: boolean }) {
    const requests = state.groupRefundRequests ??= {}; const key = hash([principal, input.idempotencyKey]); const fingerprint = hash([groupId, input.paymentId ?? null, Boolean(input.cashReturned)]);
    const previous = requests[key]; if (previous && previous.fingerprint !== fingerprint) fail("idempotency_conflict", 409, "Questa richiesta riguarda già un altro rimborso.");
    return { previous, save(paymentIds: string[]) { requests[key] = { fingerprint, paymentIds }; } };
  }
  function requestRefund(group: RecordGroup, state: GroupState, payment: Charge, cashReturned: boolean, retainParticipant = false) {
    if (["refunded", "refund_pending"].includes(payment.status)) return;
    if (!["paid", "refund_failed"].includes(payment.status)) fail("checkout_pending", 409, "Attendi la conferma del pagamento.");
    if (payment.method === "cash" ? !cashReturned : !payment.simulatedCard && !payment.providerId) invalid();
    const previousFailed = payment.status === "refund_failed";
    payment.status = payment.method === "cash" || payment.simulatedCard ? "refunded" : "refund_pending"; payment.refundAttempt = (payment.refundAttempt ?? 0) + 1;
    if (!payment.refundKey || previousFailed) payment.refundKey = `group-refund:${randomBytes(32).toString("base64url")}`;
    if (previousFailed) delete payment.refundId;
    delete state.groupReservations?.[payment.id];
    if (!retainParticipant && group.status !== "submitted" && payment.kind === "share") { const person = group.participants.find(person => person.id === payment.participantId); if (person?.host) person.lines = []; else group.participants = group.participants.filter(person => person.id !== payment.participantId); }
    if (group.status === "closed") group.status = "open";
    touch(group); if (payment.simulatedCard) finishDepartures(group); else if (payment.method === "cash") notify(group, state, payment); updateSettlement(group, state);
  }
  function cancelGroup(group: RecordGroup, state: GroupState): string[] {
    if (group.status === "submitted") fail("forbidden", 403, "L’ordine è già stato inviato: usa la gestione dell’ordine.");
    if (group.frozen && !group.checkoutCompleted || group.payments?.some(payment => ["processing", "requires_action"].includes(payment.status))) fail("checkout_pending", 409, "Recupera i pagamenti in verifica prima di annullare il gruppo.");
    const payments = group.payments!.filter(payment => ["paid", "refund_failed", "refund_pending", "refunded"].includes(payment.status));
    group.status = "cancelled";
    for (const payment of payments) requestRefund(group, state, payment, false, true);
    for (const person of group.participants) { person.lines = []; delete person.exitPaymentId; }
    for (const key of Object.keys(state.groupContexts ?? {})) if (state.groupContexts![key] === group.id) state.groupContexts![key] = null;
    touch(group);
    return payments.map(payment => payment.id);
  }
  async function synchronize(groupId: string, result: IndividualCheckoutResult, canonicalKey: string) {
    await work(groupId, (group, state) => {
      if (!group.frozen || group.canonicalKey !== canonicalKey) return;
      if (result.order.method === "external") fail("invalid_input", 400, "Pagamento esterno non previsto nei gruppi.");
      if (result.order.status === "cancelled" && result.order.payment === "failed") {
        if (result.order.simulatedCard) (group.declinedSimulations ??= []).push({ actorId: group.frozen.actor.id,
          key: group.frozen.input.idempotencyKey, digest: hash(group.frozen.input), orderId: result.order.id });
        group.status = "open"; (group.previousOrderIds ??= []).push(result.order.id); delete group.frozen; delete group.orderId; group.canonicalKey = `group:${randomBytes(32).toString("base64url")}`;
        for (const payment of group.payments!.filter(payment => payment.kind === "share" && payment.status === "paid")) { state.groupReservations ??= {}; state.groupReservations[payment.id] = { storeId: group.storeId, recipe: structuredClone(payment.recipe) }; }
        touch(group); return;
      }
      group.orderId = result.order.id; if (!result.order.submittedAt) return;
      if (group.status !== "submitted") { group.status = "submitted"; touch(group); }
      const firstSubmission = !group.checkoutCompleted;
      group.checkoutCompleted = true;
      for (const payment of group.payments!.filter(payment => payment.kind === "share" && payment.status === "paid" && group.participants.some(person => person.id === payment.participantId))) payment.orderId = result.order.id;
      if (firstSubmission && !group.payments!.some(payment => payment.kind === "balance" && payment.orderId === result.order.id)) {
        let offset = 0;
        for (const person of group.participants) {
          const paid = group.payments!.some(payment => payment.kind === "share" && payment.participantId === person.id && payment.status === "paid");
          const rows = result.order.quote.lines.slice(offset, offset + person.lines.length);
          let amountCents = paid ? 0 : rows.reduce((total, row, index) => total + (result.order.quote.promotions?.lines[offset + index]?.netCents ?? row.unitCents * row.quantity), 0);
          const productCents = amountCents;
          if (person.host) amountCents += result.order.quote.deliveryCents;
          if (amountCents > 0) group.payments!.push({ ...(result.order.simulatedCard ? { simulatedCard: true } : {}), id: id(), participantId: person.id, participantName: person.name, amountCents, status: result.order.method === "cash" && result.order.payment !== "cash_paid" ? "processing" : "paid", method: result.order.method, actor: structuredClone(group.frozen.actor), key: "", clientKey: "", kind: "balance", orderId: result.order.id, productCents, recipe: {}, quotedLines: structuredClone(rows), ...(result.order.providerIntentId ? { providerId: result.order.providerIntentId } : {}) });
          offset += person.lines.length;
        }
      }
      updateSettlement(group, state);
    }, { kind: "group", operation: "settlement", groupId, orderId: result.order.id });
  }
  function selectAttempt(group: RecordGroup) {
    if (!group.frozen) fail("not_found", 404, "Nessun checkout da recuperare.");
    const frozen = structuredClone(group.frozen);
    // Older pending checkouts recover the original paid shares, never the current merchant account.
    const currentPricing = pricing(group);
    const prepaidStripeAccounts = frozen.pricing.prepaidStripeAccounts ?? currentPricing.prepaidStripeAccounts;
    if (prepaidStripeAccounts) frozen.pricing.prepaidStripeAccounts = structuredClone(prepaidStripeAccounts);
    frozen.pricing.lineCustomerIds ??= currentPricing.lineCustomerIds;
    return { frozen, canonicalKey: group.canonicalKey };
  }
  async function submit(groupId: string, selected?: ReturnType<typeof selectAttempt>) {
    const { frozen, canonicalKey } = selected ?? await work(groupId, selectAttempt);
    // A redacted cart no longer matches the original idempotency digest.
    if (frozen.inputDigest) {
      const closed = await work(groupId, (group, state) => {
        if (group.canonicalKey !== canonicalKey) return;
        const order = group.orderId && state.orders[group.orderId];
        if (order && order.settlement?.groupId === groupId
          && (order.status === "completed" || order.status === "cancelled")) return operationalOrderView(structuredClone(order));
      });
      if (closed) return { order: closed };
    }
    try {
      const result = await capability().checkout(frozen.actor, { cart: frozen.cart, fingerprint: frozen.input.fingerprint, phone: frozen.input.phone, method: frozen.input.method, ...(frozen.input.simulation ? { simulation: frozen.input.simulation } : {}), idempotencyKey: canonicalKey }, frozen.pricing);
      await synchronize(groupId, result, canonicalKey); return result;
    } catch (failure) {
      const status = failure && typeof failure === "object" && "statusCode" in failure ? failure.statusCode : undefined;
      if (typeof status === "number" && status >= 400 && status < 500) await work(groupId, (group, state) => {
        if (group.canonicalKey !== canonicalKey || state.idempotency[JSON.stringify([frozen.actor.id, canonicalKey])]) return;
        delete group.frozen; group.status = "open"; group.canonicalKey = `group:${randomBytes(32).toString("base64url")}`; touch(group);
      });
      throw failure;
    }
  }
  async function refundCancelled(orderId: string) {
    const groupId = await repository.transact((state: GroupState) => Object.values(records(state)).find(group => group.orderId === orderId || group.previousOrderIds?.includes(orderId))?.id, selectionAt({ kind: "order", operation: "refund", orderId }, now)); if (!groupId) return;
    const paymentIds = await work(groupId, (group, state) => { const order = state.orders[orderId]; if (order?.status !== "cancelled") return [];
      if (!order.submittedAt && order.providerIntentId && (order.settlement?.remainingCents ?? 0) > 0 && !group.payments!.some(payment => payment.orderId === orderId)) {
        const own = group.participants.find(person => person.host)!;
        group.payments!.push({ id: id(), participantId: own.id, participantName: own.name, amountCents: order.settlement!.remainingCents, status: "paid", method: "card", actor: { id: order.customerId, name: order.contact.name, email: order.contact.email }, key: "", clientKey: "", kind: "balance", orderId, recipe: {}, quotedLines: structuredClone(order.quote.lines), providerId: order.providerIntentId });
      }
      const attempts = group.orderRefundAttempts ??= {}; const retryFailed = order.refundAttempt > (attempts[orderId] ?? 0); attempts[orderId] = order.refundAttempt;
      for (const payment of group.payments!.filter(payment => payment.orderId === orderId && (payment.status === "paid" || (retryFailed && payment.status === "refund_failed")) && payment.method !== "cash")) requestRefund(group, state, payment, false); return group.payments!.filter(payment => payment.status === "refund_pending").map(payment => payment.id); }, { kind: "group", operation: "settlement", groupId, orderId: orderId });
    for (const paymentId of paymentIds) await settleRefund(groupId, paymentId);
    await work(groupId, (group, state) => updateSettlement(group, state), { kind: "group", operation: "settlement", groupId, orderId: orderId });
  }
  function applyCollectedCash(group: RecordGroup, state: GroupState) {
    if (!group.orderId || state.orders[group.orderId]?.payment !== "cash_paid") return;
    let updated = false;
    for (const payment of group.payments!.filter(item => item.method === "cash" && item.status === "processing")) {
      payment.status = "paid"; updated = true;
    }
    if (updated) touch(group);
    updateSettlement(group, state);
  }
  options.ordering.group?.attach({ refundOrder: refundCancelled, currentAttempt: (state: GroupState, groupId, key) => {
    const group = state.groups?.[groupId];
    return !!group?.frozen && group.canonicalKey === key;
  } });
  const service: GroupOrderingService = {
    context: async (access, storeId) => {
      const inspect = repository.read ?? repository.transact;
      const current = await inspect((state: GroupState) => {
        identifier(storeId); if (!Object.hasOwn(state.stores, storeId)) fail("not_found", 404, "Sede non disponibile.");
        const groups = memberships(state, access, storeId);
        const key = pointer(access, storeId);
        const guestKey = access.capability && hash([`guest:${hash(access.capability)}`, storeId]);
        const copyGuest = guestKey && !Object.hasOwn(state.groupContexts ?? {}, key) && Object.hasOwn(state.groupContexts ?? {}, guestKey);
        const updatePointer = groups.length === 1 && state.groupContexts?.[key] !== groups[0].id;
        if (repository.read && !copyGuest && !updatePointer && !groups.some(group => needsGroupWrite(group, access))) {
          return { ready: true, context: contextIn(state, access, storeId) } as const;
        }
        return { ready: false, ids: groups.map(group => group.id) } as const;
      }, selectionAt({ kind: "group-context", operation: "context", storeId, actorId: access.actor?.id, actorEmail: access.actor?.email, principals: principals(access) }, now));
      if (current.ready) return current.context;
      for (const groupId of current.ids) await service.read(access, groupId);
      return repository.transact((state: GroupState) => contextIn(state, access, storeId), selectionAt({ kind: "group-context", operation: "context", storeId, actorId: access.actor?.id, actorEmail: access.actor?.email, principals: principals(access) }, now));
    },
    assertIndividualCart: async (access, storeId) => repository.transact((state: GroupState) => {
      if (!access.actor && !access.capability) return;
      const context = contextIn(state, access, storeId);
      if (context.activeId || context.conflicts?.length) fail("group_conflict", 409, "Il carrello appartiene al gruppo corrente. Riapri il carrello per continuare.");
    }, selectionAt({ kind: "group-context", operation: "assert-individual", storeId, actorId: access.actor?.id, actorEmail: access.actor?.email, principals: principals(access) }, now)),
    leave: async (access, groupId, input) => {
      validateGroupInput("leave", input);
      const transfer = await work(groupId, (group, state) => {
        const request = transitionRequest(state, access, groupId, "leave", input);
        if (request.previous) return { storeId: group.storeId, paymentIds: request.previous.paymentIds };
        const own = member(group, access);
        if (!own || own.host) fail("forbidden", 403, "Solo un invitato può lasciare il gruppo. Il creatore può annullarlo.");
        editable(group); expected(group, input.revision);
        if (group.payments!.some(payment => payment.participantId === own.id && ["processing", "requires_action"].includes(payment.status))) fail("checkout_pending", 409, "Recupera il pagamento in corso prima di lasciare il gruppo.");
        const payment = [...group.payments!].reverse().find(payment => payment.participantId === own.id && ["paid", "refund_pending", "refund_failed"].includes(payment.status));
        if (payment) {
          if (payment.actor.id !== access.actor?.id) fail("forbidden", 403, "Accedi con l’account che ha pagato la quota per richiedere il rimborso.");
          own.exitPaymentId = payment.id;
          requestRefund(group, state, payment, false, true);
          request.save([payment.id]);
        } else {
          group.participants = group.participants.filter(person => person.id !== own.id); touch(group); request.save([]);
        }
        return { storeId: group.storeId, paymentIds: payment ? [payment.id] : [] };
      }, groupSelection(access, groupId, "leave", input.idempotencyKey));
      for (const paymentId of transfer.paymentIds) await settleRefund(groupId, paymentId);
      return repository.transact((state: GroupState) => contextIn(state, access, transfer.storeId), selectionAt({ kind: "group-context", operation: "context", storeId: transfer.storeId, actorId: access.actor?.id, actorEmail: access.actor?.email, principals: principals(access) }, now));
    },
    cancel: async (access, groupId, input) => {
      validateGroupInput("cancel", input);
      const paymentIds = await work(groupId, (group, state) => {
        const request = transitionRequest(state, access, groupId, "cancel", input);
        if (request.previous) return request.previous.paymentIds;
        requireHost(group, access);
        bindIdentity(state, group, access);
        if (group.status === "submitted") fail("forbidden", 403, "L’ordine è già stato inviato: usa la gestione dell’ordine.");
        if (group.status !== "cancelled") editable(group);
        expected(group, input.revision);
        const ids = cancelGroup(group, state); request.save(ids); return ids;
      }, groupSelection(access, groupId, "cancel", input.idempotencyKey));
      for (const paymentId of paymentIds) await settleRefund(groupId, paymentId);
      return work(groupId, (group, state) => snapshot(state, group, access), groupSelection(access, groupId, "cancel", input.idempotencyKey));
    },
    create: async (access, input) => {
      validateGroupInput("create", input);
      const plannedGroupId = id(); const plannedParticipantId = id();
      const creationSelection: OrderingSelection = { kind: "group-context", operation: "create", storeId: input.storeId,
        actorId: access.actor?.id, actorEmail: access.actor?.email, principals: principals(access), creationKey: input.idempotencyKey,
        requests: input.priceToken ? [{ collection: "cartPriceWindows", key: priceWindowKey(input.storeId, input.priceToken) }] : [],
        networkKey: access.networkKey, offerActivationIds: input.lines.flatMap(line => line.promotionActivationId ? [line.promotionActivationId] : []), creates: [{ collection: "groups", id: plannedGroupId }, { collection: "participants", id: plannedParticipantId, ownerId: plannedGroupId }] };
      return repository.transact((state: GroupState) => {
        scope(access); if (!Object.hasOwn(state.stores, input.storeId)) fail("not_found", 404, "Sede non disponibile.");
        const previous = Object.values(records(state)).find(group => group.storeId === input.storeId && group.creationKey === input.idempotencyKey && member(group, access)?.host);
        if (previous) { if (previous.creationHash !== hash(input)) fail("idempotency_conflict", 409, "Questa richiesta crea già un altro carrello."); return snapshot(state, previous, access); }
        checkCoordinateAge(input.fulfillment);
        requireRestaurantOrderAccess(state, input.storeId);
        ensureCurrent(state, access, input.storeId);
        assertPublicLines(state, input.storeId, input.lines);
        limit(state, `create:${scope(access)}`, 5);
        if (access.networkKey) limit(state, `create-network:${access.networkKey}`, 100);
        const groupId = plannedGroupId; const inviteToken = token();
        const group: RecordGroup = { id: groupId, createdAt: now().toISOString(), name: nickname(), storeId: input.storeId, hostId: access.actor?.id, revision: 1, status: "open", inviteToken, inviteHash: hash(inviteToken), canonicalKey: `group:${randomBytes(32).toString("base64url")}`, creationKey: input.idempotencyKey, creationHash: hash(input), ...(input.fulfillment ? { fulfillment: structuredClone(input.fulfillment) } : {}), participants: [{ id: plannedParticipantId, name: access.actor?.name ?? nickname(), host: true, lines: structuredClone(input.lines), ...(access.actor ? { actorId: access.actor.id } : {}), ...(access.capability ? { capabilityHash: hash(access.capability) } : {}) }], payments: [] };
        identifier(group.id); if (Object.hasOwn(records(state), group.id)) fail("revision_conflict", 409, "Riprova la creazione.");
        if (input.priceToken && input.lines.length) {
          const window = state.cartPriceWindows?.[priceWindowKey(input.storeId, input.priceToken)];
          if (!window || window.firstOffer || now().getTime() >= window.expiresAt) return pricesChanged();
          group.priceWindow = structuredClone(window);
          const catalog = capability().priceCatalog(state, input.storeId);
          for (const [lineIndex, line] of input.lines.entries()) {
            if (line.promotionActivationId) continue;
            const reviewed = lockedLinePrice(window, catalog, { line, lineIndex });
            if (!reviewed) return pricesChanged();
            transferReviewedPrice(group.priceWindow, { line, lineIndex }, plannedParticipantId);
          }
          delete state.cartPriceWindows![priceWindowKey(input.storeId, input.priceToken)];
        } else startWindow(state, group);
        records(state)[group.id] = group; state.groupContexts ??= {}; state.groupContexts[pointer(access, input.storeId)] = group.id; return snapshot(state, group, access);
      }, selectionAt(creationSelection, now));
    },
    read: async (access, groupId, inviteToken) => {
      if (repository.read) {
        const current = await repository.read((state: GroupState) => {
          identifier(groupId);
          // Legacy normalization and guest-to-actor binding remain atomic writes.
          const groups = state.groups ?? {};
          if (!Object.hasOwn(groups, groupId)) fail("not_found", 404, "Gruppo non disponibile.");
          const group = groups[groupId];
          if (needsGroupWrite(group, access)) return null;
          return { value: snapshot(state, group, access, inviteToken) };
        }, selectionAt(groupSelection(access, groupId, "read"), now));
        if (current) return current.value;
      }
      const currentOrder = await work(groupId, (group, state) => { bindIdentity(state, group, access); snapshot(state, group, access, inviteToken); const orderId = group.orderId ?? (group.frozen && state.idempotency[JSON.stringify([group.frozen.actor.id, group.canonicalKey])]?.orderId); return { order: orderId ? state.orders[orderId] : undefined, canonicalKey: group.canonicalKey }; }, groupSelection(access, groupId, "read"));
      if (currentOrder.order) await synchronize(groupId, { order: currentOrder.order }, currentOrder.canonicalKey);
      return work(groupId, (group, state) => snapshot(state, group, access, inviteToken), groupSelection(access, groupId, "read"));
    },
    join: async (access, groupId, input) => {
      validateGroupInput("join", input);
      return work(groupId, (group, state) => {
        scope(access); if (!matches(input.inviteToken, group.inviteHash)) fail("forbidden", 403, "Invito non valido.");
        const requests = state.groupJoins ??= {};
        const principals = [...new Set([scope(access), ...(access.capability ? [`guest:${hash(access.capability)}`] : [])])];
        const keys = input.idempotencyKey ? principals.map(principal => hash([principal, input.idempotencyKey])) : [];
        const fingerprint = hash([groupId, input]);
        const previousRequest = keys.map(key => requests[key]).find(Boolean);
        if (previousRequest) {
          if (previousRequest.fingerprint !== fingerprint) fail("idempotency_conflict", 409, "Questa richiesta riguarda già un altro ingresso.");
          if (!group.participants.some(person => person.id === previousRequest.participantId)) fail("invalid_transition", 409, "Questa partecipazione è terminata. Riapri il link per entrare nuovamente.");
          bindIdentity(state, group, access);
          return snapshot(state, group, access);
        }
        const previous = member(group, access);
        if (previous) {
          if (input.lines?.length) fail("invalid_transition", 409, "Sei già nel gruppo: conferma il trasferimento delle nuove scelte nel carrello corrente.");
          for (const key of keys) requests[key] = { fingerprint, groupId, participantId: previous.id };
          bindIdentity(state, group, access); return snapshot(state, group, access);
        }
        ensureCurrent(state, access, group.storeId, group.id);
        editable(group); if (group.status !== "open") fail("group_closed", 409, "Il carrello è chiuso alle nuove scelte.");
        limit(state, `join:${scope(access)}`, 100);
        if (access.networkKey) limit(state, `join-network:${access.networkKey}`, 500);
        if (group.participants.length >= 100 || group.participants.reduce((sum, person) => sum + person.lines.length, input.lines?.length ?? 0) > 100) invalid();
        assertPublicLines(state, group.storeId, input.lines ?? []);
        validateTransferPrices(state, group, input, input.lines ?? []);
        const startsPricing = unpaidLines(group).length === 0;
        const participantId = id();
        group.participants.push({ id: participantId, name: access.actor?.name ?? nickname(group), host: false, lines: structuredClone(input.lines ?? []), ...(access.actor ? { actorId: access.actor.id } : {}), ...(access.capability ? { capabilityHash: hash(access.capability) } : {}) });
        for (const key of keys) requests[key] = { fingerprint, groupId, participantId };
        if (startsPricing) startWindow(state, group);
        touch(group); state.groupContexts ??= {}; state.groupContexts[pointer(access, group.storeId)] = group.id; return snapshot(state, group, access);
      }, { ...groupSelection(access, groupId, "join", input.idempotencyKey), offerActivationIds: input.lines?.flatMap(line => line.promotionActivationId ? [line.promotionActivationId] : []) });
    },
    transfer: async (access, groupId, input) => {
      validateGroupInput("transfer", input);
      return work(groupId, (group, state) => {
        const keys = [...new Set([scope(access), ...(access.capability ? [`guest:${hash(access.capability)}`] : [])])].map(principal => hash([principal, input.idempotencyKey]));
        const requests = state.groupTransfers ??= {}; const fingerprint = hash([groupId, input]);
        const previous = keys.map(key => requests[key]).find(Boolean);
        if (previous) {
          if (previous.fingerprint !== fingerprint) fail("idempotency_conflict", 409, "Questa richiesta trasferisce già altre scelte.");
          if (!group.participants.some(person => person.id === previous.participantId)) fail("invalid_transition", 409, "La partecipazione del trasferimento è terminata.");
          bindIdentity(state, group, access); return snapshot(state, group, access);
        }
        const own = member(group, access); if (!own) fail("forbidden", 403, "Entra nel gruppo prima di trasferire le scelte.");
        ensureCurrent(state, access, group.storeId, group.id); editable(group); expected(group, input.revision);
        if (!own.host && group.status !== "open") fail("group_closed", 409, "Il carrello è chiuso alle nuove scelte.");
        if (busyCharge(group, own.id)) fail("checkout_pending", 409, "Le scelte pagate o con pagamento in corso non si modificano.");
        if (!input.lines.length || group.participants.reduce((count, person) => count + person.lines.length, input.lines.length) > 100) invalid();
        assertPublicLines(state, group.storeId, input.lines);
        validateTransferPrices(state, group, input, input.lines);
        const startsPricing = unpaidLines(group).length === 0;
        bindIdentity(state, group, access);
        own.lines.push(...structuredClone(input.lines));
        if (startsPricing) startWindow(state, group);
        touch(group);
        for (const key of keys) requests[key] = { fingerprint, participantId: own.id };
        return snapshot(state, group, access);
      }, { ...groupSelection(access, groupId, "transfer", input.idempotencyKey), offerActivationIds: input.lines.flatMap(line => line.promotionActivationId ? [line.promotionActivationId] : []) });
    },
    rename: async (access, groupId, input) => {
      validateGroupInput("rename", input); return work(groupId, (group, state) => {
        if (access.actor) fail("forbidden", 403, "Il nome dell’account si modifica dal profilo.");
        const own = member(group, access); if (!own) fail("forbidden", 403, "Entra nel carrello per cambiare nome.");
        editable(group); expected(group, input.revision); own.name = input.name.trim(); touch(group); return snapshot(state, group, access);
      }, groupSelection(access, groupId, "rename"));
    },
    replaceLines: async (access, groupId, input) => {
      validateGroupInput("replaceLines", input); return work(groupId, (group, state) => {
        const own = member(group, access); if (!own || (!own.host && own.id !== input.participantId)) fail("forbidden", 403, "Puoi modificare solo le tue scelte.");
        ensureCurrent(state, access, group.storeId, group.id);
        bindIdentity(state, group, access);
        editable(group); expected(group, input.revision); if (!own.host && group.status !== "open") fail("group_closed", 409, "Il carrello è chiuso alle nuove scelte.");
        const target = group.participants.find(person => person.id === input.participantId); if (!target) fail("not_found", 404, "Partecipante non disponibile.");
        if (busyCharge(group, target.id)) fail("checkout_pending", 409, "Le scelte pagate o con pagamento in corso non si modificano.");
        if (group.participants.reduce((sum, person) => sum + (person === target ? input.lines.length : person.lines.length), 0) > 100) invalid();
        assertPublicLines(state, group.storeId, input.lines);
        const startsPricing = unpaidLines(group).length === 0;
        if (startsPricing && !group.priceWindow) validateTransferPrices(state, group, input, input.lines);
        target.lines = structuredClone(input.lines);
        if (startsPricing) startWindow(state, group);
        touch(group); return snapshot(state, group, access);
      }, { ...groupSelection(access, groupId, "edit"), offerActivationIds: input.lines.flatMap(line => line.promotionActivationId ? [line.promotionActivationId] : []) });
    },
    removeParticipant: async (access, groupId, input) => {
      validateGroupInput("removeParticipant", input); return work(groupId, (group, state) => {
        requireHost(group, access); editable(group); expected(group, input.revision);
        ensureCurrent(state, access, group.storeId, group.id);
        bindIdentity(state, group, access);
        const target = group.participants.find(person => person.id === input.participantId); if (!target) fail("not_found", 404, "Partecipante non disponibile.");
        if (target.host) invalid(); if (busyCharge(group, target.id)) fail("checkout_pending", 409, "Non puoi rimuovere una quota pagata o in verifica.");
        group.participants = group.participants.filter(person => person.id !== target.id); touch(group); return snapshot(state, group, access);
      }, groupSelection(access, groupId, "edit"));
    },
    close: async (access, groupId, input) => { validateGroupInput("close", input); return work(groupId, (group, state) => { requireHost(group, access); ensureCurrent(state, access, group.storeId, group.id); bindIdentity(state, group, access); editable(group); expected(group, input.revision); if (group.status === "open") { group.status = "closed"; touch(group); } return snapshot(state, group, access); }, groupSelection(access, groupId, "close")); },
    prices: async (access, groupId, input) => {
      validateGroupInput("prices", input);
      return work(groupId, (group, state) => {
        const own = member(group, access); if (!own) fail("forbidden", 403, "Entra nel carrello per verificare i prezzi.");
        editable(group);
        const before = pricesIn(state, group);
        if (before.revision !== input.revision) pricesChanged();
        const catalog = capability().priceCatalog(state, group.storeId);
        const instant = now().getTime();
        const current = group.priceWindow;
        if (input.action === "extend" && current && before.canExtend) {
          current.expiresAt += PRICE_EXTENSION_MS;
          current.extended = true;
        } else if (input.action === "renew" && unpaidLines(group).length && (!current || instant >= current.expiresAt)) {
          if (before.changes.some(change => change.currentUnitCents === null)) pricesChanged();
          group.priceWindow = newPriceWindow(group.storeId, catalog, instant);
        } else if (input.action === "review" && current && instant < current.expiresAt) {
          if (!own.host && input.participantId !== own.id) fail("forbidden", 403, "Puoi verificare solo le tue scelte.");
          const entry = unpaidLines(group).find(line => line.participantId === input.participantId && line.lineIndex === input.lineIndex);
          if (!entry || !before.changes.some(change => change.participantId === entry.participantId && change.lineIndex === entry.lineIndex && change.structural)
            || !reviewPriceLine(current, catalog, entry)) pricesChanged();
        } else pricesChanged();
        touch(group);
        return snapshot(state, group, access);
      }, groupSelection(access, groupId, "prices"));
    },
    quote: async (access, groupId, input) => {
      validateGroupInput("quote", input);
      checkCoordinateAge(input.fulfillment);
      const prepare=capability().prepareRoads;
      const roads=prepare && input.fulfillment.mode==="delivery" ? await prepare(await work(groupId,group=>{
        requireHost(group,access);if(!access.actor)fail("unauthorized",401,"Accedi per confermare l'ordine.");editable(group);expected(group,input.revision);
        return cart(group,input.fulfillment);
      },groupSelection(access,groupId,"quote"))) : undefined;
      return work(groupId, (group, state) => {
        requireHost(group, access); if (!access.actor) fail("unauthorized", 401, "Accedi per confermare l'ordine."); editable(group); expected(group, input.revision);
        ensureCurrent(state, access, group.storeId, group.id);
        bindIdentity(state, group, access);
        if (group.participants.some(person => person.exitPaymentId)) fail("checkout_pending", 409, "Attendi l’esito delle uscite e dei rimborsi in corso.");
        if (group.payments!.some(payment => ["processing", "requires_action"].includes(payment.status))) fail("checkout_pending", 409, "Attendi o recupera i pagamenti in verifica.");
        if (!group.priceWindow && unpaidLines(group).length) pricesChanged();
        const context = pricing(group); const result = capability().quote(state, cart(group, input.fulfillment), context, access.actor,roads);
        group.fulfillment = structuredClone(input.fulfillment); group.confirmed = { revision: group.revision, fingerprint: result.quote.fingerprint, fulfillmentHash: hash(input.fulfillment) };
        return { revision: group.revision, quote: result.quote, prepaidCents: context.prepaidCents, remainingCents: result.quote.totalCents - context.prepaidCents };
      }, groupSelection(access, groupId, "quote"));
    },
    checkout: async (access, groupId, input) => {
      validateGroupInput("checkout", input);
      const documents = access.actor && await capability().customerDocuments?.read(access.actor.id);
      const selected = await work(groupId, (group, state) => {
        requireHost(group, access); if (!access.actor) fail("unauthorized", 401, "Accedi per confermare l'ordine.");
        ensureCurrent(state, access, group.storeId, group.id);
        bindIdentity(state, group, access);
        const declined = group.declinedSimulations?.find(item => item.actorId === access.actor?.id && item.key === input.idempotencyKey);
        if (declined) {
          if (declined.digest !== hash(input)) fail("idempotency_conflict", 409, "Recupera il tentativo già in corso.");
          return { declinedId: declined.orderId };
        }
        if (group.frozen) { if ((group.frozen.inputDigest ?? hash(group.frozen.input)) !== hash(input)) fail("idempotency_conflict", 409, "Recupera il tentativo già in corso."); return selectAttempt(group); }
        if (documents) requireCurrentDocuments(documents);
        checkCoordinateAge(input.fulfillment);
        editable(group); expected(group, input.revision);
        if (group.participants.some(person => person.exitPaymentId)) fail("checkout_pending", 409, "Attendi l’esito delle uscite e dei rimborsi in corso.");
        if (group.payments!.some(payment => ["processing", "requires_action"].includes(payment.status))) fail("checkout_pending", 409, "Attendi la conferma delle quote.");
        if (!group.confirmed || group.confirmed.revision !== group.revision || group.confirmed.fingerprint !== input.fingerprint || group.confirmed.fulfillmentHash !== hash(input.fulfillment)) fail("price_changed", 409, "Verifica nuovamente il totale.");
        if (unpaidLines(group).length && (!group.priceWindow || now().getTime() >= group.priceWindow.expiresAt)) pricesChanged();
        requireRestaurantOrderAccess(state, group.storeId);
        group.frozen = { input: structuredClone(input), cart: cart(group, input.fulfillment), actor: structuredClone(access.actor), pricing: pricing(group) };
        return selectAttempt(group);
      }, groupSelection(access, groupId, "checkout"));
      if ("declinedId" in selected) return readOrdering(repository, state => {
        const order = state.orders[selected.declinedId];
        if (!order?.simulatedCard || order.customerId !== access.actor?.id || order.settlement?.groupId !== groupId) fail("not_found", 404, "Nessun checkout da recuperare.");
        return { order: operationalOrderView(structuredClone(order)) };
      }, selectionAt({ kind: "order", operation: "read", orderId: selected.declinedId }, now));
      return submit(groupId, selected);
    },
    recover: async (access, groupId) => {
      const selected = await work(groupId, group => {
        requireHost(group, access);
        if (!access.actor) fail("unauthorized", 401, "Accedi per recuperare l'ordine.");
        return selectAttempt(group);
      }, groupSelection(access, groupId, "recover"));
      return submit(groupId, selected);
    },
    payShare: async (access, groupId, input) => {
      validateGroupInput("payShare", input); if (!access.actor) fail("unauthorized", 401, "Accedi per pagare la tua quota.");
      const plannedPaymentId = id();
      const plan = await readOrdering(repository, (state: GroupState): OrderingReservationPlan | undefined => {
        const group = get(state, groupId); const own = member(group, access);
        if (!own) fail("forbidden", 403, "Entra nel carrello per pagare.");
        ensureCurrent(state, access, group.storeId, group.id);
        if (group.payments!.some(payment => payment.actor.id === access.actor!.id && payment.clientKey === input.idempotencyKey && payment.kind === "share")) return undefined;
        editable(group); if (group.status !== "open") fail("group_closed", 409, "Il creatore sta confermando il carrello."); expected(group, input.revision);
        if (busyCharge(group, own.id)) fail("checkout_pending", 409, "Recupera il pagamento già in corso."); if (!own.lines.length) invalid();
        if (pricesIn(state, group).reviewRequired) pricesChanged();
        const priced = capability().price(state, group.storeId, own.lines, undefined, group.priceWindow, own.id);
        const priceProtected = Boolean(group.priceWindow);
        return { configurationRevision: orderingCommercialRevision(state.stores[group.storeId], priceProtected), priceProtected, ingredientIds: Object.keys(priced.recipe), slotIds: [] };
      }, selectionAt(groupSelection(access, groupId, "quote"), now));
      const documents = plan && await capability().customerDocuments?.read(access.actor.id);
      if (documents) requireCurrentDocuments(documents);
      const shareSelection: OrderingSelection = { ...groupSelection(access, groupId, "pay-share"), plan,
        paymentRequestKey: input.idempotencyKey,
        creates: [{ collection: "payments", id: plannedPaymentId, ownerId: groupId }] };
      const paymentId = await work(groupId, (group, state) => {
        const own = member(group, access); if (!own) fail("forbidden", 403, "Entra nel carrello per pagare.");
        ensureCurrent(state, access, group.storeId, group.id);
        bindIdentity(state, group, access);
        const previous = group.payments!.find(payment => payment.actor.id === access.actor!.id && payment.clientKey === input.idempotencyKey && payment.kind === "share"); if (previous) { if (previous.wallet !== input.wallet || (previous.simulatedCard ? (previous.status === "failed" ? "declined" : "paid") !== input.simulation || previous.amountCents !== input.expectedCents : !!input.simulation) || previous.participantId !== own.id || (previous.compositionHash && previous.compositionHash !== hash(own.lines))) fail("idempotency_conflict", 409, "Questa richiesta riguarda già un altro pagamento."); return previous.id; }
        editable(group); if (group.status !== "open") fail("group_closed", 409, "Il creatore sta confermando il carrello."); expected(group, input.revision);
        if (busyCharge(group, own.id)) fail("checkout_pending", 409, "Recupera il pagamento già in corso."); if (!own.lines.length) invalid();
        if (pricesIn(state, group).reviewRequired) pricesChanged();
        const priced = capability().price(state, group.storeId, own.lines, undefined, group.priceWindow, own.id); if (priced.subtotalCents < 50) fail("invalid_input", 400, "La quota inferiore a 0,50 euro resta nel saldo del creatore.");
        if (state.__context && (!plan || Object.keys(priced.recipe).some(ingredientId => !plan.ingredientIds.includes(ingredientId)))) fail("price_changed", 409, "La disponibilità è cambiata: verifica nuovamente la quota.");
        const simulate = state.__context?.simulatedCardStores?.has(group.storeId) === true;
        if (simulate !== Boolean(input.simulation) || group.payments!.some(item => ["paid", "processing", "requires_action", "refund_pending", "refund_failed"].includes(item.status) && !!item.simulatedCard !== simulate)) {
          fail("invalid_transition", 409, "Il pagamento con carta non è disponibile per questa sede.");
        }
        if (simulate && input.expectedCents !== priced.subtotalCents) pricesChanged();
        const stripeAccount = requireRestaurantOrderAccess(state, group.storeId, simulate ? undefined : "card");
        if (input.wallet && (!stripeAccount || priced.subtotalCents < 50 || priced.subtotalCents > 99_999_999)) invalid();
        const charge: Charge = { ...(input.wallet ? { wallet: input.wallet } : {}), id: plannedPaymentId, participantId: own.id, participantName: own.name, amountCents: priced.subtotalCents, status: "processing", method: "card", actor: structuredClone(access.actor!), key: `group-share:${randomBytes(32).toString("base64url")}`, clientKey: input.idempotencyKey, kind: "share", compositionHash: hash(own.lines), reservedAt: now().toISOString(), recipe: priced.recipe, quotedLines: snapshotOven(state.stores[group.storeId]!,priced.lines), expiresAt: new Date(now().getTime() + 600000).toISOString(), ...(stripeAccount ? { stripeAccount } : {}) };
        if (simulate) {
          charge.simulatedCard = true;
          charge.status = input.simulation === "paid" ? "paid" : "failed";
          delete charge.expiresAt;
        }
        group.payments!.push(charge);
        if (charge.status === "failed") { touch(group); return charge.id; }
        state.groupReservations ??= {}; state.groupReservations[charge.id] = { storeId: group.storeId, recipe: structuredClone(priced.recipe) }; touch(group); return charge.id;
      }, shareSelection);
      const remote = await settleCharge(groupId, paymentId);
      return work(groupId, (group, state) => { const payment = group.payments!.find(payment => payment.id === paymentId)!; return { group: snapshot(state, group, access), payment: publicPayment(payment, payment.status === "paid", true), ...(remote?.clientSecret && payment.status === "requires_action" ? { clientSecret: remote.clientSecret, ...(remote.stripeAccount ? { stripeAccount: remote.stripeAccount } : {}), ...(remote.authenticationRequired ? { authenticationRequired: true } : {}) } : {}) }; }, groupSelection(access, groupId, "pay-share"));
    },
    reconcileShare: async (access, groupId, paymentId) => {
      await work(groupId, group => { const payment = group.payments!.find(payment => payment.id === paymentId); if (!payment || payment.actor.id !== access.actor?.id) fail("forbidden", 403, "Non puoi leggere il pagamento altrui."); }, groupSelection(access, groupId, "reconcile"));
      const remote = await settleCharge(groupId, paymentId); await settleRefund(groupId, paymentId);
      return work(groupId, (group, state) => { const payment = group.payments!.find(payment => payment.id === paymentId)!; return { group: snapshot(state, group, access), payment: publicPayment(payment, payment.status === "paid", true), ...(remote?.clientSecret && payment.status === "requires_action" ? { clientSecret: remote.clientSecret, ...(remote.stripeAccount ? { stripeAccount: remote.stripeAccount } : {}), ...(remote.authenticationRequired ? { authenticationRequired: true } : {}) } : {}) }; }, groupSelection(access, groupId, "reconcile"));
    },
    refundShare: async (access, groupId, input) => {
      validateGroupInput("refundShare", input);
      const ids = await work(groupId, (group, state) => {
        const payment = group.payments!.find(payment => payment.id === input.paymentId); if (!payment || payment.actor.id !== access.actor?.id) fail("forbidden", 403, "Puoi rimborsare solo la quota che hai pagato.");
        const request = refundRequest(state, access.actor!.id, group.id, input); if (request.previous) return request.previous.paymentIds;
        if (group.status === "submitted") fail("forbidden", 403, "Per un rimborso dopo l'invio contatta la pizzeria.");
        if (group.frozen) fail("checkout_pending", 409, "Attendi la conferma del saldo in corso.");
        const own = group.participants.find(person => person.id === payment.participantId);
        if (own && !own.host) own.exitPaymentId = payment.id;
        requestRefund(group, state, payment, false, Boolean(own?.exitPaymentId)); request.save([payment.id]); return [payment.id];
      }, groupSelection(access, groupId, "refund", input.idempotencyKey));
      for (const paymentId of ids) await settleRefund(groupId, paymentId);
      return work(groupId, (group, state) => snapshot(state, group, access), groupSelection(access, groupId, "refund", input.idempotencyKey));
    },
    operations: async (actor, storeId) => {
      await repository.transact((state: GroupState) => capability().authorizeOperator(state, actor, storeId), selectionAt({ kind: "groups", operation: "operations", storeId, actorId: actor?.id, actorEmail: actor?.email }, now));
      return repository.transact((state: GroupState) => Object.values(records(state)).filter(group => group.storeId === storeId && (group.payments?.some(payment => payment.status === "paid" || payment.refundKey) || group.orderId)).map(group => projection(group)), selectionAt({ kind: "groups", operation: "operations", storeId, actorId: actor?.id, actorEmail: actor?.email }, now));
    },
    refund: async (actor, groupId, input) => {
      validateGroupInput("refund", input);
      const ids = await work(groupId, (group, state) => {
        capability().authorizeOperator(state, actor, group.storeId);
        const request = refundRequest(state, actor!.id, group.id, input); if (request.previous) return request.previous.paymentIds;
        applyCollectedCash(group, state);
        if (group.frozen && !group.checkoutCompleted) fail("checkout_pending", 409, "Recupera il saldo in corso prima del rimborso.");
        if (!input.paymentId && group.payments!.some(payment => payment.kind === "share" && ["processing", "requires_action"].includes(payment.status))) fail("checkout_pending", 409, "Recupera i pagamenti in verifica prima di annullare il gruppo.");
        if (!input.paymentId && group.orderId && !input.cashReturned && state.orders[group.orderId]?.additions?.some(addition => addition.applied && addition.method === "cash" && addition.payment === "cash_paid")) invalid();
        const payments = input.paymentId ? group.payments!.filter(payment => payment.id === input.paymentId) : group.payments!.filter(payment => ["paid", "refund_failed", "refund_pending", "refunded"].includes(payment.status));
        if (input.paymentId && !payments.length) fail("not_found", 404, "Quota non disponibile.");
        for (const payment of payments) requestRefund(group, state, payment, Boolean(input.cashReturned));
        if (!input.paymentId && group.status !== "submitted") { group.status = "cancelled"; group.participants = group.participants.filter(person => person.host).map(person => ({ ...person, lines: [] })); touch(group); }
        const paymentIds = payments.map(payment => payment.id); request.save(paymentIds); return paymentIds;
      }, groupSelection({ actor }, groupId, "refund", input.idempotencyKey));
      for (const paymentId of ids) await settleRefund(groupId, paymentId);
      const orderId = await work(groupId, group => group.orderId, groupSelection({ actor }, groupId, "refund", input.idempotencyKey));
      if (!input.paymentId && orderId && actor) await capability().refundAdditions(actor, orderId, Boolean(input.cashReturned), input.idempotencyKey);
      return work(groupId, (group, state) => { updateSettlement(group, state); return projection(group); }, groupSelection({ actor }, groupId, "refund", input.idempotencyKey));
    },
    cleanupDevelopment: async input => {
      if (input.environment !== "test") fail("forbidden", 403, "La bonifica dei gruppi è consentita soltanto nell’ambiente test.");
      const targets = await repository.transact((state: GroupState) => Object.values(state.groups ?? {}).filter(group => operational(group) || group.status === "cancelled" && group.payments?.some(payment => ["refund_pending", "refund_failed"].includes(payment.status))).map(group => group.id), selectionAt({ kind: "maintenance", operation: "group-cleanup" }, now));
      const recoveryFailures = new Set<string>();
      if (input.apply && !input.unpaidOnly) {
        const recoverable = await repository.transact((state: GroupState) => targets.filter(groupId => {
          const group = state.groups![groupId];
          return group.frozen && !group.checkoutCompleted && state.idempotency[JSON.stringify([group.frozen.actor.id, group.canonicalKey])];
        }), selectionAt({ kind: "maintenance", operation: "group-cleanup" }, now));
        for (const groupId of recoverable) {
          try { await submit(groupId); }
          catch { recoveryFailures.add(groupId); }
        }
        await service.tick();
      }
      const entries: DevelopmentGroupCleanupReport["groups"] = [];
      for (const groupId of targets) {
        let outcome: DevelopmentGroupCleanupReport["groups"][number]["outcome"] = "would_cancel";
        if (input.apply) {
          try {
            const paymentIds = await work(groupId, (group, state) => {
              if (group.status === "submitted") return null;
              if (input.unpaidOnly && (group.frozen || group.payments?.some(payment => ["paid", "processing", "requires_action", "refund_pending", "refund_failed"].includes(payment.status)))) fail("checkout_pending", 409, "La bonifica senza provider non può modificare gruppi con pagamenti o checkout da verificare.");
              if (recoveryFailures.has(group.id)) fail("checkout_pending", 409, "Il recupero del saldo non è concluso: riprova la bonifica.");
              return cancelGroup(group, state);
            });
            if (paymentIds === null) outcome = "submitted";
            else { if (!input.unpaidOnly) for (const paymentId of paymentIds) await settleRefund(groupId, paymentId); outcome = "cancelled"; }
          } catch (failure) {
            if (!(failure instanceof GroupOrderingError) || failure.code !== "checkout_pending") throw failure;
            outcome = "blocked";
          }
        }
        entries.push(await repository.transact((state: GroupState) => {
          const group = state.groups![groupId]; const payments = group.payments ?? [];
          return { id: group.id, storeId: group.storeId, status: group.status, outcome,
            refunds: { paid: payments.filter(payment => payment.status === "paid").length,
              pending: payments.filter(payment => payment.status === "refund_pending").length,
              failed: payments.filter(payment => payment.status === "refund_failed").length,
              refunded: payments.filter(payment => payment.status === "refunded").length } };
        }, selectionAt({ kind: "group", operation: "read", groupId }, now)));
      }
      return { applied: input.apply, groups: entries };
    },
    reconcileJob: async (kind, groupId, paymentId, attempt = 0) => {
      const group = await repository.transact((state: GroupState) => structuredClone(state.groups?.[groupId]), selectionAt({ kind: "group", operation: "reconcile", groupId }, now));
      if (!group) return { status: "done" };
      if (kind === "group-payment") {
        const payment = group.payments?.find(item => item.id === paymentId);
        if (!payment) return { status: "done" };
        if (["processing", "requires_action"].includes(payment.status) && payment.method !== "cash") await settleCharge(groupId, payment.id);
        if (payment.status === "refund_pending") await settleRefund(groupId, payment.id);
      } else if (kind === "group-checkout") {
        if (group.frozen && !group.checkoutCompleted) await submit(groupId);
      } else {
        const orderId = group.orderId ?? (group.frozen ? await repository.transact(state => state.idempotency[JSON.stringify([group.frozen!.actor.id, group.canonicalKey])]?.orderId, selectionAt({ kind: "group", operation: "reconcile", groupId }, now)) : undefined);
        if (orderId) {
          const order = await repository.transact(state => structuredClone(state.orders[orderId]), selectionAt({ kind: "order", operation: "read", orderId }, now));
          if (order?.status === "cancelled") await refundCancelled(orderId);
          if (order) await synchronize(groupId, { order }, group.canonicalKey);
          if (order?.payment === "cash_paid") await work(groupId, (current, state) => { applyCollectedCash(current, state); });
        }
      }
      return work(groupId, current => {
        if (kind === "group-checkout") return current.frozen && !current.checkoutCompleted
          ? { status: "wait", nextAttemptAt: new Date(now().getTime() + paymentRetryDelay(attempt)).toISOString() } : { status: "done" };
        if (kind !== "group-payment") return { status: "done" };
        const payment = current.payments!.find(item => item.id === paymentId);
        if (!payment || payment.method === "cash" || !["processing", "requires_action", "refund_pending"].includes(payment.status)) return { status: "done" };
        const deadline = payment.expiresAt ? Date.parse(payment.expiresAt) : Infinity;
        return { status: "wait", nextAttemptAt: new Date(Math.min(now().getTime() + paymentRetryDelay(attempt), deadline > now().getTime() ? deadline : Infinity)).toISOString() };
      });
    },
    tick: async () => {
      const entries = await repository.transact((state: GroupState) => Object.values(records(state)).map(group => ({ id: group.id, canonicalKey: group.canonicalKey, pending: (group.payments ?? []).filter(payment => ["processing", "requires_action", "refund_pending"].includes(payment.status)).map(payment => ({ id: payment.id, refund: payment.status === "refund_pending", cash: payment.method === "cash" })), orderId: group.orderId ?? (group.frozen ? state.idempotency[JSON.stringify([group.frozen.actor.id, group.canonicalKey])]?.orderId : undefined) })), selectionAt({ kind: "maintenance", operation: "group-targets" }, now));
      for (const entry of entries) {
        for (const payment of entry.pending) if (!payment.cash) { if (payment.refund) await settleRefund(entry.id, payment.id); else await settleCharge(entry.id, payment.id); }
        if (entry.orderId) {
          const order = await repository.transact((state: GroupState) => state.orders[entry.orderId!], selectionAt({ kind: "order", operation: "read", orderId: entry.orderId! }, now));
          if (order && !order.submittedAt && order.status === "cancelled") { await synchronize(entry.id, { order }, entry.canonicalKey); continue; }
          if (order?.status === "cancelled") await refundCancelled(entry.orderId);
          else if (order?.submittedAt) await synchronize(entry.id, { order }, entry.canonicalKey);
          if (order?.payment === "cash_paid") await work(entry.id, (group, state) => { for (const payment of group.payments!.filter(payment => payment.method === "cash" && payment.status === "processing")) payment.status = "paid"; updateSettlement(group, state); });
        }
      }
    }
  };
  return service;
}
