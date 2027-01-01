import type { OrderingSql } from "./sql";
import type { OrderingRepositoryHooks } from "../postgres-repository";
import type { EntityRef, JsonDocument, JsonValue } from "../persistence";
import { canonicalRow, type CanonicalRow } from "./conversion";
import { document, key, mapRef, sourcePath, type StoredCanonicalRecord } from "./records";
import { cloneOrderingValue, observeBatch } from "./diagnostics";
import { orderingSelectionError } from "../ordering-selection";

import { object, own } from "./document-fields";

/** One identity map per materialization, bound to the caller's connection and snapshot. */
export function createRecordReader(connection: OrderingSql, hooks: OrderingRepositoryHooks, state: JsonDocument) {
  const records = new Map<string, StoredCanonicalRecord>();
  const injected = new Set<string>();
  async function rows(where: string, values: unknown[], entityKind: string): Promise<StoredCanonicalRecord[]> {
    const result = await connection.query<CanonicalRow>(`SELECT * FROM ordering_entity_records WHERE ${where} ORDER BY id COLLATE "C"`, values);
    observeBatch(hooks, "read", entityKind, result.rows.length);
    const found = result.rows.map(canonicalRow);
    for (const record of found) records.set(key(record.ref), record);
    return found;
  }
  async function get(ref: EntityRef): Promise<StoredCanonicalRecord | undefined> {
    const existing = records.get(key(ref)); if (existing) return existing;
    return (await rows("namespace=$1 AND id=$2", [ref.namespace, ref.id], ref.namespace.replace(/^ordering-/, "")))[0];
  }
  async function hydrateLayout(input: JsonValue): Promise<JsonValue> {
    const layout = document(input);
    if (layout.kind === "entity") {
      const record = await get({ namespace: String(layout.namespace), id: String(layout.id) });
      if (!record) throw orderingSelectionError();
      return hydrate(record);
    }
    if (layout.kind === "array") return Promise.all((layout.items as JsonValue[]).map(hydrateLayout));
    const result: JsonDocument = {};
    for (const entry of layout.entries as JsonDocument[]) own(result, String(entry.key), await hydrateLayout(entry.layout));
    return result;
  }
  async function preload(layouts: JsonValue[]) {
    const needed = new Map<string, Set<string>>();
    function inspect(input: JsonValue) {
      const layout = document(input);
      if (layout.kind === "entity") {
        const ref = { namespace: String(layout.namespace), id: String(layout.id) };
        if (!records.has(key(ref))) { const ids = needed.get(ref.namespace) ?? new Set<string>(); ids.add(ref.id); needed.set(ref.namespace, ids); }
      } else if (layout.kind === "array") for (const child of layout.items as JsonValue[]) inspect(child);
      else for (const entry of layout.entries as JsonDocument[]) inspect(entry.layout);
    }
    for (const layout of layouts) inspect(layout);
    for (const [namespace, ids] of needed) {
      const found = await rows("namespace=$1 AND id=ANY($2::text[])", [namespace, [...ids]], namespace.replace(/^ordering-/, ""));
      if (found.length !== ids.size) throw orderingSelectionError();
    }
  }
  async function hydrate(record: StoredCanonicalRecord): Promise<JsonValue> {
    const result = cloneOrderingValue(record.document.value, hooks);
    await preload(Object.values(object(record.document.children)));
    for (const [child, layout] of Object.entries(object(record.document.children))) own(document(result), child, await hydrateLayout(layout));
    return result;
  }
  async function inject(record: StoredCanonicalRecord) {
    if (injected.has(key(record.ref))) return;
    injected.add(key(record.ref));
    if (record.document.retiredReceipt === true) throw orderingSelectionError();
    const path = sourcePath(record); if (!path?.length) throw orderingSelectionError();
    const value = await hydrate(record);
    if (path.length === 1) {
      const existing = object(state[path[0]]); const scalar = object(value);
      for (const [name, entry] of Object.entries(scalar)) if (!Object.hasOwn(existing, name)) own(existing, name, entry);
      own(state, path[0], existing); return;
    }
    if (["memberships", "events", "groupPaymentNotifications"].includes(path[0])) {
      if (!Array.isArray(state[path[0]])) own(state, path[0], []);
      (state[path[0]] as JsonValue[]).push(value); return;
    }
    if (path[0] === "promotions" && path[1] === "coupons" && path.length === 4) {
      const parent = object(state.promotions); const coupons = object(parent.coupons);
      const list = Array.isArray(coupons[path[2]]) ? coupons[path[2]] as JsonValue[] : [];
      list.push(value); own(coupons, path[2], list); own(parent, "coupons", coupons); own(state, "promotions", parent); return;
    }
    if (["promotions", "operationalEmails", "orderPush"].includes(path[0]) && ["movements", "messages", "subscriptions"].includes(path[1])) {
      const parent = object(state[path[0]]); const list = Array.isArray(parent[path[1]]) ? parent[path[1]] as JsonValue[] : [];
      list.push(value); own(parent, path[1], list); own(state, path[0], parent); return;
    }
    let parent = state;
    for (const name of path.slice(0, -1)) {
      if (!Object.hasOwn(parent, name)) own(parent, name, {});
      parent = document(parent[name]);
    }
    own(parent, path[path.length - 1], value);
  }
  async function loadMap(field: string, id: string) { const record = await get(mapRef(field, id)); if (record) await inject(record); return record; }
  async function loadRows(namespace: string, predicate = "TRUE", parameters: unknown[] = []) {
    const found = await rows(`namespace=$1 AND ${predicate}`, [namespace, ...parameters], namespace.replace(/^ordering-/, ""));
    found.sort((left, right) => { const a = sourcePath(left); const b = sourcePath(right); const comparison = a.slice(0, -1).join("/").localeCompare(b.slice(0, -1).join("/")); return comparison || Number(a[a.length - 1]) - Number(b[b.length - 1]); });
    for (const record of found) await inject(record);
    return found;
  }
  async function ids(sql: string, parameters: unknown[], entityKind: string): Promise<string[]> {
    const found = (await connection.query<{ id: string }>(sql, parameters)).rows;
    observeBatch(hooks, "read", entityKind, found.length);
    return found.map(row => row.id);
  }
  // Project only for repeatable-read callbacks. Never use partial documents for a write.
  async function projectStores(fields: string[], filter = "TRUE", parameters: unknown[] = [], images = false) {
    const products = images ? ` || jsonb_build_object('products', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id',p->'id','imageId',p->'imageId','goldenOnly',p->'goldenOnly','meal',p->'meal'))
      FROM jsonb_array_elements(document#>'{value,products}') p
    ), '[]'::jsonb))` : "";
    const result = await connection.query<{ source: string; value: JsonDocument }>(`
      SELECT document#>>'{sourcePath,1}' AS source,
        (SELECT jsonb_object_agg(k,v) FROM jsonb_each(document->'value') fields(k,v) WHERE k=ANY($1::text[]))${products} AS value
      FROM ordering_entity_records WHERE namespace='ordering-stores' AND ${filter} ORDER BY id COLLATE "C"`, [fields, ...parameters]);
    observeBatch(hooks, "read", "store-metadata", result.rows.length);
    for (const row of result.rows) own(object(state.stores), row.source, row.value);
  }

  return { records, get, inject, rows, hydrate, loadMap, loadRows, ids, projectStores };
}

export type RecordReader = ReturnType<typeof createRecordReader>;
