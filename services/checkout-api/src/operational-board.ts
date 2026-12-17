import { planner } from "./delivery-planning";
import { manualFit, ovenUnits, ovenCycles } from "./oven-capacity";
import { departmentFor } from "./production-routing";
import { localTime, serviceDay } from "./planning-time";
import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { effectivePlanningDay, mealHours, productType, sandwichUsesOven, ovensAt, defaultDeliveryPlanning, emptyPlanningDay, DELIVERY_VEHICLES, fulfillmentWindow, type IndividualActor, type IndividualOrder, type IndividualSlot, type OperationalItem, type OperationalSettings, type OperationalSetup, type OperationalWork } from "@pizzaos/domain";
import { assignRider, type DeliveryOrderingState } from "./delivery/delivery-service";
import type { OperationalBoardService, OrderingSelection, OrderingState, ProductionOrder } from "./ordering-contract";
import { OrderingError } from "./ordering-error";
import { planOperationalBoard, type OperationalPlanningInput, type OperationalRoadTime } from "./operational-planning";

type Store = OrderingState["stores"][string];
type PlanningSnapshot = OperationalPlanningInput & { version: string };
type Read = <T>(work: (state: OrderingState) => T, selection: OrderingSelection) => Promise<T>;

interface Options {
  demand?: import("./checkout-demand").Demand;
  read: Read;
  transact: Read;
  now: () => Date;
  authorize(state: OrderingState, actor: IndividualActor | null, storeId: string): void;
  slots(state: OrderingState, store: Store, instant: number): IndividualSlot[];
  roadTimes?: (input: Pick<OperationalPlanningInput, "store" | "orders" | "riders" | "settings">) => Promise<OperationalRoadTime>;
}

const identifier = z.string().min(1).max(200).refine(value => !["__proto__", "prototype", "constructor"].includes(value));
const department = z.strictObject({
  oven: z.boolean().optional(),
  id: identifier,
  name: z.string().trim().min(1).max(80),
  capacityGroup: identifier,
  minutes: z.number().int().min(1).max(240),
  batchSize: z.number().int().min(1).max(1000).nullable()
});

const bounded = (min: number, max: number) => z.number().int().min(min).max(max);
const staffing = z.strictObject({ cooks: bounded(0, 40), riders: bounded(0, 40) });
const band = staffing.extend({ from: bounded(0, 1439), until: bounded(1, 1440) })
  .refine(value => value.from < value.until);
const mealOverride = staffing.partial().extend({
  bands: z.array(band).max(80).refine(rows => rows.every((row, i) =>
    rows.slice(i + 1).every(other => row.until <= other.from || other.until <= row.from))).optional()
});
const planning = z.strictObject({
  staffing: z.strictObject({
    lunch: staffing, dinner: staffing, split: bounded(1, 1439), vehicle: z.enum(DELIVERY_VEHICLES)
  }).optional(),
  pickupLead: bounded(0, 180).optional(),
  enabled: z.boolean(), normal: bounded(5, 180), flexible: bounded(10, 240), step: bounded(5, 60),
  discount: bounded(0, 100), bag: bounded(1, 100), stop: bounded(1, 60), age: bounded(1, 180),
  maxStops: bounded(1, 6), prep: bounded(0, 120), margin: bounded(0, 90)
}).refine(value => value.flexible > value.normal && value.step <= value.normal);
const planningDay = z.strictObject({
  inheritWeek: z.literal(true).optional(),
  meals: z.strictObject({ lunch: mealOverride.optional(), dinner: mealOverride.optional() }).optional(),
  cooks: bounded(0, 40), delay: bounded(0, 240), unavailable: z.array(identifier).max(40),
  shifts: z.array(z.strictObject({ riderId: identifier, from: bounded(0, 1439), until: bounded(1, 1440) })
    .refine(value => value.until > value.from)).max(80),
  external: z.array(z.strictObject({ at: bounded(0, 1439), quantity: bounded(1, 500) })).max(80)
});
const settings = z.strictObject({
  departments: z.array(department).max(40),
  defaultDepartmentId: identifier.nullable(),
  categories: z.record(identifier, identifier),
  products: z.record(identifier, identifier),
  precedence: z.array(z.enum(["pickup", "delivery"])).length(2),
  riders: z.array(z.strictObject({ riderId: identifier, vehicle: z.enum(DELIVERY_VEHICLES) })).max(40),
  fallbackSpeedKmH: z.number().finite().min(1).max(130)
});
const change = <T extends z.ZodType>(value: T) => z.strictObject({ expected: value, value }).optional();
const patchSchema = z.strictObject({
  planning: change(planning),
  week: change(z.array(planningDay).length(7)),
  exceptions: change(z.record(z.iso.date(), planningDay)),
  departments: change(settings.shape.departments),
  defaultDepartmentId: change(settings.shape.defaultDepartmentId),
  categories: change(settings.shape.categories),
  products: change(settings.shape.products),
  precedence: change(settings.shape.precedence),
  riders: change(settings.shape.riders),
  fallbackSpeedKmH: change(settings.shape.fallbackSpeedKmH)
});
const workSchema = z.strictObject({
  workId: identifier, action: z.enum(["start", "ready"]), expected: z.enum(["pending", "started"]),
  routingToken: identifier, requestId: identifier
});
const rescheduleSchema = z.strictObject({ slotId: identifier, expectedRevision: z.number().int().nonnegative(), requestId: identifier });
const activeStatuses = ["awaiting_acceptance", "awaiting_customer", "accepted", "preparing", "ready", "out_for_delivery"];

