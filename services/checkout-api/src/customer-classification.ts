import { marketingNoticeVersion } from "@pizzaos/domain";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { CustomerClassification, CustomerClassificationWorkspace, CustomerFieldChange, IndividualActor, IndividualLine, IndividualProduct, IndividualStore } from "@pizzaos/domain";
import type { OrderingService, OrderingState } from "./ordering-contract";
import { OrderingError } from "./ordering-error";

export const linkedCustomerAccountsSql = `
  SELECT customer_id FROM ordering_entity_order_index WHERE store_id=$1
  UNION SELECT customer_id FROM ordering_entity_records WHERE namespace='ordering-customerMemberships' AND store_id=$1
  UNION SELECT document->>'customerId' FROM customer_engagement_documents WHERE kind='preferences'
    AND document->>'storeId'=$1 AND document->'version'=to_jsonb(${marketingNoticeVersion}::integer) AND (document#>>'{preferences,email}'='true' OR document#>>'{preferences,push}'='true')
  UNION SELECT jsonb_object_keys(document->'value'->'customers') FROM ordering_entity_records
    WHERE namespace='ordering-storeClassification' AND id=$1
`;

export function classification(state: OrderingState, storeId: string): CustomerClassificationWorkspace {
  return state.storeClassification?.[storeId] ?? { tags: [], customers: {} };
}

function emptyClassification(): CustomerClassification {
  return { blacklist: false, goldenlist: false, tagIds: [] };
}

export function individualClassification(state: OrderingState, storeId: string, customerId?: string): CustomerClassification {
  const { customers } = classification(state, storeId);
  return customerId && Object.hasOwn(customers, customerId) ? customers[customerId]! : emptyClassification();
}

function persist(state: OrderingState, storeId: string, workspace: CustomerClassificationWorkspace) {
  (state.storeClassification ??= {})[storeId] = workspace;
}

function record(input: unknown, fields?: string[]): asserts input is Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) || fields && Object.keys(input).some(field => !fields.includes(field))) {
    throw new OrderingError("invalid_input", "Controlla i dati della classificazione.");
  }
}

function change<T>(input: unknown, valid: (value: unknown) => value is T): CustomerFieldChange<T> {
  record(input, ["expected", "value"]);
  if (!valid(input.expected) || !valid(input.value)) throw new OrderingError("invalid_input", "Controlla i dati della classificazione.");
  return { expected: input.expected, value: input.value };
}

function applicable<T>(current: T, intent: CustomerFieldChange<T>) {
  if (current !== intent.expected && current !== intent.value) {
    throw new OrderingError("revision_conflict", "La classificazione è cambiata. Rileggi prima di salvare.");
  }
}

const boolean = (value: unknown): value is boolean => typeof value === "boolean";
const label = (value: unknown): value is string | null => value === null || typeof value === "string" && value.trim().length > 0 && value.length <= 120;

export function changeClassification(state: OrderingState, storeId: string, customerId: string, input: unknown): CustomerClassification {
  record(input, ["blacklist", "goldenlist", "tags"]);
  const workspace = classification(state, storeId);
  const current = individualClassification(state, storeId, customerId);
  const next = structuredClone(current);
  for (const field of ["blacklist", "goldenlist"] as const) {
    if (Object.hasOwn(input, field)) {
      const intent = change(input[field], boolean);
      applicable(current[field], intent);
      next[field] = intent.value;
    }
  }
  if (Object.hasOwn(input, "tags")) {
    record(input.tags);
    const tagIds = new Set(current.tagIds);
    for (const [id, value] of Object.entries(input.tags)) {
      const intent = change(value, boolean);
      if (intent.value && !workspace.tags.some(tag => tag.id === id)) {
        throw new OrderingError("revision_conflict", "Il tag selezionato non è più disponibile.");
      }
      applicable(tagIds.has(id), intent);
      if (intent.value) tagIds.add(id);
      else tagIds.delete(id);
    }
    next.tagIds = [...tagIds].sort();
  }
  if (next.blacklist || next.goldenlist || next.tagIds.length) workspace.customers[customerId] = next;
  else delete workspace.customers[customerId];
  if (workspace.tags.length || Object.keys(workspace.customers).length || state.storeClassification?.[storeId]) persist(state, storeId, workspace);
  return structuredClone(next);
}

export function changeCustomerTag(state: OrderingState, storeId: string, id: string, input: unknown): CustomerClassificationWorkspace {
  const intent = change(input, label);
  const value = intent.value?.trim() ?? null;
  const workspace = classification(state, storeId);
  const index = workspace.tags.findIndex(tag => tag.id === id);
  const current = workspace.tags[index]?.name ?? null;
  applicable(current, { expected: intent.expected, value });
  if (current === value) return structuredClone(workspace);
  if (value !== null) {
    if (workspace.tags.some(tag => tag.id !== id && tag.name.toLocaleLowerCase("it") === value.toLocaleLowerCase("it"))) {
      throw new OrderingError("invalid_input", "Esiste già un tag con questo nome.");
    }
    if (index < 0) workspace.tags.push({ id, name: value });
    else workspace.tags[index] = { id, name: value };
  } else {
    workspace.tags.splice(index, 1);
    for (const [customerId, customer] of Object.entries(workspace.customers)) {
      customer.tagIds = customer.tagIds.filter(tagId => tagId !== id);
      if (!customer.blacklist && !customer.goldenlist && !customer.tagIds.length) delete workspace.customers[customerId];
    }
  }
  persist(state, storeId, workspace);
  return structuredClone(workspace);
}

export function restrictedLine(store: IndividualStore, line: IndividualLine): boolean {
  const ids = new Set([line.productId, ...(line.mealSelections ?? []).map(item => item.productId)]);
  const product = store.products.find(item => item.id === line.productId);
  for (const included of product?.meal?.included ?? []) ids.add(included.productId);
  return store.products.some(item => item.goldenOnly && ids.has(item.id));
}

export function referencesGoldenProduct(product: IndividualProduct, products: IndividualProduct[]): boolean {
  if (product.goldenOnly) return true;
  if (!product.meal) return false;
  const ids = new Set([...(product.meal.included ?? []).map(item => item.productId),
    ...product.meal.steps.flatMap(step => step.alternatives.map(item => item.productId))]);
  return products.some(item => item.goldenOnly && ids.has(item.id));
}

export function containsGoldenProduct(products: IndividualProduct[], ids: readonly string[]): boolean {
  const references = new Set(ids);
  return products.some(product => references.has(product.id) && referencesGoldenProduct(product, products));
}

export function registerCustomerClassificationRoutes(app: FastifyInstance, options: {
  service: OrderingService;
  authenticate(request: FastifyRequest): Promise<IndividualActor | null>;
}): void {
  const operations = options.service.customerClassification;
  if (!operations) return;
  const base = "/v1/pilot/stores/:id/customer-classification";
  app.get<{ Params: { id: string } }>(base, async (request, reply) => {
    reply.header("cache-control", "no-store");
    return operations.classification(await options.authenticate(request), request.params.id);
  });
  app.patch<{ Params: { id: string; customerId: string } }>(`${base}/customers/:customerId`, async (request, reply) => {
    reply.header("cache-control", "no-store");
    return operations.saveClassification(await options.authenticate(request), request.params.id, request.params.customerId, request.body);
  });
  app.put<{ Params: { id: string; tagId: string } }>(`${base}/tags/:tagId`, async (request, reply) => {
    reply.header("cache-control", "no-store");
    return operations.saveTag(await options.authenticate(request), request.params.id, request.params.tagId, request.body);
  });
}
