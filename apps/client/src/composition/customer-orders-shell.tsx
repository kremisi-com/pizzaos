"use client";

import type { GroupOrderingApi, IndividualApi, IndividualOrder } from "@pizzaos/domain";
import { useMemo, useRef, useState } from "react";
import { Button } from "@pizzaos/ui";
import { OperationalOrdersScreen } from "../features/orders";
import { beginOrderModification } from "../features/individual-ordering";
import { createGroupOrderingApi } from "./api/group-ordering-api";
import { createOrderPushApi } from "./api/order-push-api";
import { createCustomerDeliveryTrackingApi, createCustomerTipApi, createIndividualApi } from "./api/individual-api";
import { useCustomerOrderUpdates } from "./use-customer-order-updates";
import { reorderCustomerOrder } from "./reorder-customer-order";

function CustomerOrderAdditions({ api, groups, order }: { api: IndividualApi; groups: GroupOrderingApi; order: IndividualOrder }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  async function start() {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError("");
    try {
      const [session, orders, context] = await Promise.all([api.session(), api.orders(), groups.context(order.storeId)]);
      if (context.activeId || context.conflicts?.length) throw new Error("Concludi il flusso del gruppo prima di modificare l'ordine.");
      const current = orders.find(item => item.id === order.id && item.customerId === session.actor?.id);
      if (!current) throw new Error("Accedi con lo stesso account per modificare l'ordine.");
      if (orders.some(item => item.status === "pending_payment" && ["requires_action", "processing"].includes(item.payment)
        || item.id !== order.id && item.additions?.some(addition => !addition.applied && ["requires_action", "processing"].includes(addition.payment)))) {
        throw new Error("Recupera il pagamento esistente prima di modificare l'ordine.");
      }
      beginOrderModification(localStorage, current);
      const recovering = current.additions?.some(item => !item.applied && ["requires_action", "processing"].includes(item.payment))
        || localStorage.getItem(`pizzaos.individual-addition-request.${current.id}`);
      window.location.assign(recovering ? "/ordina/checkout" : "/ordina/carrello");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Non è stato possibile aprire la modifica ordine."); }
    finally { inFlight.current = false; setBusy(false); }
  }
  const pending = order.additions?.some(item => !item.applied && ["requires_action", "processing"].includes(item.payment));
  return <div>{error && <p role="alert">{error}</p>}<Button variant="secondary" disabled={busy} onClick={() => void start()}>{pending ? "Recupera pagamento aggiunta" : "Aggiungi prodotti"}</Button></div>;
}

export function CustomerOrdersShell() {
  const api = useMemo(() => createIndividualApi(), []);
  const pushApi = useMemo(() => createOrderPushApi(), []);
  const trackingApi = useMemo(() => createCustomerDeliveryTrackingApi(), []);
  const tipApi = useMemo(() => createCustomerTipApi(), []);
  const groups = useMemo(() => createGroupOrderingApi(), []);
  const updates = useCustomerOrderUpdates();
  return <OperationalOrdersScreen api={api} pushApi={pushApi} trackingApi={trackingApi} tipApi={tipApi} {...updates} onReorder={order => reorderCustomerOrder(api, localStorage, order, groups)}
    renderAdditions={order => <CustomerOrderAdditions api={api} groups={groups} order={order} />} />;
}
