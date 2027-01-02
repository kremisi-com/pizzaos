"use client";

import { PrivacyLinks, useOrderDocuments } from "@/features/privacy";
import { PizzaLoading } from "@/features/loading";
import type { CustomerMembership, IndividualActor, IndividualSession, IndividualStore, LoyaltyWallet } from "@pizzaos/domain";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { FoodPreferenceEditor, useMenuPreferences } from "../features/menu";
import { createFoodPreferencesApi } from "./api/food-preferences-api";
import { createIndividualApi } from "./api/individual-api";
import { createPromotionsApi } from "./api/promotions-api";
import { createStorePromotionsApi } from "./api/store-promotions-api";
import { createCustomerPrivacyApi, createCustomerEngagementApi, createCustomerMembershipApi, createCustomerProfileApi } from "./api/customer-profile-api";
import { createOrderPushApi } from "./api/order-push-api";
import { createPhoneVerificationApi } from "./api/phone-verification-api";
import { PromotionWalletPanel } from "../features/promotions";
import { RIDER_SIMULATION_LABEL, setRiderSimulation, useRiderSimulation } from "../features/orders";
import { ProfilePrivacy, WithdrawalAccess, ProfileBilling, ProfileCommunications, ProfileCoupons, ProfileMemberships, ProfileMonthlyOffers, ProfileOrderPush, ProfilePersonal, SaveStatus, useProfileEditor } from "../features/customer-profile";
import { SignOutButton } from "../features/identity/components/sign-in-screen";
import { readSharedCartStoreId } from "./shared-cart-bootstrap";
import { usePilotUpdates } from "./use-pilot-updates";
import styles from "./food-profile.module.css";

