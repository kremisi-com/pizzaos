import { createHash } from "node:crypto";
import { canonicalEntityDocument } from "../persistence";
import type { EntityDimensions, EntityRecord, EntityRef, JsonDocument, JsonValue } from "../persistence";
import { decomposeOrderingSnapshot, restoreOrderingSnapshot, type SnapshotEntity } from "../ordering-snapshot-conversion";

export const layoutRef = { namespace: "ordering-conversion-manifest", id: "v1" };
export function storageError(code: string, message = "Archivio di ordinazione temporaneamente non disponibile."): Error & { code: string; statusCode: number } {
  return Object.assign(new Error(message), { code, statusCode: code === "storage_conversion_conflict" ? 409 : 503 });
}
export function document(value: unknown): JsonDocument {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw storageError("invalid_ordering_snapshot");
  return value as JsonDocument;
}
export const string = (value: JsonValue | undefined): string | undefined => typeof value === "string" ? value : undefined;
export function hash(value: unknown): string { return createHash("sha256").update(canonicalEntityDocument({ value })).digest("hex"); }
const entityFingerprint = (entity: SnapshotEntity) => createHash("sha256").update(canonicalEntityDocument({ document: entity.document, dimensions: { ...entity.dimensions } })).digest("hex");
export function key(ref: EntityRef): string { return JSON.stringify([ref.namespace, ref.id]); }
const validId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 200 && !value.includes("\0");
export function nativeId(value: string): string { return validId(value) ? value : `key:${hash(value)}`; }
export function compositeId(...parts: string[]): string { return hash(parts); }
export function mapRef(field: string, sourceKey: string): EntityRef {
  return { namespace: `ordering-${field}`, id: ["idempotency", "additionIdempotency", "groupJoins", "groupTransfers", "groupTransitions", "groupRefundRequests", "groupAdditionRefundRequests", "groupContexts", "groupLimits"].includes(field) ? hash(sourceKey) : nativeId(sourceKey) };
}
function identity(path: string[], value: JsonValue, fallback: EntityRef): EntityRef {
  const field = path[0]; const item = value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
  if (path.length === 2 && !["memberships", "events", "groupPaymentNotifications"].includes(field)) return mapRef(field, path[1]);
  if (path.length === 4 && ["ingredients", "additions", "participants", "payments"].includes(path[2])) {
    return { namespace: fallback.namespace, id: compositeId(path[1], string(item.id) ?? path[3]) };
  }
  if (field === "promotions" && path[1] === "coupons" && path.length === 4) return { namespace: fallback.namespace, id: compositeId(path[2], string(item.id) ?? path[3]) };
  if (field === "memberships") return { namespace: fallback.namespace, id: compositeId(string(item.storeId) ?? "", string(item.email) ?? "", hash(value)) };
  if (field === "events") return { namespace: fallback.namespace, id: nativeId(String(item.cursor ?? path[1])) };
  if (field === "groupPaymentNotifications") return { namespace: fallback.namespace, id: nativeId(string(item.id) ?? hash(path)) };
  if (path.length === 3 && ["programs", "coupons", "terms", "revisions", "entries", "riders", "assignments", "issues"].includes(path[1])) return { namespace: fallback.namespace, id: nativeId(path[2]) };
  if (path.length === 3 && ["messages", "subscriptions", "movements"].includes(path[1])) return { namespace: fallback.namespace, id: nativeId(string(item.id) ?? hash(path)) };
  if (field === "protectedOrderCalendars" && path.length === 3) return { namespace: fallback.namespace, id: compositeId(path[1], path[2]) };
  return fallback;
}

