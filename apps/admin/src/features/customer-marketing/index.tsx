"use client";

import type { CustomerBirthdayCampaign, CustomerCampaign, CustomerClassificationApi, CustomerClassificationWorkspace, CustomerDirectoryEntry, CustomerMarketingApi, CustomerMarketingAutomationConfiguration, CustomerMarketingAutomationDelivery, CustomerMembership, CustomerOfMonthConfiguration, CustomerOfMonthResult, CustomerPlan, CustomerPlansAdminApi, CustomerReviewRequestConfiguration, IndividualProduct, PromotionConfiguration, PromotionsApi, StorePromotion, StorePromotionsAdminApi } from "@pizzaos/domain";
import { useCallback, useEffect, useRef, useState } from "react";
import { useConfirmNavigation } from "../unsaved-changes";
import { CustomerBirthdayEditor } from "./birthday-editor";
import { CustomerCampaignEditor } from "./campaign-editor";
export { CustomersPanel } from "./customers-panel";
import { CustomerMembershipsPanel } from "./memberships-panel";
import { CustomerPlanEditor } from "./plan-editor";
import { CustomerReviewRequestEditor } from "./review-request-editor";
import { CustomerMarketingAutomationDeliveries, CustomerMarketingAutomationEditor } from "./automation-editor";
import { CustomerOfMonthEditor, CustomerOfMonthResults } from "./customer-of-month-editor";
import { failureMessage } from "./draft";
import styles from "./customer-marketing.module.css";

interface Resources {
  classification?: CustomerClassificationWorkspace;
  automation: CustomerMarketingAutomationConfiguration | null;
  automationDeliveries: CustomerMarketingAutomationDelivery[] | null;
  customerOfMonth: CustomerOfMonthConfiguration | null;
  customerOfMonthResults: CustomerOfMonthResult[] | null;
  offers: StorePromotion[] | null;
  reviewRequest: { storeId: string; value: CustomerReviewRequestConfiguration } | null;
  customers: CustomerDirectoryEntry[] | null; campaigns: CustomerCampaign[] | null;
  birthday: CustomerBirthdayCampaign | null; plans: CustomerPlan[] | null;
  memberships: (CustomerMembership & { customerId: string })[] | null; coupons: PromotionConfiguration | null;
}
const empty: Resources = { automation: null, automationDeliveries: null, customerOfMonth: null, customerOfMonthResults: null, offers: null, reviewRequest: null, customers: null, campaigns: null, birthday: null, plans: null, memberships: null, coupons: null };
const statusNames = { draft: "Bozza", scheduled: "Programmata", sending: "Invio in corso", completed: "Completata", cancelled: "Annullata" };
export { CustomerCampaignEditor } from "./campaign-editor";
export { CustomerPlanEditor } from "./plan-editor";
export { CustomerBirthdayEditor } from "./birthday-editor";
export { CustomerReviewRequestEditor } from "./review-request-editor";
export { CustomerMarketingAutomationEditor, CustomerMarketingAutomationDeliveries } from "./automation-editor";
export { CustomerOfMonthEditor, CustomerOfMonthResults } from "./customer-of-month-editor";

interface CustomerMarketingPanelProps {
  api: CustomerMarketingApi; plansApi: CustomerPlansAdminApi; promotionsApi: PromotionsApi;
  offersApi?: Pick<StorePromotionsAdminApi, "list">;
  classification?: CustomerClassificationApi;
  storeId: string; products: IndividualProduct[]; refreshVersion?: number;
  promotionCampaign?: { item: StorePromotion; requestId: string } | null;
}

/** Public app-local feature: composition injects all transports and the active store. */
export function CustomerMarketingPanel(props: CustomerMarketingPanelProps) {
  return <CustomerMarketingStorePanel key={props.storeId} {...props} />;
}