function ProfileIcon({ name }: { name: string }) {
  const paths: Record<string, string> = {
    user: "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 22v-2a8 8 0 0 1 16 0v2",
    food: "M4 3v6a3 3 0 0 0 6 0V3M7 3v19M18 3c-3 3-4 7-3 10h4M19 3v19",
    gift: "M3 9h18v5H3zM5 14v8h14v-8M12 9v13M12 9C5 9 5 3 8 3c3 0 4 6 4 6Zm0 0c7 0 7-6 4-6-3 0-4 6-4 6Z",
    card: "M3 5h18v14H3zM3 10h18",
    bell: "M5 17h14l-2-4V9a5 5 0 0 0-10 0v4l-2 4ZM10 21h4M12 2v2",
    document: "M5 2h10l4 4v16H5zM14 2v5h5M8 11h8M8 15h8M8 19h5",
    lock: "M5 11h14v11H5zM8 11V7a4 4 0 0 1 8 0v4M12 15v3"
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
function ProfileSection({ id, title, description, children, open = false, icon }: { id: string; title: string; description?: string; children: ReactNode; open?: boolean; icon: string }) {
  return <details id={id} className={styles.section} open={open || undefined}>
    <summary><span className={styles.icon}><ProfileIcon name={icon} /></span><span><strong>{title}</strong>{description && <small>{description}</small>}</span><span className={styles.chevron} aria-hidden="true">⌄</span></summary>
    <div className={styles.content}>{children}</div>
  </details>;
}
function openSection(id: string) {
  const section = document.getElementById(id);
  if (section instanceof HTMLDetailsElement) { section.open = true; section.querySelector("summary")?.focus(); }
}
function AuthenticatedProfile({ actor, session }: { actor: IndividualActor; session: IndividualSession }) {
  const api = useMemo(() => createIndividualApi(), []);
  const documents = useOrderDocuments(session, api);
  const privacyApi = useMemo(() => createCustomerPrivacyApi(), []);
  const profileApi = useMemo(() => createCustomerProfileApi(), []);
  const foodApi = useMemo(() => createFoodPreferencesApi(), []);
  const promotionsApi = useMemo(() => createPromotionsApi(), []);
  const storePromotionsApi = useMemo(() => createStorePromotionsApi(), []);
  const engagementApi = useMemo(() => createCustomerEngagementApi(), []);
  const membershipApi = useMemo(() => createCustomerMembershipApi(), []);
  const pushApi = useMemo(() => createOrderPushApi(), []);
  const verificationApi = useMemo(() => createPhoneVerificationApi(), []);
  const [stores, setStores] = useState<IndividualStore[]>([]); const [storeId, setStoreId] = useState("");
  const [catalogRead, setCatalogRead] = useState(false);
  const [storeError, setStoreError] = useState(""); const [retry, setRetry] = useState(0);
  const [refreshVersion, setRefreshVersion] = useState(0); const [wallet, setWallet] = useState<LoyaltyWallet | null>(null);
  const [membership, setMembership] = useState<CustomerMembership | null>(null);
  const [communicationsPending, setCommunicationsPending] = useState(false);
  const [simulationError, setSimulationError] = useState(false);
  const riderSimulation = useRiderSimulation(actor.id);
  const { editor, state, registerPhoneVerification } = useProfileEditor(profileApi, refreshVersion);
  const preferences = useMenuPreferences(foodApi, actor.id);
  usePilotUpdates(storeId ? [{ kind: "customer", id: "self" }, { kind: "public-store", id: storeId }] : [], () => setRefreshVersion(version => version + 1));
  useEffect(() => {
    let active = true;
    void api.stores().then(value => {
      if (!active || !Array.isArray(value)) return;
      const requested = new URLSearchParams(window.location.search).get("sede") ?? readSharedCartStoreId();
      setStores(value); setStoreId(current => value.some(store => store.id === current) ? current : value.find(store => store.id === requested)?.id ?? value[0]?.id ?? ""); setStoreError("");
    }).catch(() => { if (active) setStoreError("Non è stato possibile caricare la pizzeria. Riprova."); })
      .finally(() => { if (active) setCatalogRead(true); });
    return () => { active = false; };
  }, [api, retry, refreshVersion]);
  useEffect(() => { const refresh = () => setRefreshVersion(version => version + 1); window.addEventListener("focus", refresh); return () => window.removeEventListener("focus", refresh); }, []);
  const selectedWallet = wallet?.storeId === storeId ? wallet : null;
  const selectedStore = stores.find(store => store.id === storeId);
  const storeName = selectedStore?.name;
  return <>
    <header className={styles.identity}><span className={styles.avatar} aria-hidden="true">{(state.value?.name ?? actor.name).slice(0, 1).toUpperCase()}</span><strong>{state.value?.name ?? actor.name}</strong></header>
    <SaveStatus state={state} retry={editor.retry} discard={editor.discardConflict} />
    {stores.length > 1 && <label className={styles.store}>Sede<select value={storeId} onChange={event => {
      if (communicationsPending && !window.confirm("Le preferenze della sede non sono ancora salvate. Cambiare sede e lasciare le modifiche locali?")) return;
      setStoreId(event.target.value); setMembership(null); setWallet(null); setCommunicationsPending(false);
    }}>{stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>}
    <PrivacyLinks storeId={selectedStore?.id} />
    {documents}
    {storeName && <p className={styles.storeName}>{storeName}</p>}
    {storeError && <><p role="alert">{storeError}</p><button type="button" onClick={() => setRetry(value => value + 1)}>Riprova caricamento pizzeria</button></>}
    {storeId && <div className={styles.summary}>
      <a href="#fedelta" onClick={() => openSection("fedelta")}><span>Saldo punti</span><strong>{selectedWallet?.balancePoints ?? "—"}</strong></a>
      <a href="#abbonamento" onClick={() => openSection("abbonamento")}><span>Abbonamento</span><strong>{membership?.status === "active" ? membership.plan.name : "—"}</strong></a>
    </div>}
    <ProfileSection id="dati-personali" title="Dati personali" description="Account e telefono" icon="user" open><ProfilePersonal editor={editor} state={state} verificationApi={verificationApi} registerPhoneVerification={registerPhoneVerification} /></ProfileSection>
    {foodApi && <ProfileSection id="preferenze-alimentari" title="Allergeni e preferenze" description="Le tue preferenze alimentari" icon="food"><FoodPreferenceEditor preferences={preferences} /></ProfileSection>}
    {storeId && <>
      <ProfileSection id="fedelta" title="Fedeltà e vantaggi" icon="gift" open>
        <PromotionWalletPanel key={`wallet:${storeId}`} api={promotionsApi} storeId={storeId} refreshVersion={refreshVersion} onWallet={setWallet} />
        <ProfileCoupons key={`coupons:${storeId}`} api={engagementApi} storeId={storeId} refreshVersion={refreshVersion} />
        {storePromotionsApi.awards && <ProfileMonthlyOffers key={`offers:${storeId}`} readAwards={storePromotionsApi.awards}
          storeId={storeId} timeZone={selectedStore?.timeZone} refreshVersion={refreshVersion} />}
      </ProfileSection>
    </>}
    {catalogRead && <ProfileSection id="abbonamento" title="Abbonamento" description="Card mensili, benefici, rinnovo e recesso" icon="card">
        {storeId && <ProfileMemberships key={storeId} api={membershipApi} storeId={storeId} actorId={actor.id} refreshVersion={refreshVersion}
          stripeAccount={selectedStore?.checkoutCard ?? undefined} acceptingCards={selectedStore?.acceptingCards}
          registrationPending={Boolean(documents && session?.documents?.registration)} onMembership={setMembership} />}
        <WithdrawalAccess api={membershipApi} actorId={actor.id} stores={stores} selectedId={storeId}
          refreshVersion={refreshVersion} purchaseId={membership?.status === "pending" ? undefined : membership?.id} />
      </ProfileSection>}
    {storeId && <>
      <ProfileSection id="comunicazioni" title="Notifiche e comunicazioni" icon="bell">
        <ProfileOrderPush key={`push:${storeId}`} api={pushApi} storeId={storeId} />
        <ProfileCommunications createMarketingPush={createOrderPushApi} customerId={actor.id} storeName={storeName} key={`marketing:${storeId}`} api={engagementApi} storeId={storeId} refreshVersion={refreshVersion} onPending={setCommunicationsPending} />
      </ProfileSection>
    </>}
    <ProfileSection id="fatturazione" title="Dati di fatturazione" description="I dati per i prossimi acquisti" icon="document"><ProfileBilling editor={editor} state={state} /></ProfileSection>
    <ProfileSection id="privacy" title="Privacy" description="Consulta, esporta o cancella i tuoi dati" icon="lock">
      <ProfilePrivacy key={storeId} api={privacyApi} customerId={actor.id} storeId={storeId} storeName={storeName}
        edit={() => openSection("dati-personali")} refresh={() => setRefreshVersion(version => version + 1)} />
    </ProfileSection>
    <ProfileSection id="accesso" title="Accesso e account" icon="lock" open><p>{actor.email}</p>
      {state.value?.accessMethods?.map(method => <p key={method}>{method === "google" ? "Google" : "Link via email"}</p>)}
      {process.env.NEXT_PUBLIC_PIZZAOS_PRODUCTION !== "1" && <label className={styles.switchRow}>
        <span>{RIDER_SIMULATION_LABEL}</span>
        <input type="checkbox" role="switch" checked={riderSimulation}
          onChange={event => setSimulationError(!setRiderSimulation(actor.id, event.currentTarget.checked))} />
      </label>}
      {simulationError && <p role="status">Salvataggio della preferenza non riuscito.</p>}
      <SignOutButton label="Effettua il log out" className={styles.logoutButton} /></ProfileSection>
  </>;
}
export function FoodProfileShell() {
  const api = useMemo(() => createIndividualApi(), []);
  const [session, setSession] = useState<IndividualSession | null>(null); const [error, setError] = useState(false); const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true; setError(false);
    void api.session().then(value => { if (active) setSession(value); }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [api, retry]);
  return <main className={styles.page}><a className={styles.back} href="/ordina#il-menu">← Torna al menu</a><h1>Profilo</h1>
    {error ? <><p role="alert">Non è stato possibile caricare il profilo.</p><button type="button" onClick={() => setRetry(value => value + 1)}>Riprova caricamento profilo</button></>
      : !session ? <PizzaLoading label="Caricamento del profilo…" />
      : !session.actor ? <a href="/accesso?ritorno=%2Fordina%2Fprofilo">Accedi per salvare le preferenze</a>
      : <AuthenticatedProfile key={session.actor.id} actor={session.actor} session={session} />}
  </main>;
}
