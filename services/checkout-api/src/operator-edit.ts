import { fulfillmentWindow, type IndividualQuote, type OperatorOrderInput, type OperatorOrderPreview } from "@pizzaos/domain";
import { productionFor } from "./operational-board";
import type { OrderingState, ProductionOrder } from "./ordering-contract";
import { OrderingError } from "./ordering-error";
import { scopedAvailability } from "./ordering-scope";

export function checkEdit(order: ProductionOrder, input: OperatorOrderPreview) {
  if (order.storeId !== input.cart.storeId) throw new OrderingError("not_found", "Ordine non trovato.");
  if (order.revision !== input.edit?.expectedRevision)
    throw new OrderingError("revision_conflict", "La comanda è cambiata. Verifica le modifiche.");
  if (!["accepted", "preparing"].includes(order.status) || input.cart.mode !== order.cart.mode)
    throw new OrderingError("invalid_transition", "Ordine non modificabile.");
  if (!["cash_due", "paid"].includes(order.payment) ||
      order.additions?.some(item => !item.applied && ["processing", "requires_action"].includes(item.payment)))
    throw new OrderingError("payment_unresolved", "Attendi la verifica del pagamento.");
}

/** Re-evaluate the whole basket without reserving the original quantities twice. */
export function withoutOrder<T extends OrderingState>(state: T, order: ProductionOrder): T {
  const orders = { ...state.orders };
  delete orders[order.id];
  const draft = { ...state, orders };
  const current = scopedAvailability(state, order.storeId);
  if (!current || !state.__context) return draft;
  const slot = fulfillmentWindow(order).slotId;
  const reservedIngredients = { ...current.reservedIngredients };
  for (const [id, n] of Object.entries(current.ownReservations[order.id] ?? {}))
    reservedIngredients[id] = Math.max(0, (reservedIngredients[id] ?? 0) - n);
  return { ...draft, __context: { ...state.__context, availability: {
    ...current, reservedIngredients,
    slotOccupancy: { ...current.slotOccupancy, [slot]: Math.max(0, (current.slotOccupancy[slot] ?? 0) - 1) },
    planningOrders: current.planningOrders?.filter(item => item.id !== order.id)
  } } };
}

type Line = OperatorOrderPreview["cart"]["lines"][number];
function lineKey(line: Line) {
  return JSON.stringify({ ...line, quantity: 1 }, (_key, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a],[b]) => a.localeCompare(b))) : value);
}

/** Completed batches removed from the commercial basket still consume ingredients. */
export function extraProduction(order: ProductionOrder, next: OperatorOrderPreview["cart"]["lines"]) {
  const batches = new Set<string>();
  const completed = new Map<string, { line: typeof next[number]; quantity: number }>();
  const key = lineKey;
  const protectedSteps = new Map<string, number>();
  for (const version of [...(order.operatorEdits ?? []), { lines: order.cart.lines, production: order.production }]) {
    for (const work of version.production?.work ?? []) {
      const receipt = work.requestIds.find(value => value.startsWith("ready:"));
      if (!receipt || work.state !== "ready" || batches.has(receipt)) continue;
      batches.add(receipt);
      for (const item of work.items) {
        const [index, step] = item.id.slice(order.id.length + 1).split(":");
        const line = version.lines[Number(index)];
        if (!line) throw new OrderingError("inventory_changed", "Verifica le lavorazioni già concluse.");
        if (step !== undefined) {
          // A partial Menu may involve several departments. Do not release its ingredients without a per-step recipe.
          const id = key(line) + ":" + step;
          const original = "previous" in version ? version.previous : order.quote;
          const multiplier = original.lines[Number(index)]?.composition?.mealSteps?.[Number(step)]?.quantity ?? 1;
          const required = (protectedSteps.get(id) ?? 0) + item.quantity;
          protectedSteps.set(id, required);
          const retained = next.reduce((n, candidate) => n + (key(candidate) === key(line) ? candidate.quantity : 0), 0);
          if (retained * multiplier < required) throw new OrderingError("inventory_changed", "Verifica il Menu già in lavorazione.");
          continue;
        }
        const id = key(line);
        const entry = completed.get(id) ?? { line, quantity: 0 };
        entry.quantity += item.quantity;
        completed.set(id, entry);
      }
    }
  }
  for (const line of next) {
    const entry = completed.get(key(line));
    if (entry) entry.quantity -= line.quantity;
  }
  return [...completed.values()].filter(item => item.quantity > 0).map(({ line, quantity }) => ({ ...line, quantity }));
}

