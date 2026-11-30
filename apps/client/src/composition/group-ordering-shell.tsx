"use client";

import { useEffect, useMemo, useState } from "react";
import { PersistentGroupScreen } from "../features/group-order/components/persistent-group-screen";
import { createGroupOrderingApi } from "./api/group-ordering-api";
import { createIndividualApi } from "./api/individual-api";
import { createFoodPreferencesApi } from "./api/food-preferences-api";
import { createPromotionsApi } from "./api/promotions-api";
import type { GroupSnapshot } from "@pizzaos/domain";
import { openSharedCart, resetIndividualCart, SharedCartConflict, SharedCartTransferConfirmation } from "./shared-cart-bootstrap";
import styles from "../features/group-order/components/persistent-group-screen.module.css";

export function GroupOrderingShell({ groupId, storefront }: { groupId?: string; storefront?: boolean }) {
  const api = useMemo(() => createGroupOrderingApi(), []);
  const individualApi = useMemo(() => createIndividualApi(), []);
  const preferencesApi = useMemo(() => createFoodPreferencesApi(), []);
  const promotionsApi = useMemo(() => createPromotionsApi(), []);
  const [invitation, setInvitation] = useState<{ token?: string; group: GroupSnapshot } | null>(null);
  const [confirmation, setConfirmation] = useState<GroupSnapshot | null>(null);
  const [conflict, setConflict] = useState<GroupSnapshot | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const token = new URLSearchParams(window.location.hash.slice(1)).get("invito") ?? undefined;
    setError(""); setBusy(true);
    const management = Boolean(groupId && new URLSearchParams(window.location.search).get("gestione") === "1");
    const opening = management && groupId ? api.read(groupId, token) : openSharedCart(api, individualApi, groupId, token, confirmed);
    void opening.then(group => {
      if (!active) return;
      setConfirmation(null); setConflict(null); setInvitation({ token, group });
      window.history.replaceState(null, "", `/ordina/gruppo/${encodeURIComponent(group.id)}${management ? "?gestione=1" : ""}`);
    }).catch(failure => {
      if (!active) return;
      if (failure instanceof SharedCartTransferConfirmation) setConfirmation(failure.group);
      else if (failure instanceof SharedCartConflict) setConflict(failure.group);
      else setError(failure instanceof Error ? failure.message : "Non è stato possibile aprire il gruppo.");
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [api, individualApi, groupId, attempt, confirmed]);
  if (error) return <main className={styles.page}><div role="alert"><p>{error}</p><button type="button" disabled={busy} onClick={() => setAttempt(value => value + 1)}>Riprova</button></div></main>;
  if (conflict) return <main className={styles.page}>
    <h1>Hai già un gruppo</h1><p>Lascia o annulla il gruppo corrente prima di entrare in quello dell’invito.</p>
    <span className={styles.eyebrow}>Gruppo</span><h2>{conflict.name}</h2>
    <a className={styles.primaryLink} href={`/ordina/gruppo/${encodeURIComponent(conflict.id)}`}>Apri il gruppo</a>
    <a href="/ordina">Torna al menu</a>
  </main>;
  if (confirmation) return <main className={styles.page}>
    <span className={styles.eyebrow}>Gruppo</span><h1>{confirmation.name}</h1>
    <p>Le tue scelte verranno aggiunte al gruppo. Quantità, personalizzazioni e note saranno conservate.</p>
    <button type="button" disabled={busy} onClick={() => setConfirmed(true)}>Entra nel gruppo</button>
    <a className={styles.backLink} href="/ordina">Resta nel carrello</a>
    {confirmation.role !== "visitor" && <a className={styles.backLink} href={`/ordina/gruppo/${encodeURIComponent(confirmation.id)}?gestione=1`}>Gestisci il gruppo senza trasferire</a>}
  </main>;
  if (!invitation) return <p role="status">Caricamento del gruppo…</p>;
  return <PersistentGroupScreen api={api} individualApi={individualApi} promotionsApi={promotionsApi} preferencesApi={preferencesApi} groupId={invitation.group.id} initialGroup={invitation.group} inviteToken={invitation.token} storefront={storefront} onGroupEnded={group => resetIndividualCart(group.storeId)} />;
}
