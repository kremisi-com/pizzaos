import { createHash } from "node:crypto";
import { canonicalEntityDocument } from "./persistence";
import type { EntityDimensions, EntityRef, JsonDocument, JsonValue } from "./persistence";

export interface SnapshotEntity { ref: EntityRef; document: JsonDocument; dimensions: EntityDimensions; }
export interface SnapshotComparison { matches: boolean; sourceHash: string; restoredHash: string; records: number; namespaces: Record<string, number>; }

type Layout = { kind: "entity"; namespace: string; id: string }
  | { kind: "object"; entries: { key: string; layout: Layout }[] }
  | { kind: "array"; items: Layout[] };
const rootFields = new Set([
  "stores", "memberships", "orders", "idempotency", "events", "cursor", "menuDrafts", "foodPreferences",
  "groupReservations", "protectedOrderCalendars", "providerCancellationConfirmations", "groupPaymentNotifications",
  "orderPush", "reservations", "groupAdditionRefundRequests", "groupCheckouts", "additionIdempotency", "groups",
  "groupContexts", "groupLimits", "groupJoins", "groupTransfers", "groupTransitions", "groupRefundRequests",
  "promotions", "operationalEmails", "analytics", "delivery", "customerPlans", "customerMemberships", "storeOffers", "offerActivations", "demoMenuReceipts", "inventoryReceipts", "storeCopyReceipts", "cartPriceWindows", "storeClassification"
]);
const rootArrays = new Set(["memberships", "events", "groupPaymentNotifications"]);
const manifestRef: EntityRef = { namespace: "ordering-conversion-manifest", id: "v1" };
const fingerprint = (value: JsonDocument) => createHash("sha256").update(canonicalEntityDocument(value)).digest("hex");
const refKey = (ref: EntityRef) => JSON.stringify([ref.namespace, ref.id]);
function failure(code: "invalid_ordering_snapshot" | "invalid_snapshot_entities"): Error & { code: string } {
  return Object.assign(new Error(code === "invalid_ordering_snapshot" ? "Snapshot di ordinazione non valido." : "Entità della conversione non valide o incomplete."), { code });
}
function object(value: unknown): value is JsonDocument { return value !== null && typeof value === "object" && !Array.isArray(value); }
function requireObject(value: JsonValue | undefined): JsonDocument {
  if (!object(value)) throw failure("invalid_ordering_snapshot");
  return value;
}
function requireArray(value: JsonValue | undefined): JsonValue[] {
  if (!Array.isArray(value)) throw failure("invalid_ordering_snapshot");
  return value;
}
function own(target: JsonDocument, key: string, value: JsonValue) {
  Object.defineProperty(target, key, { value, writable: true, enumerable: true, configurable: true });
}
function validString(value: unknown): value is string { return typeof value === "string" && value.length > 0 && value.length <= 200 && !value.includes("\0"); }
function exact(value: unknown, keys: readonly string[]): value is JsonDocument {
  return object(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
function snapshotDocument(input: unknown): JsonDocument {
  try {
    const snapshot: JsonDocument = JSON.parse(canonicalEntityDocument(input));
    for (const key of Object.keys(snapshot)) {
      if (!rootFields.has(key)) throw failure("invalid_ordering_snapshot");
      if (key === "cursor") { if (typeof snapshot[key] !== "number" || !Number.isSafeInteger(snapshot[key]) || Number(snapshot[key]) < 0) throw failure("invalid_ordering_snapshot"); }
      else if (rootArrays.has(key)) requireArray(snapshot[key]);
      else requireObject(snapshot[key]);
    }
    for (const key of ["stores", "orders", "idempotency"]) requireObject(snapshot[key]);
    requireArray(snapshot.memberships);
    const stores = requireObject(snapshot.stores); const orders = requireObject(snapshot.orders);
    for (const value of Object.values(stores)) { const store = requireObject(value); if (Object.hasOwn(store, "ingredients")) requireArray(store.ingredients); }
    for (const value of Object.values(orders)) { const order = requireObject(value); if (Object.hasOwn(order, "additions")) requireArray(order.additions); }
    if (snapshot.groups) for (const value of Object.values(requireObject(snapshot.groups))) {
      const group = requireObject(value); if (Object.hasOwn(group, "participants")) requireArray(group.participants);
      if (Object.hasOwn(group, "payments")) requireArray(group.payments);
    }
    const mapChildren: Record<string, string[]> = {
      promotions: ["programs", "coupons", "terms"], operationalEmails: ["revisions"],
      analytics: ["entries"], delivery: ["riders", "assignments", "issues"]
    };
    const arrayChildren: Record<string, string[]> = { promotions: ["movements"], operationalEmails: ["messages"], orderPush: ["subscriptions", "messages"] };
    for (const [field, children] of Object.entries(mapChildren)) if (snapshot[field]) {
      const source = requireObject(snapshot[field]); for (const child of children) if (Object.hasOwn(source, child)) requireObject(source[child]);
    }
    for (const [field, children] of Object.entries(arrayChildren)) if (snapshot[field]) {
      const source = requireObject(snapshot[field]); for (const child of children) if (Object.hasOwn(source, child)) requireArray(source[child]);
    }
    if (snapshot.operationalEmails) {
      const emails = requireObject(snapshot.operationalEmails);
      if (Object.hasOwn(emails, "sequence") && (typeof emails.sequence !== "number" || !Number.isSafeInteger(emails.sequence) || emails.sequence < 0)) throw failure("invalid_ordering_snapshot");
    }
    if (snapshot.promotions) {
      const coupons = requireObject(snapshot.promotions).coupons;
      if (coupons) for (const list of Object.values(requireObject(coupons))) requireArray(list);
    }
    if (snapshot.groupLimits) for (const list of Object.values(requireObject(snapshot.groupLimits))) {
      if (requireArray(list).some(value => typeof value !== "number")) throw failure("invalid_ordering_snapshot");
    }
    if (snapshot.protectedOrderCalendars) for (const dates of Object.values(requireObject(snapshot.protectedOrderCalendars))) {
      for (const slots of Object.values(requireObject(dates))) requireArray(slots);
    }
    return snapshot;
  } catch { throw failure("invalid_ordering_snapshot"); }
}
function dimensionsOf(value: JsonValue, inherited: EntityDimensions): EntityDimensions {
  const dimensions = { ...inherited };
  if (object(value)) for (const key of ["storeId", "customerId", "orderId", "groupId"] as const) if (validString(value[key])) dimensions[key] = value[key];
  return dimensions;
}

/** Pure conversion artifact. Does not write, publish, reprice, or advance economic state. */
export function decomposeOrderingSnapshot(input: unknown): SnapshotEntity[] {
  const snapshot = snapshotDocument(input);
  const entities: SnapshotEntity[] = [];
  const reservationOwners = new Map<string, EntityDimensions>();
  for (const [orderId, value] of Object.entries(requireObject(snapshot.orders))) {
    const order = requireObject(value);
    const dimensions = dimensionsOf(order, validString(orderId) ? { orderId } : {});
    if (reservationOwners.has(orderId)) throw failure("invalid_ordering_snapshot");
    reservationOwners.set(orderId, dimensions);
    if (Array.isArray(order.additions)) for (const addition of order.additions) if (object(addition) && typeof addition.id === "string") {
      if (reservationOwners.has(addition.id)) throw failure("invalid_ordering_snapshot");
      reservationOwners.set(addition.id, dimensions);
    }
  }
  function leaf(namespace: string, path: string[], value: JsonValue, inherited: EntityDimensions = {}, extracted: Record<string, Layout> = {}): Layout {
    const ref = { namespace, id: createHash("sha256").update(JSON.stringify(path)).digest("hex") };
    entities.push({ ref, document: { value, children: extracted }, dimensions: dimensionsOf(value, inherited) });
    return { kind: "entity", ...ref };
  }
  function array(namespace: string, path: string[], values: JsonValue[], inherited: EntityDimensions): Layout {
    return { kind: "array", items: values.map((value, index) => leaf(namespace, [...path, String(index)], value, inherited)) };
  }
  function map(namespace: string, path: string[], values: JsonDocument, inherited: EntityDimensions, mapper?: (key: string, value: JsonValue) => Layout): Layout {
    return { kind: "object", entries: Object.keys(values).sort().map(key => ({ key, layout: mapper ? mapper(key, values[key]) : leaf(namespace, [...path, key], values[key], inherited) })) };
  }
  function aggregate(field: string, key: string, source: JsonValue, fields: Record<string, string>, inherited: EntityDimensions): Layout {
    const value = requireObject(source); const children: Record<string, Layout> = {};
    for (const [child, namespace] of Object.entries(fields)) if (Object.hasOwn(value, child)) {
      children[child] = array(namespace, [field, key, child], requireArray(value[child]), inherited);
      delete value[child];
    }
    return leaf(`ordering-${field}`, [field, key], value, inherited, children);
  }
  function extension(field: string, source: JsonDocument): Layout {
    const children: Record<string, Layout> = {};
    const mappings: Record<string, { maps: string[]; arrays: string[] }> = {
      promotions: { maps: ["programs", "coupons", "terms"], arrays: ["movements"] },
      operationalEmails: { maps: ["revisions"], arrays: ["messages"] },
      analytics: { maps: ["entries"], arrays: [] }, delivery: { maps: ["riders", "assignments", "issues"], arrays: [] },
      orderPush: { maps: [], arrays: ["subscriptions", "messages"] }
    };
    const definition = mappings[field];
    for (const child of definition.maps) if (Object.hasOwn(source, child)) {
      const values = requireObject(source[child]);
      children[child] = map(`ordering-${field}-${child}`, [field, child], values, {}, (key, value) => {
        const dimensions: EntityDimensions = {};
        if (["programs", "coupons", "revisions"].includes(child) && validString(key)) dimensions.storeId = key;
        if (["terms", "entries", "assignments", "issues"].includes(child) && validString(key)) dimensions.orderId = key;
        return field === "promotions" && child === "coupons"
          ? array("ordering-coupon", [field, child, key], requireArray(value), dimensions)
          : leaf(`ordering-${field}-${child}`, [field, child, key], value, dimensions);
      });
      delete source[child];
    }
    for (const child of definition.arrays) if (Object.hasOwn(source, child)) {
      children[child] = array(`ordering-${field}-${child}`, [field, child], requireArray(source[child]), {});
      delete source[child];
    }
    return leaf(`ordering-${field}`, [field], source, {}, children);
  }
  const layout: Layout = { kind: "object", entries: Object.keys(snapshot).sort().map(field => {
    const value = snapshot[field]; let child: Layout;
    if (field === "cursor") child = leaf("ordering-legacy-cursor", [field], value);
    else if (rootArrays.has(field)) child = array(`ordering-${field}`, [field], requireArray(value), {});
    else if (["promotions", "operationalEmails", "analytics", "delivery", "orderPush"].includes(field)) child = extension(field, requireObject(value));
    else child = map(`ordering-${field}`, [field], requireObject(value), {}, (key, entry) => {
      const inherited: EntityDimensions = {};
      if (["stores", "menuDrafts", "protectedOrderCalendars", "storeClassification"].includes(field) && validString(key)) inherited.storeId = key;
      if (["orders", "groupCheckouts"].includes(field) && validString(key)) inherited.orderId = key;
      if (field === "reservations") Object.assign(inherited, reservationOwners.get(key));
      if (field === "groups" && validString(key)) inherited.groupId = key;
      if (field === "foodPreferences" && validString(key)) inherited.customerId = key;
      const dimensions = dimensionsOf(entry, inherited);
      if (field === "stores") return aggregate(field, key, entry, { ingredients: "ordering-ingredient" }, dimensions);
      if (field === "orders") return aggregate(field, key, entry, { additions: "ordering-addition" }, dimensions);
      if (field === "groups") return aggregate(field, key, entry, { participants: "ordering-participant", payments: "ordering-group-payment" }, dimensions);
      if (field === "protectedOrderCalendars") return map("ordering-calendar", [field, key], requireObject(entry), dimensions);
      return leaf(`ordering-${field}`, [field, key], entry, dimensions);
    });
    return { key: field, layout: child };
  }) };
  entities.sort((a, b) => refKey(a.ref).localeCompare(refKey(b.ref), "en"));
  const hashes = entities.map(entity => ({ ...entity.ref, hash: fingerprint({ document: entity.document, dimensions: { ...entity.dimensions } }) }));
  entities.push({ ref: { ...manifestRef }, dimensions: {}, document: { format: 1, layout, hashes } });
  return JSON.parse(canonicalEntityDocument({ entities })).entities;
}

/** Restore validates the complete conversion graph; missing or foreign records never yield a partial success. */
export function restoreOrderingSnapshot(input: readonly SnapshotEntity[]): JsonDocument {
  try {
    if (!Array.isArray(input)) throw failure("invalid_snapshot_entities");
    const entities: SnapshotEntity[] = JSON.parse(canonicalEntityDocument({ entities: input })).entities;
    const records = new Map<string, SnapshotEntity>();
    for (const entity of entities) {
      if (!object(entity) || !entity.ref || !validString(entity.ref.namespace) || !validString(entity.ref.id)
        || !object(entity.document) || !object(entity.dimensions) || Object.keys(entity).some(key => !["ref", "document", "dimensions"].includes(key))
        || Object.keys(entity.ref).some(key => !["namespace", "id"].includes(key))
        || Object.entries(entity.dimensions).some(([key, value]) => !["storeId", "customerId", "orderId", "groupId"].includes(key) || !validString(value))) throw failure("invalid_snapshot_entities");
      const key = refKey(entity.ref); if (records.has(key)) throw failure("invalid_snapshot_entities");
      records.set(key, entity);
    }
    const manifest = records.get(refKey(manifestRef));
    if (!manifest || !exact(manifest.document, ["format", "layout", "hashes"]) || Object.keys(manifest.dimensions).length
      || manifest.document.format !== 1 || !Array.isArray(manifest.document.hashes) || !object(manifest.document.layout)) throw failure("invalid_snapshot_entities");
    const expected = new Set<string>();
    for (const value of manifest.document.hashes) {
      if (!exact(value, ["namespace", "id", "hash"]) || !validString(value.namespace) || !validString(value.id) || typeof value.hash !== "string" || !/^[a-f0-9]{64}$/.test(value.hash)) throw failure("invalid_snapshot_entities");
      const key = refKey({ namespace: value.namespace, id: value.id }); const entity = records.get(key);
      if (expected.has(key) || !entity || fingerprint({ document: entity.document, dimensions: { ...entity.dimensions } }) !== value.hash) throw failure("invalid_snapshot_entities");
      expected.add(key);
    }
    if (expected.size !== records.size - 1 || expected.has(refKey(manifestRef))) throw failure("invalid_snapshot_entities");
    const consumed = new Set<string>();
    const restore = (node: JsonValue): JsonValue => {
      if (!object(node)) throw failure("invalid_snapshot_entities");
      if (node.kind === "entity") {
        if (!exact(node, ["kind", "namespace", "id"]) || !validString(node.namespace) || !validString(node.id)) throw failure("invalid_snapshot_entities");
        const key = refKey({ namespace: node.namespace, id: node.id }); const entity = records.get(key);
        if (!expected.has(key) || !entity || consumed.has(key)) throw failure("invalid_snapshot_entities");
        consumed.add(key);
        if (!exact(entity.document, ["value", "children"]) || !object(entity.document.children)) throw failure("invalid_snapshot_entities");
        const value = entity.document.value; const children = entity.document.children;
        if (Object.keys(children).length && !object(value)) throw failure("invalid_snapshot_entities");
        for (const child of Object.keys(children)) {
          if (!object(value) || Object.hasOwn(value, child)) throw failure("invalid_snapshot_entities");
          own(value, child, restore(children[child]));
        }
        return value;
      }
      if (node.kind === "array" && exact(node, ["kind", "items"]) && Array.isArray(node.items)) return node.items.map(restore);
      if (node.kind === "object" && exact(node, ["kind", "entries"]) && Array.isArray(node.entries)) {
        const result: JsonDocument = {};
        for (const entry of node.entries) {
          if (!exact(entry, ["key", "layout"]) || typeof entry.key !== "string" || !object(entry.layout) || Object.hasOwn(result, entry.key)) throw failure("invalid_snapshot_entities");
          own(result, entry.key, restore(entry.layout));
        }
        return result;
      }
      throw failure("invalid_snapshot_entities");
    };
    const result = restore(manifest.document.layout);
    if (consumed.size !== expected.size) throw failure("invalid_snapshot_entities");
    return snapshotDocument(result);
  } catch { throw failure("invalid_snapshot_entities"); }
}

export function compareOrderingSnapshot(snapshot: unknown, entities: readonly SnapshotEntity[]): SnapshotComparison {
  const sourceHash = fingerprint(snapshotDocument(snapshot)); const restoredHash = fingerprint(restoreOrderingSnapshot(entities));
  const namespaces: Record<string, number> = Object.create(null) as Record<string, number>;
  for (const entity of entities) namespaces[entity.ref.namespace] = (namespaces[entity.ref.namespace] ?? 0) + 1;
  return { matches: sourceHash === restoredHash, sourceHash, restoredHash, records: entities.length, namespaces };
}
