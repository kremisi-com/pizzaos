"use client";

import type { IndividualOrder, IndividualStore } from "@pizzaos/domain";
import { useMemo, useState } from "react";
import { DeliveryAssignmentsPanel } from "../features/delivery-assignment-panel";
import { TipLedgerPanel } from "../features/delivery";
import { PilotAnalyticsPanel } from "../features/pilot-analytics";
import { PromotionAdminPanel } from "../features/promotions";
import { OperationalEmailPanel } from "../features/operational-emails";
import { createDeliveryAdminApi, createTipLedgerApi } from "./api/rider-delivery-api";
import { createPilotAnalyticsApi } from "./api/pilot-analytics-api";
import { createPromotionsApi } from "./api/promotions-api";
import { createOperationalEmailApi } from "./api/operational-email-api";
import { CustomerMarketingPanel } from "../features/customer-marketing";
import { createCustomerMarketingApi, createCustomerPlansAdminApi } from "./api/customer-marketing-api";
import { StorePromotionsPanel } from "../features/store-promotions";
import { createStorePromotionsAdminApi } from "./api/store-promotions-api";

import { createStoreStripeAdminApi } from "./api/store-stripe-api";
import { StoreStripePanel } from "../features/store-stripe";

export function PilotOperationalPanels({ tab, storeId, store, orders, refreshVersion, onChanged, riderHref, canManageStripe = false, stripeOnboardingReturn }: {
  tab: "delivery" | "analytics" | "marketing" | "integrations";
  storeId: string;
  store: IndividualStore | null;
  orders: IndividualOrder[] | null;
  refreshVersion: number;
  onChanged: () => void;
  riderHref?: string;
  canManageStripe?: boolean;
  stripeOnboardingReturn?: "return" | "refresh";
}) {
  const deliveryApi = useMemo(() => createDeliveryAdminApi(), []);
  const tipApi = useMemo(() => createTipLedgerApi(), []);
  const analyticsApi = useMemo(() => createPilotAnalyticsApi(), []);
  const promotionsApi = useMemo(() => createPromotionsApi(), []);
  const stripeApi = useMemo(() => createStoreStripeAdminApi(), []);
  const emailApi = useMemo(() => createOperationalEmailApi(), []);
  const customerMarketingApi = useMemo(() => createCustomerMarketingApi(), []);
  const customerPlansApi = useMemo(() => createCustomerPlansAdminApi(), []);
  const storePromotionsApi = useMemo(() => createStorePromotionsAdminApi(), []);
  const [marketingVersion, setMarketingVersion] = useState(0);

  if (tab === "integrations") return <>
    <StoreStripePanel key={storeId} api={stripeApi} storeId={storeId} canManage={canManageStripe} onboardingReturn={stripeOnboardingReturn} />
    <OperationalEmailPanel api={emailApi} storeId={storeId} refreshVersion={refreshVersion} />
  </>;
  if (tab === "analytics") return <PilotAnalyticsPanel storeId={storeId} api={analyticsApi} refreshVersion={refreshVersion} />;
  if (tab === "marketing") return store
    ? <><StorePromotionsPanel key={`offers:${storeId}`} storeId={storeId} storeName={store.name} palette={store.clientPalette} products={store.products} api={storePromotionsApi} refreshVersion={refreshVersion} />
      <PromotionAdminPanel key={`promotions:${storeId}`} storeId={storeId} products={store.products} api={promotionsApi} refreshVersion={refreshVersion}
      onChanged={() => { setMarketingVersion(value => value + 1); onChanged(); }} />
      <CustomerMarketingPanel key={`customers:${storeId}`} storeId={storeId} products={store.products} api={customerMarketingApi} plansApi={customerPlansApi} promotionsApi={promotionsApi} refreshVersion={refreshVersion + marketingVersion} /></>
    : <p role="status">Caricamento del catalogo promozioni…</p>;
  return <>
    {orders ? <DeliveryAssignmentsPanel storeId={storeId} orders={orders} api={deliveryApi} onChanged={onChanged} refreshVersion={refreshVersion} riderHref={riderHref} />
      : <p role="status">Caricamento degli ordini per le consegne…</p>}
    <TipLedgerPanel key={storeId} api={tipApi} storeId={storeId} timeZone={store?.timeZone} />
  </>;
}