function CustomerMarketingStorePanel({ api, plansApi, promotionsApi, offersApi, classification, storeId, products, refreshVersion = 0, promotionCampaign }: CustomerMarketingPanelProps) {
  const [resources, setResources] = useState<Resources>(empty);
  const [errors, setErrors] = useState<string[]>([]);
  const [campaignId, setCampaignId] = useState<string | null>(null);
  useEffect(() => { if (promotionCampaign) setCampaignId(promotionCampaign.requestId); }, [promotionCampaign]);
  const [planId, setPlanId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const epoch = useRef(0); const mounted = useRef(true);
  const confirmNavigation = useConfirmNavigation();
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const reload = useCallback(async () => {
    const generation = ++epoch.current; setLoading(true);
    const results = await Promise.allSettled([
      api.customers(storeId), api.campaigns(storeId), api.birthday(storeId), plansApi.plans(storeId), plansApi.memberships(storeId), promotionsApi.configuration(storeId), api.reviewRequest(storeId), api.automation(storeId), api.automationDeliveries(storeId), classification?.classification(storeId),
      api.customerOfMonth?.(storeId), api.customerOfMonthResults?.(storeId), offersApi?.list(storeId)
    ] as const);
    if (!mounted.current || generation !== epoch.current) return;
    const [customers, campaigns, birthday, plans, memberships, coupons, reviewRequest, automation, automationDeliveries, classified, customerOfMonth, monthlyResults, offers] = results;
    setResources(current => ({
      automation: automation.status === "fulfilled" ? automation.value : current.automation,
      automationDeliveries: automationDeliveries.status === "fulfilled" ? automationDeliveries.value : current.automationDeliveries,
      customerOfMonth: customerOfMonth.status === "fulfilled" ? customerOfMonth.value ?? null : current.customerOfMonth,
      customerOfMonthResults: monthlyResults.status === "fulfilled" ? monthlyResults.value ?? null : current.customerOfMonthResults,
      offers: offers.status === "fulfilled" ? offers.value?.items ?? null : current.offers,
      reviewRequest: reviewRequest.status === "fulfilled" ? { storeId, value: reviewRequest.value } : current.reviewRequest,
      customers: customers.status === "fulfilled" ? customers.value : current.customers,
      campaigns: campaigns.status === "fulfilled" ? campaigns.value : current.campaigns,
      birthday: birthday.status === "fulfilled" ? birthday.value : current.birthday,
      plans: plans.status === "fulfilled" ? plans.value : current.plans,
      memberships: memberships.status === "fulfilled" ? memberships.value : current.memberships,
      coupons: coupons.status === "fulfilled" ? coupons.value : current.coupons,
      classification: classified.status === "fulfilled" ? classified.value : current.classification
    }));
    setErrors(results.flatMap(result => result.status === "rejected" ? [failureMessage(result.reason)] : []));
    setLoading(false);
  }, [api, plansApi, promotionsApi, offersApi, classification, storeId]);
  useEffect(() => { void reload(); }, [reload, refreshVersion]);
  useEffect(() => {
    const refresh = () => { void reload(); }; window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [reload]);
  const templates = resources.coupons?.coupons.filter(coupon => !coupon.customerIds?.length) ?? [];
  const customers = resources.customers ?? [];
  function savedCampaign(value: CustomerCampaign) {
    epoch.current++; setLoading(false);
    setResources(current => ({ ...current, campaigns: [...current.campaigns?.filter(campaign => campaign.id !== value.id) ?? [], value] }));
  }
  function savedPlan(value: CustomerPlan) {
    epoch.current++; setLoading(false);
    setResources(current => ({ ...current, plans: [...current.plans?.filter(plan => plan.id !== value.id) ?? [], value] }));
  }
  return <div>
    <div className={styles.actions}><button type="button" className={styles.secondary} disabled={loading} onClick={() => void reload()}>Aggiorna clienti e campagne</button>
      {loading && <span role="status">Caricamento clienti e vantaggi…</span>}</div>
    {errors.length > 0 && <div role="alert" className={styles.error}>{[...new Set(errors)].join(" ")} Le sezioni già disponibili restano utilizzabili.</div>}
    <section className={styles.panel} aria-label="Campagne promozionali"><header className={styles.header}><div><h2>Campagne promozionali</h2><p className={styles.small}>Bozze salvate automaticamente, anteprima e invio confermato.</p></div>
      <button type="button" disabled={!resources.campaigns || !resources.customers} onClick={() => { if (confirmNavigation()) setCampaignId("new"); }}>Nuova campagna</button></header>
      {resources.campaigns && <div className={styles.grid}><ul className={styles.list}>{resources.campaigns.map(campaign => <li key={campaign.id}><button type="button" className={styles.secondary} onClick={() => { if (confirmNavigation()) setCampaignId(campaign.id); }}>{campaign.title}</button><p className={styles.small}>{statusNames[campaign.status]}{campaign.scheduledAt && ` · ${new Date(campaign.scheduledAt).toLocaleString("it-IT")}`}</p></li>)}{!resources.campaigns.length && <li>Nessuna campagna salvata.</li>}</ul>
        {campaignId && <CustomerCampaignEditor key={campaignId} api={api} storeId={storeId} initial={resources.campaigns.find(campaign => campaign.id === campaignId) ?? null} customers={customers} classification={resources.classification} coupons={templates} onSaved={savedCampaign}
          promotion={promotionCampaign?.requestId === campaignId ? promotionCampaign.item : undefined} />}
      </div>}
      {resources.birthday && <CustomerBirthdayEditor api={api} storeId={storeId} initial={resources.birthday} coupons={templates} onSaved={value => {
        epoch.current++; setLoading(false); setResources(current => ({ ...current, birthday: value }));
      }} />}
      {resources.automation && <CustomerMarketingAutomationEditor api={api} storeId={storeId} initial={resources.automation} coupons={templates} products={products} onSaved={value => {
        epoch.current++; setLoading(false); setResources(current => ({ ...current, automation: value }));
      }} />}
      {resources.customerOfMonth && api.customerOfMonth && api.saveCustomerOfMonth && <CustomerOfMonthEditor
        api={{ customerOfMonth: api.customerOfMonth, saveCustomerOfMonth: api.saveCustomerOfMonth }} storeId={storeId}
        initial={resources.customerOfMonth} coupons={templates} offers={resources.offers ?? []} onSaved={value => {
          epoch.current++; setLoading(false); setResources(current => ({ ...current, customerOfMonth: value }));
        }} />}
      {resources.customerOfMonthResults && <CustomerOfMonthResults results={resources.customerOfMonthResults} customers={customers} />}
      {resources.reviewRequest?.storeId === storeId && <CustomerReviewRequestEditor api={api} storeId={storeId} initial={resources.reviewRequest.value} sendTime={resources.automation?.reviewSendTime} onSaved={value => {
        epoch.current++; setLoading(false); setResources(current => ({ ...current, reviewRequest: { storeId, value } }));
      }} />}
      {resources.automationDeliveries && <CustomerMarketingAutomationDeliveries deliveries={resources.automationDeliveries} customers={customers} />}
    </section>
    <section className={styles.panel} aria-label="Abbonamenti e card"><header className={styles.header}><div><h2>Abbonamenti e card</h2><p className={styles.small}>Offerte della sede e gestione dei periodi acquistati.</p></div>
      <button type="button" disabled={!resources.plans} onClick={() => { if (confirmNavigation()) setPlanId("new"); }}>Nuovo piano</button></header>
      {resources.plans && <div className={styles.grid}><ul className={styles.list}>{resources.plans.map(plan => <li key={plan.id}><button type="button" className={styles.secondary} onClick={() => { if (confirmNavigation()) setPlanId(plan.id); }}>{plan.name}</button><p className={styles.small}>{plan.published ? "Pubblicato" : "Bozza"} · {(plan.priceCents / 100).toLocaleString("it-IT", { style: "currency", currency: "EUR" })} · {plan.months} mesi</p></li>)}{!resources.plans.length && <li>Nessun piano configurato.</li>}</ul>
        {planId && <CustomerPlanEditor key={planId} api={plansApi} storeId={storeId} initial={resources.plans.find(plan => plan.id === planId) ?? null} products={products} onSaved={savedPlan} />}
      </div>}
      {resources.memberships && <CustomerMembershipsPanel refreshVersion={refreshVersion} api={plansApi} storeId={storeId} memberships={resources.memberships} customers={customers} onUpdated={value => {
        epoch.current++; setLoading(false); setResources(current => ({ ...current, memberships: current.memberships?.map(membership => membership.id === value.id ? value : membership) ?? null }));
      }} />}
    </section>
  </div>;
}