/** Canonical records retain native aggregate identities. The manifest is frozen conversion evidence only. */
export function encodeCanonicalSnapshot(snapshot: unknown): SnapshotEntity[] {
  const source = decomposeOrderingSnapshot(snapshot);
  const records = new Map(source.map(entity => [key(entity.ref), entity]));
  const converted = new Map<string, SnapshotEntity>();
  const visited = new Map<string, EntityRef>();
  function rewrite(layoutValue: JsonValue, path: string[]): JsonValue {
    const layout = document(layoutValue);
    if (layout.kind === "object") {
      const entries = layout.entries as JsonDocument[];
      return { kind: "object", entries: entries.map(entry => ({ key: entry.key, layout: rewrite(entry.layout, [...path, String(entry.key)]) })) };
    }
    if (layout.kind === "array") return { kind: "array", items: (layout.items as JsonValue[]).map((child, index) => rewrite(child, [...path, String(index)])) };
    const oldRef = { namespace: String(layout.namespace), id: String(layout.id) }; const oldKey = key(oldRef);
    const entity = records.get(oldKey); if (!entity) throw storageError("invalid_snapshot_entities");
    const ref = identity(path, entity.document.value, entity.ref);
    const existing = visited.get(oldKey); if (existing) return { kind: "entity", ...existing };
    if (converted.has(key(ref))) throw storageError("invalid_ordering_snapshot", "Identità duplicate nello snapshot di ordinazione.");
    visited.set(oldKey, ref);
    const children: JsonDocument = {};
    for (const [child, childLayout] of Object.entries(document(entity.document.children))) children[child] = rewrite(childLayout, [...path, child]);
    const dimensions = { ...entity.dimensions };
    const convertedRecord = { ref, document: { value: entity.document.value, children, sourcePath: path }, dimensions };
    converted.set(key(ref), convertedRecord);
    return { kind: "entity", ...ref };
  }
  const manifest = records.get(key(layoutRef)); if (!manifest) throw storageError("invalid_snapshot_entities");
  const layout = rewrite(manifest.document.layout, []);
  const entities = [...converted.values()].sort((left, right) => key(left.ref).localeCompare(key(right.ref), "en"));
  const hashes = entities.map(entity => ({ ...entity.ref, hash: entityFingerprint(entity) }));
  entities.push({ ref: { ...layoutRef }, dimensions: {}, document: { format: 1, layout, hashes } });
  return JSON.parse(canonicalEntityDocument({ entities })).entities;
}

/** Full scans are restricted to explicit conversion/comparison, never domain mutations. */
export function decodeCanonicalSnapshot(records: readonly SnapshotEntity[]): JsonDocument {
  const storedManifest = records.find(entity => key(entity.ref) === key(layoutRef));
  if (!storedManifest || !Array.isArray(storedManifest.document.hashes)) throw storageError("invalid_snapshot_entities");
  const expected = new Map((storedManifest.document.hashes as JsonDocument[]).map(entry => [key({ namespace: String(entry.namespace), id: String(entry.id) }), String(entry.hash)]));
  if (expected.size !== records.length - 1) throw storageError("invalid_snapshot_entities");
  for (const entity of records) if (key(entity.ref) !== key(layoutRef) && expected.get(key(entity.ref)) !== entityFingerprint(entity)) throw storageError("invalid_snapshot_entities");
  const entities = records.map(entity => ({ ref: entity.ref, dimensions: entity.dimensions, document: key(entity.ref) === key(layoutRef) ? entity.document : { value: entity.document.value, children: entity.document.children } }));
  // The graph uses the public conversion integrity hash rather than a runtime document hash.
  const manifest = entities.find(entity => key(entity.ref) === key(layoutRef));
  if (!manifest) throw storageError("invalid_snapshot_entities");
  const cloned = JSON.parse(canonicalEntityDocument({ entities })).entities as SnapshotEntity[];
  const copy = cloned.find(entity => key(entity.ref) === key(layoutRef));
  if (!copy) throw storageError("invalid_snapshot_entities");
  copy.document.hashes = cloned.filter(entity => key(entity.ref) !== key(layoutRef)).map(entity => ({ ...entity.ref, hash: createHash("sha256").update(canonicalEntityDocument({ document: entity.document, dimensions: { ...entity.dimensions } })).digest("hex") }));
  return restoreOrderingSnapshot(cloned);
}

export interface StoredCanonicalRecord extends SnapshotEntity { version: number; }
export function fromEntityRecord(record: EntityRecord): StoredCanonicalRecord { return { ...record, document: record.document }; }
export function valueOf(record: SnapshotEntity): JsonValue { return record.document.value; }
export function sourcePath(record: SnapshotEntity): string[] { return record.document.sourcePath as string[]; }
export function recordDimensions(value: JsonDocument, inherited: EntityDimensions = {}): EntityDimensions {
  const result = { ...inherited };
  for (const dimension of ["storeId", "customerId", "orderId", "groupId"] as const) if (validId(value[dimension])) result[dimension] = value[dimension];
  return result;
}