function invalid(message = "Dati della visualizzazione operativa non validi."): never { throw new OrderingError("invalid_input", message); }
function conflict(message = "La comanda è cambiata. Rileggi prima di riprovare."): never { throw new OrderingError("revision_conflict", message); }
function invalidTransition(message: string): never { throw new OrderingError("invalid_transition", message); }
function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) invalid();
  return result.data;
}

const staffConfirmation = z.strictObject({
  expected: z.strictObject({ settings: z.record(z.string(), z.unknown()), orderSchedule: z.record(z.string(), z.unknown()) }),
  changes: z.array(z.strictObject({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    meal: z.enum(["lunch", "dinner"]), riders: bounded(0, 40) })).min(1).max(14),
  confirmed: z.literal(true)
});

function readSettings(store: Store): OperationalSettings {
  return store.operationalSettings ?? {
    departments: [], defaultDepartmentId: null, categories: {}, products: {},
    precedence: ["pickup", "delivery"], riders: [], fallbackSpeedKmH: 15
  };
}

function readRiders(state: OrderingState, storeId: string) {
  const data = (state as DeliveryOrderingState).delivery;
  return Object.values(data?.riders ?? {}).filter(rider => rider.storeId === storeId && rider.active);
}

function setup(state: OrderingState, store: Store): OperationalSetup {
  return {
    ...(store.orderSchedule ? { orderSchedule: store.orderSchedule } : {}),
    settings: { planning: defaultDeliveryPlanning(), week: Array.from({ length: 7 }, emptyPlanningDay), exceptions: {}, ...readSettings(store) },
    categories: (store.menu?.sections ?? []).map(({ id, name }) => ({ id, name })),
    products: store.products.map(product => ({id:product.id,name:product.name,
      ...(productType(product)==="sandwich"?{sandwichOven:sandwichUsesOven(store.menu?.sandwichBreadCatalog),
        categoryIds:store.menu?.sections.filter(s=>s.productIds.includes(product.id)).map(s=>s.id)??[]}: {})
    })),
    riders: readRiders(state, store.id).map(({ id, name }) => ({ id, name }))
  };
}

