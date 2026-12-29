"use client";

import type { IndividualOrder, IndividualStore, StorePromotion } from "@pizzaos/domain";
import { useMemo, useState, type ReactNode } from "react";
import { isOperationalSandbox } from "./sandbox-capabilities";
import { DeliveryAssignmentsPanel } from "../features/delivery-assignment-panel";
import { TipLedgerPanel } from "../features/delivery";
import { PilotAnalyticsPanel } from "../features/pilot-analytics";
import { PromotionAdminPanel } from "../features/promotions";
import { OperationalEmailPanel } from "../features/operational-emails";
import { createDeliveryAdminApi, createTipLedgerApi } from "./api/rider-delivery-api";
import { createPilotAnalyticsApi } from "./api/pilot-analytics-api";
import { createPromotionsApi } from "./api/promotions-api";
import { createOperationalEmailApi } from "./api/operational-email-api";
import { CustomerMarketingPanel, CustomersPanel } from "../features/customer-marketing";
import { createCustomerClassificationApi, createCustomerMarketingApi, createCustomerPlansAdminApi } from "./api/customer-marketing-api";
import { StorePromotionsPanel } from "../features/store-promotions";
import { createStorePromotionsAdminApi } from "./api/store-promotions-api";

export function PilotOperationalPanels({ tab, storeId, store, stores, orders, refreshVersion, onChanged, riderHref, stripePanel }: {
  tab: "delivery" | "analytics" | "marketing" | "customers" | "integrations";
  storeId: string;
  store: IndividualStore | null;
  stores?: readonly IndividualStore[];
  orders: IndividualOrder[] | null;
  refreshVersion: number;
  onChanged: () => void;
  riderHref?: string;
  stripePanel?: ReactNode;
}) {
  const sandbox = isOperationalSandbox();
  const deliveryApi = useMemo(() => {
    const api = createDeliveryAdminApi();
    return sandbox ? { ...api, availability: undefined } : api;
  }, [sandbox]);
  const tipApi = useMemo(() => createTipLedgerApi(), []);
  const analyticsApi = useMemo(() => createPilotAnalyticsApi(), []);
  const promotionsApi = useMemo(() => createPromotionsApi(), []);
  const emailApi = useMemo(() => createOperationalEmailApi(), []);
  const customerMarketingApi = useMemo(() => createCustomerMarketingApi(), []);
  const customerClassificationApi = useMemo(() => createCustomerClassificationApi(), []);
  const customerPlansApi = useMemo(() => createCustomerPlansAdminApi(), []);
  const storePromotionsApi = useMemo(() => createStorePromotionsAdminApi(), []);
  const [marketingVersion, setMarketingVersion] = useState(0);
  const [promotionCampaign, setPromotionCampaign] = useState<{ storeId: string; item: StorePromotion; requestId: string } | null>(null);

  if (tab === "integrations") return <>{stripePanel}<OperationalEmailPanel api={emailApi} storeId={storeId} refreshVersion={refreshVersion} /></>;
  if (tab === "analytics") return <PilotAnalyticsPanel storeId={storeId} api={analyticsApi} stores={stores} catalog={store} refreshVersion={refreshVersion} onPriceApplied={onChanged} />;
  if (tab === "customers") return <CustomersPanel key={storeId} api={customerMarketingApi} classification={customerClassificationApi}
    promotionsApi={promotionsApi} storeId={storeId} refreshVersion={refreshVersion} />;
  if (tab === "marketing") return store
    ? <><StorePromotionsPanel key={`offers:${storeId}`} storeId={storeId} storeName={store.name} palette={store.clientPalette} products={store.products} sections={store.menu?.sections} api={storePromotionsApi} refreshVersion={refreshVersion}
        onChanged={() => setMarketingVersion(value => value + 1)} onCampaign={item => setPromotionCampaign({ item, storeId, requestId: crypto.randomUUID() })} />
      <PromotionAdminPanel key={`promotions:${storeId}`} storeId={storeId} products={store.products} api={promotionsApi} refreshVersion={refreshVersion}
      onChanged={() => { setMarketingVersion(value => value + 1); onChanged(); }} />
      <CustomerMarketingPanel key={`marketing:${storeId}`} storeId={storeId} products={store.products} api={customerMarketingApi} classification={customerClassificationApi} plansApi={customerPlansApi} promotionsApi={promotionsApi} offersApi={storePromotionsApi} refreshVersion={refreshVersion + marketingVersion} promotionCampaign={promotionCampaign?.storeId === storeId ? promotionCampaign : null} /></>
    : <p role="status">Caricamento del catalogo promozioni…</p>;
  return <>
    {orders ? <DeliveryAssignmentsPanel storeId={storeId} orders={orders} api={deliveryApi} onChanged={onChanged} refreshVersion={refreshVersion} riderHref={riderHref} />
      : <p role="status">Caricamento degli ordini per le consegne…</p>}
    {!sandbox && <TipLedgerPanel key={storeId} api={tipApi} storeId={storeId} timeZone={store?.timeZone} />}
  </>;
}
