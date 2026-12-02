"use client";

import type { IndividualSession, IndividualStore } from "@pizzaos/domain";
import { useEffect, useMemo, useState } from "react";
import { FoodPreferenceEditor, useMenuPreferences } from "../features/menu";
import { Card } from "@pizzaos/ui";
import { createFoodPreferencesApi } from "./api/food-preferences-api";
import { createIndividualApi } from "./api/individual-api";
import { createCustomerContactApi } from "./api/customer-contact-api";
import { createPromotionsApi } from "./api/promotions-api";
import { useCustomerContact } from "../features/identity";
import { PromotionWalletPanel } from "../features/promotions";
import { readSharedCartStoreId } from "./shared-cart-bootstrap";
import { usePilotUpdates } from "./use-pilot-updates";
import styles from "./food-profile.module.css";
import { SignOutButton } from "../features/identity/components/sign-in-screen";

export function FoodProfileShell() {
  const api = useMemo(() => createIndividualApi(), []);
  const foodApi = useMemo(() => createFoodPreferencesApi(), []);
  const contactApi = useMemo(() => createCustomerContactApi(), []);
  const promotionsApi = useMemo(() => createPromotionsApi(), []);
  const [session, setSession] = useState<IndividualSession | null>(null);
  const [error, setError] = useState(false);
  const [stores, setStores] = useState<IndividualStore[]>([]);
  const [storeId, setStoreId] = useState("");
  const [storesError, setStoresError] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const contact = useCustomerContact(contactApi, session?.actor?.id);
  usePilotUpdates(session?.actor && storeId ? [{ kind: "customer", id: "self" }, { kind: "public-store", id: storeId }] : [],
    () => setRefreshVersion(version => version + 1));
  const preferences = useMenuPreferences(foodApi, session?.actor?.id);
  useEffect(() => {
    let alive = true;
    void api.session().then(value => { if (alive) setSession(value); })
      .catch(() => { if (alive) setError(true); });
    return () => { alive = false; };
  }, [api]);
  useEffect(() => {
    if (!session?.actor) return;
    let active = true;
    void api.stores().then(value => {
      if (!active || !Array.isArray(value)) return;
      const requested = new URLSearchParams(window.location.search).get("sede") ?? readSharedCartStoreId();
      setStores(value); setStoreId(value.find(store => store.id === requested)?.id ?? value[0]?.id ?? "");
    }).catch(() => { if (active) setStoresError(true); });
    const refresh = () => setRefreshVersion(version => version + 1);
    window.addEventListener("focus", refresh);
    return () => { active = false; window.removeEventListener("focus", refresh); };
  }, [api, session?.actor]);
  async function saveContact() {
    setSaving(true); setSaved(false);
    try { await contact.save(); setSaved(true); }
    catch { /* The contact editor exposes the recoverable error. */ }
    finally { setSaving(false); }
  }
  return <main className={styles.page}>
    <a href="/ordina#il-menu">Torna al menu</a>
    <h1>Profilo alimentare</h1>
    {error ? <p role="alert">Non è stato possibile caricare il profilo. Ricarica la pagina.</p>
      : !session ? <p role="status">Caricamento del profilo…</p>
      : !session.actor ? <a href="/accesso">Accedi per salvare le preferenze</a>
      : <>
        <section className={styles.contact} aria-label="Telefono per l'ordine">
          <form onSubmit={event => { event.preventDefault(); void saveContact(); }}>
            <label>Telefono per l&apos;ordine<input type="tel" autoComplete="tel" required maxLength={100} disabled={saving || contact.loading}
              value={contact.phone} onChange={event => { contact.setPhone(event.target.value); setSaved(false); }} /></label>
            <p>Viene precompilato al checkout per i prossimi ordini.</p>
            <button type="submit" disabled={saving || contact.loading || !contact.phone.trim()}>{saving ? "Salvataggio…" : "Salva telefono"}</button>
          </form>
          {contact.loading && <p role="status">Caricamento telefono…</p>}
          {contact.error && <p role="alert">{contact.error}</p>}
          {saved && <p role="status">Telefono salvato.</p>}
        </section>
        <Card title="Allergeni e preferenze"><FoodPreferenceEditor preferences={preferences} /></Card>
        {stores.length > 1 && <label className={styles.store}>Sede<select value={storeId} onChange={event => setStoreId(event.target.value)}>{stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>}
        {storesError && <p role="alert">Non è stato possibile caricare la fedeltà. Ricarica la pagina.</p>}
        {storeId && <PromotionWalletPanel api={promotionsApi} storeId={storeId} refreshVersion={refreshVersion} />}
      </>}
    {session?.actor && <div className={styles.logout}><SignOutButton label="Effettua il log out" className={styles.logoutButton} /></div>}
  </main>;
}
