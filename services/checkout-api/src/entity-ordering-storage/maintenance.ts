import type { PoolClient } from "pg";
import type { OrderingState } from "../ordering-contract";
import type { OrderingContext } from "../ordering-selection";
import type { JsonDocument, JsonValue } from "../persistence";
import { canonicalRow, type CanonicalRow } from "./conversion";
import { document, key, layoutRef, sourcePath } from "./records";
import { orderingQueueSpecs, readOrderingQueueContexts } from "./queue-state";

const object = (value: JsonValue | undefined): JsonDocument => value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
const own = (target: JsonDocument, name: string, value: JsonValue) => Object.defineProperty(target, name, { value, writable: true, enumerable: true, configurable: true });
/** Only explicitly authorized administrative operations may call this full reader. */
export async function readCanonicalMaintenanceState(connection: PoolClient): Promise<OrderingState> {
  const rows = (await connection.query<CanonicalRow>("SELECT * FROM ordering_entity_records ORDER BY namespace,id")).rows.map(canonicalRow);
  const records = new Map(rows.map(record => [key(record.ref), record]));
  const state: JsonDocument = { stores: {}, orders: {}, memberships: [], idempotency: {}, events: [], cursor: 0 };
  function layout(input: JsonValue): JsonValue {
    const node = document(input);
    if (node.kind === "entity") {
      const record = records.get(key({ namespace: String(node.namespace), id: String(node.id) }));
      if (!record) throw new Error("Entità canonica mancante.");
      return hydrate(record.document);
    }
    if (node.kind === "array") return (node.items as JsonValue[]).map(layout);
    const result: JsonDocument = {};
    for (const entry of node.entries as JsonDocument[]) own(result, String(entry.key), layout(entry.layout));
    return result;
  }
  function hydrate(record: JsonDocument): JsonValue {
    const value = structuredClone(record.value);
    for (const [child, childLayout] of Object.entries(object(record.children))) own(document(value), child, layout(childLayout));
    return value;
  }
  const manifest = records.get(key(layoutRef));
  const rootLayout = object(manifest?.document.layout);
  for (const entry of Array.isArray(rootLayout.entries) ? rootLayout.entries as JsonDocument[] : []) {
    const name = String(entry.key); const node = object(entry.layout);
    if (node.kind === "array") own(state, name, []); else if (node.kind === "object") own(state, name, {});
  }
  const sorted = rows.filter(record => key(record.ref) !== key(layoutRef)).sort((left, right) => {
    const a = sourcePath(left); const b = sourcePath(right);
    return a.slice(0, -1).join("/").localeCompare(b.slice(0, -1).join("/")) || Number(a[a.length - 1]) - Number(b[b.length - 1]);
  });
  for (const record of sorted) {
    const path = sourcePath(record); const first = path[0];
    if (path.length === 1) {
      const value = structuredClone(record.document.value);
      for (const [child, childLayout] of Object.entries(object(record.document.children))) own(document(value), child, object(childLayout).kind === "array" ? [] : {});
      own(state, first, value); continue;
    }
    if (["stores", "orders", "groups"].includes(first) && path.length > 2) continue;
    const value = hydrate(record.document);
    if (["memberships", "events", "groupPaymentNotifications"].includes(first)) { if (!Array.isArray(state[first])) own(state, first, []); (state[first] as JsonValue[]).push(value); continue; }
    if (["promotions", "operationalEmails", "orderPush"].includes(first) && ["movements", "messages", "subscriptions"].includes(path[1])) {
      const parent = object(state[first]); if (!Array.isArray(parent[path[1]])) own(parent, path[1], []); (parent[path[1]] as JsonValue[]).push(value); own(state, first, parent); continue;
    }
    if (first === "promotions" && path[1] === "coupons" && path.length === 4) {
      const parent = object(state.promotions); const coupons = object(parent.coupons); if (!Array.isArray(coupons[path[2]])) own(coupons, path[2], []); (coupons[path[2]] as JsonValue[]).push(value); own(parent, "coupons", coupons); own(state, first, parent); continue;
    }
    let parent = state;
    for (const segment of path.slice(0, -1)) { if (!Object.hasOwn(parent, segment)) own(parent, segment, {}); parent = document(parent[segment]); }
    own(parent, path[path.length - 1], value);
  }
  const ordering = state as unknown as OrderingState;
  const selection = { kind: "maintenance", operation: "bootstrap" } as const;
  const context: OrderingContext = { selection, loadedOrderIds: new Set(Object.keys(ordering.orders)), loadedGroupIds: new Set(Object.keys(object(state.groups))), createdOrderIds: new Set(), createdGroupIds: new Set(),
    queues: await readOrderingQueueContexts(connection, orderingQueueSpecs(ordering, selection), {}) };
  Object.defineProperty(ordering, "__context", { value: context, enumerable: false });
  return ordering;
}
