import type { GroupOrderingApi, GroupSnapshot, IndividualApi, IndividualCart, IndividualLine } from "@pizzaos/domain";
import { acknowledgeIndividualDraft, readCheckoutAttempt, readIndividualDraft, readOrderModification, writeIndividualDraft } from "../features/individual-ordering";

interface PendingTransfer {
  kind: "create" | "join" | "transfer";
  idempotencyKey: string; storeId: string; cart: IndividualCart | null; lines: IndividualLine[];
  groupId?: string; revision?: number;
}
const inFlight = new Map<string, Promise<GroupSnapshot>>();
const memoryTransfers = new Map<string, PendingTransfer>();
const transferKey = (scope: string) => `pizzaos.group-transfer.${scope}`;
const transitionKey = (storeId: string) => `pizzaos.cart-transition.${storeId}`;
const STORE_KEY = "pizzaos.group-store.v1";

export function readSharedCartStoreId(): string | null {
  try { return sessionStorage.getItem(STORE_KEY); } catch { return null; }
}
export function rememberSharedCartStore(storeId: string): void {
  try { sessionStorage.setItem(STORE_KEY, storeId); } catch { /* Only a non-authoritative store hint. */ }
}
export function rememberActiveGroup(storeId: string, groupId: string | null): void {
  try {
    const key = `pizzaos.group-active.${storeId}`;
    if (groupId) localStorage.setItem(key, groupId); else localStorage.removeItem(key);
  } catch { /* The service remains authoritative. */ }
}
export class SharedCartTransferConfirmation extends Error {
  constructor(public readonly group: GroupSnapshot) { super("Conferma il trasferimento delle tue scelte nel gruppo."); }
}
export class SharedCartConflict extends Error {
  constructor(public readonly group: GroupSnapshot) { super("Lascia il gruppo corrente prima di entrare in un altro gruppo."); }
}
export function readSharedCartDraft(): IndividualCart | null {
  try { return readIndividualDraft(localStorage); } catch { return null; }
}