function patched(current: OperationalSetup, patch: z.infer<typeof patchSchema>): OperationalSettings {
  const next = structuredClone(current.settings);
  function apply<Key extends keyof OperationalSettings>(key: Key, edit: { expected: OperationalSettings[Key]; value: OperationalSettings[Key] } | undefined) {
    if (!edit) return;
    if (!isDeepStrictEqual(next[key], edit.expected)) conflict("Le regole sono cambiate. Verifica le modifiche prima di salvarle di nuovo.");
    next[key] = edit.value;
  }
  apply("planning", patch.planning);
  apply("week", patch.week);
  apply("exceptions", patch.exceptions);
  apply("departments", patch.departments);
  apply("defaultDepartmentId", patch.defaultDepartmentId);
  apply("categories", patch.categories);
  apply("products", patch.products);
  apply("precedence", patch.precedence);
  apply("riders", patch.riders);
  apply("fallbackSpeedKmH", patch.fallbackSpeedKmH);
  const departments = new Set(next.departments.map(value => value.id));
  if(next.departments.filter(item=>item.oven).length>1)invalid("Seleziona un solo reparto per i forni del Profilo.");
  const names = new Set(next.departments.map(value => value.name.toLocaleLowerCase("it-IT")));
  if (departments.size !== next.departments.length || names.size !== departments.size || new Set(next.precedence).size !== 2
    || new Set(next.riders.map(value => value.riderId)).size !== next.riders.length) invalid("Reparti, rider e precedenze devono essere univoci.");
  if (next.defaultDepartmentId === null ? departments.size > 0 : !departments.has(next.defaultDepartmentId)) invalid("Scegli un reparto predefinito.");
  if ([...Object.values(next.categories), ...Object.values(next.products)].some(value => !departments.has(value))) invalid("Le regole devono puntare a un reparto esistente.");
  if (patch.categories && Object.keys(next.categories).some(id => !current.categories.some(category => category.id === id))) invalid("Seleziona categorie del menu pubblicato.");
  if (patch.products && Object.keys(next.products).some(id => !current.products.some(product => product.id === id))) invalid("Seleziona prodotti del menu pubblicato.");
  if (patch.riders && next.riders.some(value => !current.riders.some(rider => rider.id === value.riderId))) invalid("Seleziona rider attivi della sede.");
  if (next.planning?.enabled && !next.departments.length) invalid("Configura almeno un reparto per la pianificazione.");
  if (next.week?.some(day => day.inheritWeek)) invalid();
  for (const day of [...(next.week ?? []), ...Object.values(next.exceptions ?? {})]) {
    const defaults = next.planning?.staffing;
    if (defaults && (day.meals?.lunch?.bands?.some(b => b.until > defaults.split) ||
        day.meals?.dinner?.bands?.some(b => b.from < defaults.split))) {
      invalid("Verifica le fasce orarie di pranzo e cena.");
    }
    if (day.unavailable.some(id => !departments.has(id))) invalid("Verifica i reparti non disponibili.");
    if (day.shifts.some((shift, i) => !next.riders.some(r => r.riderId === shift.riderId) ||
      day.shifts.slice(i + 1).some(other => other.riderId === shift.riderId && shift.from < other.until && shift.until > other.from))) {
      invalid("Verifica i rider in servizio e i turni sovrapposti.");
    }
  }
  return next;
}

function digest(value: unknown): string {
  const payload = JSON.stringify(value, (_field, item: unknown) =>
    item !== null && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([left], [right]) => left.localeCompare(right)))
      : item);
  return createHash("sha256").update(payload).digest("hex");
}

export function ovenWorkMinutes(ovens: {cycle:number;size:number}[], quantity:number) {
  // Earliest instant at which the independent ovens have completed enough full cycles.
  let low=0, high=Math.min(...ovens.map(o=>o.cycle*Math.ceil(quantity/o.size)));
  while(low<high){
    const mid=Math.floor((high+low)/2);
    if(ovens.reduce((sum,o)=>sum+Math.floor(mid/o.cycle)*o.size,0)>=quantity)high=mid;
    else low=mid+1;
  }
  return low;
}

export function productionFor(order: ProductionOrder, store: Store): NonNullable<ProductionOrder["production"]> {
  if (order.production) return order.production;
  const config = readSettings(store);
  const grouped = new Map<string, OperationalItem[]>();
  function add(item: OperationalItem) {
    const index=Number(item.id.slice(order.id.length+1).split(":")[0]);
    const frozen=order.quote.lines[index]?.ovenProductIds;
    const target = departmentFor(store,config,item.productId,frozen?.includes(item.productId));
    if (!target) return;
    const items = grouped.get(target) ?? [];
    items.push(item);
    grouped.set(target, items);
  }
  if (order.status === "accepted") {
    order.quote.lines.forEach((line, index) => {
      const prefix = `${order.id}:${index}`;
      const steps = line.composition?.mealSteps;
      if (steps?.length) {
        steps.forEach((step, stepIndex) => add({
          id: `${prefix}:${stepIndex}`,
          productId: step.productId,
          name: step.productName,
          quantity: line.quantity * (step.quantity ?? 1),
          instructions: [
            ...(line.notes ? [line.notes] : []),
            ...(step.notes ? [step.notes] : []),
            ...(step.removedIngredientNames ?? []).map(name => `Senza ${name}`),
            ...step.composition.choices.map(choice => choice.name)
          ]
        }));
        return;
      }
      add({
        id: prefix, productId: line.productId, name: line.name, quantity: line.quantity,
        instructions: [...(line.notes ? [line.notes] : []), ...(line.composition?.choices ?? []).map(choice => choice.name)]
      });
    });
  }
  const work: OperationalWork[] = config.departments.flatMap(value => {
    const items = grouped.get(value.id);
    if (!items?.length) return [];
    const promise=localTime(Date.parse(fulfillmentWindow(order).slotStartsAt),store.timeZone);
    const ovens=value.oven&&store.orderSchedule?.services?ovensAt(store.orderSchedule.services,promise.date,
      Math.max(0,promise.time-1-(order.cart.mode==="delivery"?store.orderSchedule.services.deliveryLead:0))):[];
    const quantity = items.reduce((total, item) => total + item.quantity, 0);
    return [{
      id: value.id, departmentId: value.id, departmentName: value.name, capacityGroup: value.capacityGroup,
      minutes: ovens.length
        ? ovenWorkMinutes(ovens,quantity)
        : (config.planning?.enabled ? Math.ceil(value.minutes * 100 / (100 - config.planning.margin)) : value.minutes)
        * (value.batchSize === null ? 1 : Math.ceil(quantity / value.batchSize)),
      items, state: "pending", startedAt: null, readyAt: null, requestIds: []
    }];
  });
  return { routingToken: digest([work, order.operatorEdits?.length ?? 0]), work };
}

