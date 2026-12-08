"use client";

import type { RestaurantBillingCard } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { lazy, Suspense, useState } from "react";
import type { RestaurantBillingApi } from "./billing-contract";
import { describeBillingCard } from "./presentation";
import styles from "./restaurant-onboarding.module.css";

const BillingCardSetup = lazy(() => import("./billing-card-setup"));

export function BillingCardEditor({ storeId, api, card, canChangeCard, onSaved, onChanged }: {
  storeId: string;
  api: Pick<RestaurantBillingApi, "billingProfile" | "startCardSetup" | "confirmCardSetup">;
  card: RestaurantBillingCard | null;
  canChangeCard: boolean;
  onSaved: (card: RestaurantBillingCard) => void;
  onChanged: () => void;
}) {
  const [change, setChange] = useState<{ expected: string | null } | null>(null);
  const [saved, setSaved] = useState(false);
  return <section className={styles.card}>
    <h3>Carta di rinnovo</h3>
    <p>{card ? describeBillingCard(card) : "Nessuna carta di rinnovo registrata."}</p>
    {saved && <p role="status">Carta di rinnovo aggiornata.</p>}
    {change ? <Suspense fallback={<p role="status">Caricamento…</p>}>
      <BillingCardSetup storeId={storeId} api={api} expected={change.expected} onChanged={onChanged} onSaved={confirmed => {
        onSaved(confirmed);
        setSaved(true);
        setChange(null);
      }} onCancel={() => setChange(null)} />
    </Suspense> : canChangeCard && <Button type="button" variant="secondary" onClick={() => {
      setSaved(false);
      setChange({ expected: card?.revision ?? null });
    }}>Cambia carta</Button>}
  </section>;
}