function pendingTransfer(scope: string): PendingTransfer | null {
  const existing = memoryTransfers.get(scope);
  if (existing) return existing;
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(transferKey(scope)) ?? "null");
    if (!raw || typeof raw !== "object" || !("idempotencyKey" in raw) || typeof raw.idempotencyKey !== "string"
      || !("storeId" in raw) || typeof raw.storeId !== "string" || !("cart" in raw)) return null;
    const cart = raw.cart === null ? null : readIndividualDraft({
      getItem: () => JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart: raw.cart }), removeItem: () => {}
    });
    if (raw.cart !== null && !cart) return null;
    const lineCart = "lines" in raw ? readIndividualDraft({
      getItem: () => JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart: { storeId: raw.storeId, mode: "pickup", slotId: null, notes: "", lines: raw.lines } }), removeItem: () => {}
    }) : cart;
    if ("lines" in raw && !lineCart) return null;
    const kind = "kind" in raw && (raw.kind === "create" || raw.kind === "join" || raw.kind === "transfer") ? raw.kind : scope === "create" ? "create" : "join";
    const transfer: PendingTransfer = {
      kind, idempotencyKey: raw.idempotencyKey, storeId: raw.storeId, cart, lines: lineCart?.lines ?? [],
      ...("groupId" in raw && typeof raw.groupId === "string" ? { groupId: raw.groupId } : kind === "join" ? { groupId: scope } : {}),
      ...("revision" in raw && typeof raw.revision === "number" ? { revision: raw.revision } : {})
    };
    if (kind === "transfer" && (!transfer.groupId || transfer.revision === undefined)) return null;
    memoryTransfers.set(scope, transfer);
    return transfer;
  } catch { return null; }
}
function storeTransfer(storeId: string): { scope: string; transfer: PendingTransfer } | null {
  try {
    const scope = localStorage.getItem(transitionKey(storeId));
    const transfer = scope ? pendingTransfer(scope) : null;
    if (scope && transfer?.storeId === storeId) return { scope, transfer };
  } catch { /* In-memory retry remains available. */ }
  for (const [scope, transfer] of memoryTransfers) if (transfer.storeId === storeId) return { scope, transfer };
  return null;
}
function beginTransfer(scope: string, input: Omit<PendingTransfer, "idempotencyKey">): { scope: string; transfer: PendingTransfer } {
  const original = storeTransfer(input.storeId);
  if (original) return original;
  let unresolvedCheckout = false;
  try { unresolvedCheckout = Boolean(readCheckoutAttempt(localStorage)); }
  catch (failure) { if (failure instanceof SyntaxError) unresolvedCheckout = true; /* Storage denial cannot reveal a durable attempt; the service still checks payment state. */ }
  if (unresolvedCheckout) throw new Error("Recupera il tentativo ordine esistente prima di entrare nel gruppo.");
  let marker: string | null = null;
  try { marker = localStorage.getItem(transitionKey(input.storeId)); } catch { /* In-memory retry remains available. */ }
  if (marker) throw new Error("Il carrello è in aggiornamento. Riprova tra poco.");
  if (input.cart && JSON.stringify(readSharedCartDraft()) !== JSON.stringify(input.cart)) throw new Error("Il carrello è cambiato. Riaprilo e conferma di nuovo il trasferimento.");
  const transfer: PendingTransfer = { ...input, idempotencyKey: crypto.randomUUID() };
  memoryTransfers.set(scope, transfer);
  try {
    localStorage.setItem(transferKey(scope), JSON.stringify(transfer));
    localStorage.setItem(transitionKey(input.storeId), scope);
  } catch { /* The non-secret request is also held in memory. */ }
  return { scope, transfer };
}
function retireTransfer(scope: string, transfer: PendingTransfer): void {
  memoryTransfers.delete(scope);
  try {
    localStorage.removeItem(transferKey(scope));
    if (localStorage.getItem(transitionKey(transfer.storeId)) === scope) localStorage.removeItem(transitionKey(transfer.storeId));
  } catch { /* Retry state in memory is already retired. */ }
}
function isDefinitiveFailure(failure: unknown): boolean {
  if (!failure || typeof failure !== "object" || !("code" in failure)) return false;
  return ["revision_conflict", "checkout_pending", "invalid_transition", "forbidden", "group_conflict", "invalid_input", "group_closed", "not_found", "product_unavailable", "customization_changed", "inventory_changed", "idempotency_conflict", "rate_limited"].includes(String(failure.code));
}
type ReplayApi = Pick<GroupOrderingApi, "transfer"> & Partial<Pick<GroupOrderingApi, "create" | "read" | "join">>;
async function replayTransfer(api: ReplayApi, pending: { scope: string; transfer: PendingTransfer }, inviteToken?: string): Promise<GroupSnapshot> {
  const { scope, transfer } = pending;
  try {
    let group: GroupSnapshot;
    if (transfer.kind === "create") {
      if (!api.create) throw new Error("Riapri il gruppo per recuperare il trasferimento originale.");
      const cart = transfer.cart;
      group = await api.create({ storeId: transfer.storeId, lines: transfer.lines, idempotencyKey: transfer.idempotencyKey,
        ...(cart ? { fulfillment: { mode: cart.mode, slotId: cart.slotId, ...(cart.flexibleSlotId !== undefined ? { flexibleSlotId: cart.flexibleSlotId } : {}), notes: cart.notes, ...(cart.address ? { address: cart.address } : {}), ...(cart.benefits ? { benefits: cart.benefits } : {}) } } : {}) });
    } else if (transfer.kind === "transfer" && transfer.groupId && transfer.revision !== undefined) {
      group = await api.transfer(transfer.groupId, { revision: transfer.revision, lines: transfer.lines, idempotencyKey: transfer.idempotencyKey });
    } else if (transfer.groupId) {
      if (!api.read || !api.join) throw new Error("Riapri il link invito per recuperare il trasferimento originale.");
      const current = await api.read(transfer.groupId, inviteToken);
      const token = inviteToken ?? current.inviteToken;
      if (!token) throw new Error("Riapri il link invito originale per recuperare il trasferimento delle tue scelte.");
      group = await api.join(transfer.groupId, { inviteToken: token, lines: transfer.lines, idempotencyKey: transfer.idempotencyKey });
    } else throw new Error("Riapri il link originale per recuperare il trasferimento.");
    if (transfer.cart) {
      try { acknowledgeIndividualDraft(localStorage, transfer.cart); } catch { /* Never clear a different composition. */ }
    }
    retireTransfer(scope, transfer);
    rememberSharedCartStore(group.storeId); rememberActiveGroup(group.storeId, group.id);
    return group;
  } catch (failure) {
    if (isDefinitiveFailure(failure)) retireTransfer(scope, transfer);
    throw failure;
  }
}

/** Same durable append request is reused by device-draft reconciliation and confirmed reorder. */
export async function appendSharedCartLines(api: Pick<GroupOrderingApi, "transfer">, group: GroupSnapshot, lines: IndividualLine[], source: string): Promise<GroupSnapshot> {
  return replayTransfer(api, beginTransfer(source, { kind: "transfer", storeId: group.storeId, cart: null, lines, groupId: group.id, revision: group.revision }));
}

/** A confirmed append is recovered before rebuilding another reorder from newer rows. */
export async function recoverSharedCartAppend(api: Pick<GroupOrderingApi, "transfer">, storeId: string): Promise<boolean> {
  const original = storeTransfer(storeId);
  if (!original) return false;
  await replayTransfer(api, original);
  return true;
}