export function operationalOrderView(order: ProductionOrder): IndividualOrder {
  const { production, operatorEdits: _history, operationalSequence, riderMinutes, ...visible } = order;
  void _history;
  void riderMinutes;
  void operationalSequence;
  return production ? { ...visible, operationalWorkManaged: true } : visible;
}

function snapshot(state: OrderingState, store: Store, now: Date): PlanningSnapshot {
  const config = readSettings(store);
  const delivery = (state as DeliveryOrderingState).delivery;
  const orders = Object.values(state.orders)
    .filter(order => order.storeId === store.id && activeStatuses.includes(order.status) && (!order.settlement || order.submittedAt))
    .sort((left, right) => left.id.localeCompare(right.id))
    .map(order => {
      const production = productionFor(order, store);
      return { order: operationalOrderView(order), work: production.work, routingToken: production.routingToken };
    });
  const shifted = new Set(config.riders.map(rider => rider.riderId));
  const today = localTime(now.getTime(), store.timeZone).date;
  const riders = readRiders(state, store.id).filter(rider => shifted.has(rider.id) && !rider.unavailable).map(rider => {
    const assigned = Object.values(state.orders)
      .filter(order => order.storeId === store.id && order.status === "out_for_delivery" && delivery?.assignments?.[order.id]?.riderId === rider.id)
      .sort((left, right) => (left.operationalSequence?.departureId ?? "").localeCompare(right.operationalSequence?.departureId ?? "")
        || (left.operationalSequence?.position ?? 0) - (right.operationalSequence?.position ?? 0)
        || fulfillmentWindow(left).slotStartsAt.localeCompare(fulfillmentWindow(right).slotStartsAt)
        || left.id.localeCompare(right.id));
    return { id: rider.id, name: rider.name,
      completedDeliveries: rider.dailyDeliveries?.date === today ? rider.dailyDeliveries.count : 0,
      returningFrom: rider.returningFrom,
      availableAt: assigned.length ? undefined : rider.estimatedReturnAt,
      activeOrderIds: assigned.map(order => order.id) };
  });
  const version = digest([
    store.id, store.latitude, store.longitude, store.orderSchedule?.revision, config,
    orders.map(({ order, routingToken }) => [order.id, order.revision, routingToken, delivery?.assignments?.[order.id] ?? null]),
    riders
  ]);
  const assignedRiders = new Map<string, string>();
  for (const { order } of orders) {
    const assignment = delivery?.assignments?.[order.id];
    if (order.status === "ready" && assignment) assignedRiders.set(order.id, assignment.riderId);
  }
  return { store, settings: config, orders, riders, assignedRiders, now, version };
}

/** Called with the store production lock and a complete active order snapshot. */
export function assignReadyOrder(state: DeliveryOrderingState, order: ProductionOrder, now: Date) {
  if (order.cart.mode !== "delivery" || order.status !== "ready" || state.delivery?.assignments?.[order.id]) return;
  const store = state.stores[order.storeId];
  if (!store.operationalSettings?.riders.length) return;
  const source = snapshot(state, store, now);
  const local = localTime(now.getTime(), store.timeZone);
  const shifts = source.settings.planning?.enabled ? serviceDay(source.settings, local.date)?.shifts ?? [] : null;
  source.riders = source.riders.filter(rider =>
    !state.delivery?.riders[rider.id]?.returningFrom && !rider.activeOrderIds.length &&
    (!shifts || shifts.some(shift => shift.riderId === rider.id && shift.from <= local.time && local.time < shift.until)));
  if (!source.riders.length) return;
  const { runs } = planOperationalBoard(source);
  const run = runs.find(candidate => candidate.orderIds.includes(order.id));
  if (!run || runs.find(candidate => candidate.riderId === run.riderId) !== run) return;
  assignRider(state, order, run.riderId, now);
}

