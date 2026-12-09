import type { GroupOrderingApi, GroupSnapshot, IndividualApi, IndividualOrder } from "@pizzaos/domain";
import { readCheckoutAttempt, writeIndividualDraft } from "../features/individual-ordering";

import { appendSharedCartLines, recoverSharedCartAppend } from "./shared-cart-bootstrap";

/** Recreate a composition only after ruling out an existing uncertain checkout. */
export async function reorderCustomerOrder(api: Pick<IndividualApi, "orders"> & Partial<Pick<IndividualApi, "catalog">>, storage: Pick<Storage, "getItem" | "setItem">, order: IndividualOrder, groups?: Pick<GroupOrderingApi, "context" | "read" | "transfer">, confirmGroup: (group: GroupSnapshot) => boolean = group => window.confirm(`Aggiungere i prodotti alle tue scelte del gruppo ${group.name}?`)): Promise<void> {
  if (readCheckoutAttempt(storage)) throw new Error("Recupera il tentativo esistente prima di riordinare.");
  const current = await api.orders();
  if (current.some(item => item.status === "pending_payment" && ["requires_action", "processing"].includes(item.payment)
    || item.additions?.some(addition => !addition.applied && ["requires_action", "processing"].includes(addition.payment)))) {
    throw new Error("Hai un pagamento da verificare. Recupera il tentativo esistente prima di riordinare.");
  }
  // Recheck after the asynchronous read, so another tab cannot replace an uncertain attempt.
  if (readCheckoutAttempt(storage)) throw new Error("Recupera il tentativo esistente prima di riordinare.");
  const lines = order.cart.lines.filter(line => !order.unavailableProductIds.includes(line.productId)).map(line => {
    const repeated = { ...line }; delete repeated.promotionActivationId; return repeated;
  });
  if (!lines.length) throw new Error("I prodotti di questo ordine non sono disponibili. Scegli dal menu.");
  if (groups) {
    if (await recoverSharedCartAppend(groups, order.storeId)) return;
    const context = await groups.context(order.storeId);
    if (context.conflicts?.length) throw new Error("Risolvi prima le partecipazioni ai gruppi esistenti.");
    const active = context.groups.find(group => group.id === context.activeId);
    if (active) {
      const group = await groups.read(active.id);
      const own = group.participants.find(person => person.id === group.participantId);
      if (!own || group.exitStatus || group.checkoutPending || ["submitted", "cancelled"].includes(group.status)
        || group.status === "closed" && group.role !== "host" || own.payment && ["paid", "processing", "requires_action", "refund_pending", "refund_failed"].includes(own.payment.status)) {
        throw new Error("Le tue scelte sono bloccate dal pagamento o dalla conferma del gruppo.");
      }
      if (!api.catalog) throw new Error("Ricarica il menu prima di riordinare nel gruppo.");
      const catalog = await api.catalog(order.storeId);
      const availableLines = lines.filter(line => catalog.products.some(product => product.id === line.productId && product.available && product.standaloneAvailable !== false));
      if (!availableLines.length) throw new Error("I prodotti di questo ordine non sono disponibili. Scegli dal menu.");
      if (!confirmGroup(group)) return;
      await appendSharedCartLines(groups, group, availableLines, `reorder:${order.id}`);
      return;
    }
  }
  writeIndividualDraft(storage, { ...order.cart, priceToken: undefined, slotId: null, flexibleSlotId: undefined, notes: order.notes, benefits: undefined, lines });
}