/** Departures create a new cart generation, retiring all old transfer attempts for this store. */
export function resetIndividualCart(storeId: string): void {
  if (readOrderModification(localStorage)) return;
  rememberSharedCartStore(storeId);
  try { localStorage.setItem(transitionKey(storeId), "reset"); } catch { /* Continue resetting the authoritative context in memory. */ }
  rememberActiveGroup(storeId, null);
  for (const [scope, transfer] of memoryTransfers) if (transfer.storeId === storeId) retireTransfer(scope, transfer);
  try {
    const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).filter((key): key is string => Boolean(key?.startsWith("pizzaos.group-transfer.")));
    for (const key of keys) {
      try { const raw: unknown = JSON.parse(localStorage.getItem(key) ?? "null"); if (raw && typeof raw === "object" && "storeId" in raw && raw.storeId === storeId) localStorage.removeItem(key); } catch { /* Malformed unrelated records do not grant access. */ }
    }
    const previous = readSharedCartDraft();
    if (!previous || previous.storeId === storeId) writeIndividualDraft({ setItem: (key, value) => localStorage.setItem(key, value) }, { storeId, lines: [], mode: "pickup", slotId: null, notes: "" });
    localStorage.setItem(`pizzaos.cart-generation.${storeId}`, crypto.randomUUID());
    localStorage.removeItem(transitionKey(storeId));
  } catch { /* The route still reloads the authoritative context if storage is unavailable. */ }
}

/** Reading an invitation is non-mutating until a populated source cart is explicitly confirmed. */
export function openSharedCart(api: GroupOrderingApi, individualApi: IndividualApi, groupId?: string, inviteToken?: string, confirmedTransfer = false): Promise<GroupSnapshot> {
  if (readOrderModification(localStorage)) return Promise.reject(new Error("Annulla la modifica ordine prima di aprire il gruppo."));
  const scope = groupId ?? "create";
  const pending = inFlight.get(scope);
  if (pending) return pending;
  const work = (async () => {
    const stores = await individualApi.stores();
    const draft = readSharedCartDraft();
    const saved = pendingTransfer(scope);
    const hint = readSharedCartStoreId();
    const storeId = saved?.storeId ?? (draft && stores.some(store => store.id === draft.storeId) ? draft.storeId : stores.find(store => store.id === hint)?.id ?? stores[0]?.id);
    if (!storeId) throw new Error("Nessuna sede disponibile.");
    const context = await api.context(storeId);
    const original = storeTransfer(storeId);
    if (original) return replayTransfer(api, original, inviteToken);
    if (groupId) {
      const group = await api.read(groupId, inviteToken);
      const targetContext = group.storeId === storeId ? context : await api.context(group.storeId);
      const current = targetContext.groups.find(item => item.id === targetContext.activeId);
      if (current && current.id !== group.id && group.role === "visitor" && !["submitted", "cancelled"].includes(group.status)) throw new SharedCartConflict(current);
      const source = draft?.storeId === group.storeId ? draft : null;
      if (source?.lines.length && !confirmedTransfer && !["submitted", "cancelled"].includes(group.status)) throw new SharedCartTransferConfirmation(group);
      if (group.role !== "visitor" && source?.lines.length && !["submitted", "cancelled"].includes(group.status)) {
        return replayTransfer(api, beginTransfer(scope, { kind: "transfer", storeId: group.storeId, cart: source, lines: source.lines, groupId: group.id, revision: group.revision }));
      }
      if (inviteToken && group.role === "visitor" && group.status === "open") {
        return replayTransfer(api, beginTransfer(scope, { kind: "join", storeId: group.storeId, cart: source, lines: source?.lines ?? [], groupId: group.id }), inviteToken);
      }
      if (group.role !== "visitor" && !["submitted", "cancelled"].includes(group.status)) rememberActiveGroup(group.storeId, group.id);
      rememberSharedCartStore(group.storeId); return group;
    }
    const active = context.groups.find(group => group.id === context.activeId && !["submitted", "cancelled"].includes(group.status));
    if (active) {
      if (draft?.storeId === active.storeId && draft.lines.length) {
        if (!confirmedTransfer) throw new SharedCartTransferConfirmation(active);
        return replayTransfer(api, beginTransfer(scope, { kind: "transfer", storeId: active.storeId, cart: draft, lines: draft.lines, groupId: active.id, revision: active.revision }));
      }
      rememberSharedCartStore(active.storeId); rememberActiveGroup(active.storeId, active.id); return active;
    }
    const source = draft?.storeId === storeId ? draft : null;
    return replayTransfer(api, beginTransfer(scope, { kind: "create", storeId, cart: source, lines: source?.lines ?? [] }));
  })();
  inFlight.set(scope, work);
  void work.finally(() => { if (inFlight.get(scope) === work) inFlight.delete(scope); }).catch(() => {});
  return work;
}