export function rebalanceReady(state: DeliveryOrderingState, storeId: string, now: Date) {
  const ready = Object.values(state.orders).filter(order => order.storeId === storeId && (!order.settlement || order.submittedAt) &&
    order.cart.mode === "delivery" && order.status === "ready");
  const assignments = state.delivery?.assignments;
  const store = state.stores[storeId];
  const local = localTime(now.getTime(), store.timeZone);
  const settings = readSettings(store);
  const shifts = settings.planning?.enabled ? serviceDay(settings, local.date)?.shifts ?? [] : null;
  for (const order of ready) {
    const current = assignments?.[order.id];
    if (!current) continue;
    const owner = state.delivery?.riders?.[current.riderId];
    if (owner?.active && !owner.unavailable && owner.storeId === storeId &&
      (!shifts || shifts.some(shift => shift.riderId === owner.id && shift.from <= local.time && local.time < shift.until))) continue;
    delete assignments?.[order.id];
    order.revision++;
  }
  for (const order of ready) {
    if (state.delivery?.assignments?.[order.id]) continue;
    assignReadyOrder(state, order, now);
    if (state.delivery?.assignments?.[order.id]) order.revision++;
  }
}

function windowFor(slot: IndividualSlot, timeZone?: string) {
  return {
    slotId: slot.id, slotStartsAt: slot.startsAt,
    ...(slot.endsAt ? { slotEndsAt: slot.endsAt } : {}),
    ...(slot.timeZone ?? timeZone ? { slotTimeZone: slot.timeZone ?? timeZone } : {})
  };
}

function addAlternatives(source: PlanningSnapshot, rows: ReturnType<typeof planOperationalBoard>["orders"], slots: IndividualSlot[], roadTimes?: OperationalRoadTime) {
  const available = slots.filter(slot => slot.capacity > 0 && Date.parse(slot.startsAt) > source.now.getTime())
    .sort((left, right) => left.startsAt.localeCompare(right.startsAt) || left.id.localeCompare(right.id));
  const initiallyAtRisk = new Set(rows.filter(row => row.risk).map(row => row.order.id));
  let remaining = 20;
  for (const row of rows) {
    if (row.risk !== "late") continue;
    const committed = fulfillmentWindow(row.order);
    const candidates = available.filter(slot => (!slot.service || slot.service===row.order.cart.mode) && slot.startsAt > committed.slotStartsAt && slot.id !== committed.slotId
      && (row.order.cart.mode === "delivery" || !row.estimatedReadyAt || slot.startsAt >= row.estimatedReadyAt));
    for (const slot of candidates.slice(0, 5)) {
      if (remaining <= 0) return;
      remaining--;
      const orders = source.orders.map(entry => entry.order.id === row.order.id
        ? { ...entry, order: { ...entry.order, fulfillmentWindow: windowFor(slot, source.store.timeZone) } }
        : entry);
      const proposal = planOperationalBoard({ ...source, orders, roadTimes });
      const selected = proposal.orders.find(item => item.order.id === row.order.id);
      if (selected?.targetAt && !selected.risk && proposal.orders.every(item => !item.risk || initiallyAtRisk.has(item.order.id))) {
        row.suggestedSlotId = slot.id;
        break;
      }
    }
  }
}

function orderAt(state: OrderingState, storeId: string, orderId: string): ProductionOrder {
  const order = Object.hasOwn(state.orders, orderId) ? state.orders[orderId] : undefined;
  if (!order || order.storeId !== storeId || (order.settlement && !order.submittedAt)) throw new OrderingError("not_found", "Ordine non disponibile.");
  return order;
}

