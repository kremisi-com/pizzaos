import type { EntityDimensions, EntityQuery, EntityRef, JsonValue } from "./contract";

export function entityError(code: "invalid_entity_input" | "entity_resource_required" | "entity_transaction_closed"): Error & { code: string } {
  const messages = {
    invalid_entity_input: "Dati dell'entità non validi.",
    entity_resource_required: "La transazione non possiede la risorsa richiesta.",
    entity_transaction_closed: "La transazione è già conclusa."
  };
  return Object.assign(new Error(messages[code]), { code });
}
function invalid(): never { throw entityError("invalid_entity_input"); }
export function entityString(value: unknown): asserts value is string {
  if (typeof value !== "string" || value.length < 1 || value.length > 200 || value.includes("\0")) invalid();
}
export function shape(value: unknown, allowed: readonly string[], required: readonly string[] = []): asserts value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) invalid();
  if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) invalid();
  const keys = Reflect.ownKeys(value);
  if (keys.some(key => typeof key !== "string" || !allowed.includes(key)) || required.some(key => !Object.hasOwn(value, key))) invalid();
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) invalid();
  }
}
export function validateRef(value: unknown): EntityRef {
  shape(value, ["namespace", "id"], ["namespace", "id"]);
  entityString(value.namespace); entityString(value.id);
  return { namespace: value.namespace, id: value.id };
}
export interface ProtectedResource { ref: EntityRef; mode: "shared" | "exclusive"; }
export function validateResource(value: unknown): ProtectedResource {
  shape(value, ["namespace", "id", "ref", "mode"]);
  if (Object.hasOwn(value, "ref") || Object.hasOwn(value, "mode")) {
    shape(value, ["ref", "mode"], ["ref", "mode"]);
    if (value.mode !== "shared" && value.mode !== "exclusive") invalid();
    return { ref: validateRef(value.ref), mode: value.mode };
  }
  return { ref: validateRef(value), mode: "exclusive" };
}
export const dimensionColumns = { storeId: "store_id", customerId: "customer_id", orderId: "order_id", groupId: "group_id" } as const;
export function validateDimensions(value: EntityDimensions): EntityDimensions {
  shape(value, Object.keys(dimensionColumns));
  for (const key of Object.keys(value)) entityString(value[key]);
  return { ...value };
}
export function validateQuery(value: EntityQuery): EntityQuery {
  shape(value, ["namespace", "limit", "afterId", ...Object.keys(dimensionColumns)], ["namespace"]);
  entityString(value.namespace);
  for (const key of Object.keys(dimensionColumns)) if (Object.hasOwn(value, key)) entityString(value[key]);
  if (Object.hasOwn(value, "afterId")) entityString(value.afterId);
  if (Object.hasOwn(value, "limit") && (!Number.isInteger(value.limit) || value.limit === undefined || value.limit < 1 || value.limit > 1000)) invalid();
  return { ...value };
}

/** Validates without invoking getters or toJSON; builds a canonical, detached JSON value. */
export function canonicalDocument(value: unknown): string {
  const ancestors = new Set<object>();
  function visit(input: unknown): JsonValue {
    if (input === null || typeof input === "string" || typeof input === "boolean") return input;
    if (typeof input === "number") { if (!Number.isFinite(input)) invalid(); return input; }
    if (typeof input !== "object" || ancestors.has(input)) invalid();
    ancestors.add(input);
    try {
      if (Array.isArray(input)) {
        const keys = Reflect.ownKeys(input);
        if (keys.length !== input.length + 1 || keys.some(key => typeof key !== "string" || key !== "length" && !/^(?:0|[1-9][0-9]*)$/.test(key))) invalid();
        const result: JsonValue[] = [];
        for (let index = 0; index < input.length; index++) {
          const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
          if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) invalid();
          result.push(visit(descriptor.value));
        }
        return result;
      }
      if (Object.getPrototypeOf(input) !== Object.prototype && Object.getPrototypeOf(input) !== null) invalid();
      const keys = Reflect.ownKeys(input);
      if (keys.some(key => typeof key !== "string")) invalid();
      const result: { [key: string]: JsonValue } = Object.create(null) as { [key: string]: JsonValue };
      for (const key of (keys as string[]).sort()) {
        const descriptor = Object.getOwnPropertyDescriptor(input, key);
        if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) invalid();
        result[key] = visit(descriptor.value);
      }
      return result;
    } finally { ancestors.delete(input); }
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) invalid();
  return JSON.stringify(visit(value));
}
