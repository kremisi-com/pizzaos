"use client";

import { orderStorageKey } from "../features/individual-ordering";
import { createCustomerEngagementApi } from "./api/customer-profile-api";
import { ProfileCommunications } from "../features/customer-profile";
import type { GroupOrderingApi, IndividualApi, IndividualOrder } from "@pizzaos/domain";
import { useCallback, useMemo, useRef, useState } from "react";
import { Button } from "@pizzaos/ui";
import { OperationalOrdersScreen } from "../features/orders";
import { beginOrderModification, IndividualStripeFields, type ConfirmIndividualPayment } from "../features/individual-ordering";
import { createGroupOrderingApi } from "./api/group-ordering-api";
import { createOrderPushApi } from "./api/order-push-api";
import { createCustomerDeliveryTrackingApi, createCustomerTipApi, createIndividualApi } from "./api/individual-api";
import { useOptionalOrderingData } from "./ordering-data";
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
        || localStorage.getItem(orderStorageKey(`pizzaos.individual-addition-request.${current.id}`));
      window.location.assign(recovering ? "/ordina/checkout" : "/ordina/carrello");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Non è stato possibile aprire la modifica ordine."); }
    finally { inFlight.current = false; setBusy(false); }
  }
  const pending = order.additions?.some(item => !item.applied && ["requires_action", "processing"].includes(item.payment));
  return <div>{error && <p role="alert">{error}</p>}<Button variant="secondary" disabled={busy} onClick={() => void start()}>{pending ? "Recupera pagamento aggiunta" : "Aggiungi prodotti"}</Button></div>;
}

function ExistingOrderPayment({ api, order, onChanged }: { api: IndividualApi; order: IndividualOrder; onChanged: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const confirming = useRef(false);
  const confirm = useRef<ConfirmIndividualPayment | null>(null);
  const onReady = useCallback((callback: ConfirmIndividualPayment | null) => {
    confirm.current = callback;
    setReady(Boolean(callback));
  }, []);

  async function complete() {
    if (confirming.current || !confirm.current) return;
    confirming.current = true;
    setBusy(true);
    setError("");
    try {
      const current = await api.reconcile(order.id);
      if (current.clientSecret && confirm.current) {
        await confirm.current(current.clientSecret, ...(current.stripeAccount ? [{ stripeAccount: current.stripeAccount }] as const : []));
        await api.reconcile(order.id);
      }
      await onChanged();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Non è stato possibile verificare il pagamento.");
      await onChanged();
    } finally {
      confirming.current = false;
      setBusy(false);
    }
  }

  if (!open) return <Button variant="secondary" type="button" onClick={() => setOpen(true)}>Completa pagamento esistente</Button>;
  return <div>
    <IndividualStripeFields stripeAccount={order.stripeAccount} onReady={onReady} />
    {error && <p role="alert">{error}</p>}
    <Button type="button" disabled={busy || !ready} onClick={() => void complete()}>Riprendi pagamento esistente</Button>
  </div>;
}

export function CustomerOrdersShell({ followOnly = false }: { followOnly?: boolean }) {
  const data = useOptionalOrderingData();
  const api = useMemo(() => data && typeof document !== "undefined" && document.body.dataset.sandboxOperational === "1"
    ? { ...data.individual, session: data.readOrderSession } : createIndividualApi(), [data]);
  const engagement = useMemo(() => createCustomerEngagementApi(), []);
  const pushApi = useMemo(() => createOrderPushApi(), []);
  const trackingApi = useMemo(() => createCustomerDeliveryTrackingApi(), []);
  const tipApi = useMemo(() => createCustomerTipApi(), []);
  const groups = useMemo(() => createGroupOrderingApi(), []);
  const updates = useCustomerOrderUpdates();
  return <OperationalOrdersScreen api={api} pushApi={followOnly ? undefined : pushApi} trackingApi={trackingApi} tipApi={tipApi} {...updates}
    renderPreferences={followOnly ? undefined : (customerId, store) => <ProfileCommunications createMarketingPush={createOrderPushApi} key={JSON.stringify([customerId, store.id])}
      invitation customerId={customerId} api={engagement} storeId={store.id} storeName={store.name} refreshVersion={updates.refreshVersion} />}
    onReorder={followOnly ? undefined : order => reorderCustomerOrder(api, localStorage, order, groups)}
    renderPaymentRecovery={followOnly ? (order, onChanged) => <ExistingOrderPayment api={api} order={order} onChanged={onChanged} /> : undefined}
    renderAdditions={followOnly ? undefined : order => <CustomerOrderAdditions api={api} groups={groups} order={order} />} />;
}