export function createOperationalBoardService(options: Options): OperationalBoardService {
  type Operation = Extract<OrderingSelection, { kind: "operational-board" }>["operation"];
  function select(actor: IndividualActor | null, storeId: string, operation: Operation, extra?: Pick<Extract<OrderingSelection, { kind: "operational-board" }>, "orderId" | "slotId">, key?: string): OrderingSelection {
    return {
      kind: "operational-board", operation, storeId, ...extra, actorId: actor?.id, actorEmail: actor?.email,
      ...(key ? { requests: [{ collection: "idempotency", key }] } : {})
    };
  }
  function storeFor(state: OrderingState, actor: IndividualActor | null, storeId: string) {
    options.authorize(state, actor, storeId);
    return state.stores[storeId];
  }
  async function plan(actor: IndividualActor | null, storeId: string) {
    const selection = select(actor, storeId, "read");
    function inputs(state: OrderingState) {
      const store = storeFor(state, actor, storeId);
      const now = options.now();
      return { source: snapshot(state, store, now), availableSlots: options.slots(state, store, now.getTime()) };
    }
    const initial = await options.read(inputs, selection);
    const roadTimes = await options.roadTimes?.(initial.source);
    const { source, availableSlots } = options.roadTimes ? await options.read(inputs, selection) : initial;
    return { source, availableSlots, roadTimes, ...planOperationalBoard({ ...source, roadTimes }) };
  }
  function loadFor(state: DeliveryOrderingState, storeId: string, actor: IndividualActor | null) {
    if (!actor) throw new OrderingError("unauthorized", "Accesso richiesto.");
    const rider = readRiders(state, storeId).find(item => item.email.toLowerCase() === actor.email.trim().toLowerCase());
    if (!rider) throw new OrderingError("forbidden", "Rider non abilitato.");
    const source = snapshot(state, state.stores[storeId], options.now());
    const own = source.orders.filter(({ order }) => state.delivery?.assignments?.[order.id]?.riderId === rider.id);
    const ready = own.filter(({ order }) => order.status === "ready");
    const orderIds = ready.map(({ order }) => order.id);
    const underway = own.some(({ order }) => order.status === "out_for_delivery");
    const availabilityVersion = rider.availabilityVersion ?? null;
    const version = digest([storeId, rider.id, availabilityVersion, underway, ready.map(({ order }) =>
      [order.id, order.revision, state.delivery?.assignments?.[order.id]?.assignedAt])]);
    const plan = planOperationalBoard(source);
    const run = plan.runs.find(item => item.riderId === rider.id && item.orderIds.some(id => orderIds.includes(id)));
    const wait = !!run && Date.parse(run.departureAt) > source.now.getTime() &&
      run.orderIds.every(id => plan.orders.find(row => row.order.id === id)?.risk !== "late") &&
      run.orderIds.some(id => !orderIds.includes(id)) &&
      !plan.orders.some(row => orderIds.includes(row.order.id) && row.risk === "late");
    return { rider, load: { storeName: source.store.name, storeId, riderId: rider.id, unavailable: !!rider.unavailable, availabilityVersion,
      returningFrom: rider.returningFrom ?? null, underway, version, orderIds, wait } };
  }

  return {
    async load(actor, storeId) {
      return options.read(state => loadFor(state, storeId, actor).load, select(actor, storeId, "read"));
    },
    async availability(actor, storeId, input) {
      const command = parse(z.strictObject({ riderId: identifier, expectedVersion: identifier.nullable(),
        change: z.enum(["available", "unavailable", "return"]), expectedTrip: identifier.nullable() }), input);
      await options.transact((state: DeliveryOrderingState) => {
        const rider = readRiders(state, storeId).find(item => item.id === command.riderId);
        if (!actor || !rider || actor.email.trim().toLowerCase() !== rider.email.toLowerCase()) storeFor(state, actor, storeId);
        if (!rider) throw new OrderingError("not_found", "Rider non trovato.");
        if ((rider.availabilityVersion ?? null) !== command.expectedVersion ||
          (rider.returningFrom ?? null) !== command.expectedTrip) conflict();
        if (command.change === "return") {
          if (!rider.returningFrom || Object.values(state.orders).some(order => order.storeId === storeId &&
            order.status === "out_for_delivery" && state.delivery?.assignments?.[order.id]?.riderId === rider.id)) conflict();
          delete rider.returningFrom;
          delete rider.estimatedReturnAt;
        } else rider.unavailable = command.change === "unavailable";
        rider.availabilityVersion = randomUUID();
        rebalanceReady(state, storeId, options.now());
      }, select(actor, storeId, "depart"));
    },
    async startLoad(actor, storeId, input) {
      const command = parse(z.strictObject({ requestId: identifier, expectedVersion: identifier,
        orderIds: z.array(identifier).min(1).max(100) }), input);
      const selected = new Set(command.orderIds);
      if (selected.size !== command.orderIds.length) invalid();
      const key = digest(["rider-load", actor?.id, storeId, command.requestId]);
      const hash = digest(command);
      await options.transact((state: DeliveryOrderingState) => {
        const { rider, load } = loadFor(state, storeId, actor);
        const receipt = state.idempotency[key];
        if (receipt) {
          if (receipt.hash !== hash) throw new OrderingError("idempotency_conflict", "La richiesta è già stata usata.");
          return;
        }
        if (load.version !== command.expectedVersion || load.underway || load.unavailable || load.returningFrom ||
          command.orderIds.some(id => !load.orderIds.includes(id) || state.delivery?.issues?.[id])) conflict();
        const now = options.now();
        const store = state.stores[storeId];
        const settings = readSettings(store);
        const at = localTime(now.getTime(), store.timeZone);
        if (settings.planning?.enabled && !serviceDay(settings, at.date)?.shifts.some(shift =>
          shift.riderId === rider.id && shift.from <= at.time && at.time < shift.until)) invalidTransition("Il rider è fuori turno.");
        rider.returningFrom = key;
        rider.availabilityVersion = randomUUID();
        for (const id of load.orderIds) {
          const order = orderAt(state, storeId, id);
          if (selected.has(id)) {
            order.status = "out_for_delivery";
            order.operationalSequence = { departureId: key, position: command.orderIds.indexOf(id) };
          } else delete state.delivery?.assignments[id];
          order.revision++;
        }
        rebalanceReady(state, storeId, now);
        state.idempotency[key] = { hash, orderId: command.orderIds[0] };
      }, select(actor, storeId, "depart", undefined, key));
    },
    async setup(actor, storeId) {
      const result: OperationalSetup = await options.read(state => ({
        ...setup(state, storeFor(state, actor, storeId)),
        ...(state.__context?.staffingOwner ? { canConfirmStaffing: true } : {})
      }), select(actor, storeId, "setup"));
      if(options.demand)result.demand=await options.demand.report(storeId).catch(()=>undefined);
      return result;
    },
    async confirmStaffing(actor, storeId, input) {
      const command = parse(staffConfirmation, input);
      return options.transact(state => {
        const store = storeFor(state, actor, storeId);
        if (!state.__context?.staffingOwner) throw new OrderingError("forbidden", "Solo il titolare può confermare i turni.");
        const current = setup(state, store);
        const { orderSchedule, settings } = current;
        if (!isDeepStrictEqual(settings, command.expected.settings) || !isDeepStrictEqual(orderSchedule, command.expected.orderSchedule))
          conflict("Orari o turni modificati. Verifica di nuovo la proposta.");
        const defaults = settings.planning?.staffing;
        if (!orderSchedule || !settings.planning?.enabled || !defaults || !settings.week) invalid();
        const today = Date.parse(localTime(options.now().getTime(), store.timeZone).date);
        const seen = new Set<string>();
        const exceptions = structuredClone(settings.exceptions ?? {});
        for (const { date, meal, riders } of command.changes) {
          const key = date + meal;
          const day = Date.parse(date);
          if (!Number.isFinite(day) || new Date(day).toISOString().slice(0,10) !== date || seen.has(key) ||
              day <= today || day > today + 7 * 86400000) invalid();
          seen.add(key);
          const index = (new Date(day).getUTCDay()+6)%7;
          const actual = effectivePlanningDay(settings.week[index], exceptions[date]);
          const slots = mealHours(orderSchedule, index, date, meal, defaults.split).delivery;
          if (!slots.length || actual.meals?.[meal]?.bands?.length ||
              actual.shifts.some(s => slots.some(slot => s.from < slot.until && s.until > slot.from))) invalid();
          const target = exceptions[date] ??= { ...emptyPlanningDay(), inheritWeek: true };
          target.meals ??= {};
          target.meals[meal] = { ...target.meals[meal], riders };
        }
        const patch = parse(patchSchema, { exceptions: { expected: settings.exceptions, value: exceptions } });
        store.operationalSettings = patched(current, patch);
        return { ...setup(state, store), canConfirmStaffing: true };
      }, select(actor, storeId, "settings"));
    },
    async saveSettings(actor, storeId, input) {
      const patch = parse(patchSchema, input);
      return options.transact(state => {
        const store = storeFor(state, actor, storeId);
        store.operationalSettings = patched(setup(state, store), patch);
          if(store.orderSchedule?.services && store.operationalSettings.planning?.enabled &&
              !store.operationalSettings.departments.some(dep=>dep.oven))
            invalid("Seleziona il reparto che usa i forni del Profilo.");
        rebalanceReady(state, storeId, options.now());
        return setup(state, store);
      }, select(actor, storeId, "settings"));
    },
    async board(actor, storeId) {
      const { source, orders, runs, availableSlots, roadTimes } = await plan(actor, storeId);
      addAlternatives(source, orders, availableSlots, roadTimes);
      for (const row of orders) {
        if (row.order.status !== "ready" || row.order.cart.mode !== "delivery") continue;
        const id = source.assignedRiders?.get(row.order.id);
        row.assignedRiderName = source.riders.find(rider => rider.id === id)?.name ?? (id ? "Rider assegnato" : null);
      }
      return { version: source.version, serverTime: source.now.toISOString(), timeZone: source.store.timeZone ?? "Europe/Rome", orders, runs };
    },
    async updateWork(actor, storeId, orderId, input) {
      const command = parse(workSchema, input);
      if (command.expected !== (command.action === "start" ? "pending" : "started")) invalid();
      return options.transact(state => {
        const store = storeFor(state, actor, storeId);
        const order = orderAt(state, storeId, orderId);
        const production = productionFor(order, store);
        if (production.routingToken !== command.routingToken) conflict();
        const work = production.work.find(item => item.id === command.workId);
        if (!work) conflict("La lavorazione non è più disponibile.");
        const receipt = `${command.action}:${command.requestId}`;
        if (work.requestIds.includes(receipt)) return operationalOrderView(order);
        if (production.work.some(item => item.requestIds.some(value => value.slice(value.indexOf(":") + 1) === command.requestId))) {
          throw new OrderingError("idempotency_conflict", "La richiesta è già stata usata per un’altra azione.");
        }
        if (!["accepted", "preparing"].includes(order.status) || work.state !== command.expected) conflict();
        if (command.action === "start") {
          if (order.additions?.some(item => !item.applied && (item.payment === "requires_action" || item.payment === "processing"))) {
            throw new OrderingError("payment_unresolved", "Il pagamento di un’aggiunta è in verifica.");
          }
          if (Object.values(state.orders).some(item => item.storeId === storeId && item.status === "preparing"
            && item.production?.work.some(other => other.state === "started" && other.capacityGroup === work.capacityGroup))) {
            conflict("La capacità di questo reparto è già impegnata.");
          }
          work.state = "started";
          work.startedAt = options.now().toISOString();
          const calendar=store.orderSchedule?.services;
          if(calendar && store.operationalSettings?.departments.some(d=>d.id===work.departmentId && d.oven)){
            const start=localTime(Date.parse(work.startedAt),store.timeZone);
            const cycles=ovenCycles(calendar,start.date).filter(c=>c.start>=start.time).reverse();
            let remaining=work.items.reduce((sum,item)=>sum+item.quantity,0);
            work.minutes=1440-start.time;
            for(const cycle of cycles){
              remaining-=cycle.size;
              if(remaining<=0){work.minutes=cycle.end-start.time;break;}
            }
          }
          order.status = "preparing";
          order.acceptanceDeadline = null;
        } else {
          work.state = "ready";
          work.readyAt = options.now().toISOString();
          if (production.work.every(item => item.state === "ready")) order.status = "ready";
        }
        work.requestIds.push(receipt);
        order.production = production;
        assignReadyOrder(state, order, options.now());
        order.revision++;
        return operationalOrderView(order);
      }, select(actor, storeId, "work", { orderId }));
    },
    async reschedule(actor, storeId, orderId, input) {
      const command = parse(rescheduleSchema, input);
      const key = digest(["operational-reschedule", storeId, command.requestId]);
      const requestHash = digest([orderId, command]);
      return options.transact(state => {
        const store = storeFor(state, actor, storeId);
        const order = orderAt(state, storeId, orderId);
        const receipt = state.idempotency[key];
        if (receipt) {
          if (receipt.hash !== requestHash) throw new OrderingError("idempotency_conflict", "La richiesta è già stata usata.");
          return operationalOrderView(order);
        }
        if (order.revision !== command.expectedRevision) conflict();
        if (!["accepted", "preparing", "ready"].includes(order.status)) invalidTransition("Non puoi riprogrammare questo ordine.");
        if (command.slotId !== fulfillmentWindow(order).slotId) {
          const instant = options.now().getTime();
          const slot = options.slots(state, store, instant).find(candidate => candidate.id === command.slotId);
          if (!slot || slot.capacity <= 0 || Date.parse(slot.startsAt) <= instant) throw new OrderingError("slot_unavailable", "La fascia selezionata non è disponibile.");
          if (order.additions?.some(item=>!item.applied && ["requires_action","processing"].includes(item.payment))) {
            throw new OrderingError("payment_unresolved", "Il pagamento di un’aggiunta è in verifica.");
          }
          if (store.operationalSettings?.planning?.enabled && planner(state,store,instant,order.id)(slot,order.cart,order.quote.lines)===undefined) {
            throw new OrderingError("slot_unavailable","La fascia non ha capacità per questa comanda.");
          }
          if(store.orderSchedule?.services && !store.operationalSettings?.planning?.enabled &&
            !manualFit(state,store,instant,order.id)(slot,order.cart.mode,order.quote.ovenUnits??ovenUnits(store,order.quote.lines)))
            throw new OrderingError("slot_unavailable","La fascia non ha capacità per questa comanda.");
          order.fulfillmentWindow = windowFor(slot, store.timeZone);
          const reservations = (state as OrderingState & { reservations?: Record<string, { slotId: string }> }).reservations;
          for (const reservationId of [order.id, ...(order.additions ?? []).map(addition => addition.id)]) {
            const reservation = reservations?.[reservationId];
            if (reservation) reservation.slotId = slot.id;
          }
          order.revision++;
        }
        state.idempotency[key] = { hash: requestHash, orderId };
        return operationalOrderView(order);
      }, select(actor, storeId, "reschedule", { orderId, slotId: command.slotId }, key));
    }
  };
}