export function editImpact(order: ProductionOrder, quote: IndividualQuote) {
  const differenceCents = quote.totalCents - order.quote.totalCents;
  if (differenceCents && order.method === "card")
    throw new OrderingError("invalid_transition", "La variazione richiede un pagamento o rimborso online.");
  const started = (order.production?.work ?? []).filter(w => w.state !== "pending").map(w => w.departmentName);
  if (order.status === "preparing" && !started.length) started.push("Preparazione");
  return { differenceCents, started, settlementRequired: differenceCents !== 0 && order.method === "external" };
}

export function applyOperatorEdit(state: OrderingState, order: ProductionOrder, input: OperatorOrderInput,
  quote: IndividualQuote, actorId: string, at: string) {
  checkEdit(order, input);
  const impact = editImpact(order, quote);
  if (impact.started.length && input.confirmWork !== true)
    throw new OrderingError("invalid_transition", "Conferma le lavorazioni già avviate.");
  if (input.settledDifferenceCents !== (impact.settlementRequired ? impact.differenceCents : undefined))
    throw new OrderingError("invalid_input", "Verifica la differenza incassata o restituita.");
  if (input.channel !== (order.operator?.channel ?? "online"))
    throw new OrderingError("invalid_input", "Il canale di provenienza non è modificabile.");
  const previous = order.production;
  const linesChanged = order.cart.lines.length !== input.cart.lines.length || order.cart.lines.some((line, i) =>
    line.quantity !== input.cart.lines[i].quantity || lineKey(line) !== lineKey(input.cart.lines[i]));
  (order.operatorEdits ??= []).push({ actorId, at, previous: order.quote, lines: order.cart.lines, ...(previous ? { production: previous } : {}),
    differenceCents: impact.differenceCents, ...(input.settledDifferenceCents !== undefined ? { settledDifferenceCents: input.settledDifferenceCents } : {}),
    override: input.confirmOverride === true });
  const { editImpact: _preview, ...confirmed } = quote;
  void _preview;
  order.cart = input.cart;
  order.notes = input.cart.notes;
  order.quote = confirmed;
  delete order.fulfillmentWindow;
  if (!order.settlement && order.method === "cash") order.payment = quote.totalCents ? "cash_due" : "paid";
  if (previous && linesChanged) {
    delete order.production;
    const updated = productionFor({ ...order, status: "accepted" }, state.stores[order.storeId]);
    updated.work = updated.work.map(work => {
      const prior = previous.work.find(w => w.departmentId === work.departmentId);
      // Each completed batch has a durable confirmation receipt, even across many edits.
      const finished = new Map<string, typeof work>();
      const sources = new Map<string, Line[]>();
      function itemKey(item: typeof work.items[number], lines: Line[]) {
        const [index, step] = item.id.slice(order.id.length + 1).split(":");
        return lineKey(lines[Number(index)]) + ":" + step;
      }
      for (const edit of order.operatorEdits ?? []) {
        for (const item of edit.production?.work ?? []) {
          const receipt = item.requestIds.find(key => key.startsWith("ready:"));
          if (item.departmentId !== work.departmentId && item.state !== "pending" &&
              item.items.some(old => work.items.some(unit => unit.productId === old.productId &&
                itemKey(old, edit.lines) === itemKey(unit, input.cart.lines))))
            throw new OrderingError("revision_conflict", "Il reparto della lavorazione è cambiato.");
          if (item.departmentId === work.departmentId && item.state === "ready" && receipt && !finished.has(receipt)) {
            finished.set(receipt, item);
            sources.set(receipt, edit.lines);
          }
        }
      }
      const remaining = Array.from(finished.entries()).flatMap(([receipt,item]) => item.items.map(unit => ({ ...unit, variant: itemKey(unit, sources.get(receipt)!) })));
      const items = work.items.flatMap(item => {
        let quantity = item.quantity;
        for (const old of remaining) {
          if (item.productId !== old.productId || old.variant !== itemKey(item, input.cart.lines)) continue;
          const covered = Math.min(quantity, old.quantity);
          old.quantity -= covered;
          quantity -= covered;
        }
        return quantity ? [{ ...item, quantity }] : [];
      });
      if (!items.length) return Array.from(finished.values()).at(-1) ?? work;
      if (prior?.state === "started") return { ...work, items, state: prior.state,
        startedAt: prior.startedAt, requestIds: prior.requestIds };
      return { ...work, items };
    });
    order.production = updated;
    if (updated.work.length && updated.work.every(work => work.state === "ready")) order.status = "ready";
  }
  order.revision++;
}
