"use client";

import { PrivacyLinks } from "@/features/privacy";
import { PizzaLoading } from "@/features/loading";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PersistentGroupScreen } from "../features/group-order/components/persistent-group-screen";
import { useOrderingData } from "./ordering-data";
import { createCustomerContactApi } from "./api/customer-contact-api";
import { createFoodPreferencesApi } from "./api/food-preferences-api";
import { createOrderPushApi } from "./api/order-push-api";
import { createPromotionsApi } from "./api/promotions-api";
import { createStorePromotionsApi } from "./api/store-promotions-api";
import type { GroupSnapshot, UpdateScope } from "@pizzaos/domain";
import { openSharedCart, resetIndividualCart, SharedCartConflict, SharedCartTransferConfirmation } from "./shared-cart-bootstrap";
import styles from "../features/group-order/components/persistent-group-screen.module.css";
import { usePilotUpdates, updatesMessage } from "./use-pilot-updates";
import { TransferPriceChanges } from "../features/cart";

export function GroupOrderingShell({ groupId, storefront }: { groupId?: string; storefront?: boolean }) {
  const data = useOrderingData();
  const api = data.groups;
  const epoch = data.getSessionEpoch();
  const openingEpoch = useRef(epoch);
  const openedGroupId = useRef<string | null>(null);
  const [invitationEpoch, setInvitationEpoch] = useState(epoch);
  const pushApi = useMemo(() => createOrderPushApi(), []);
  const individualApi = data.individual;
  const contactApi = useMemo(() => createCustomerContactApi(), []);
  const preferencesApi = useMemo(() => createFoodPreferencesApi(), []);
  const promotionsApi = useMemo(() => createPromotionsApi(), []);
  const storePromotionsApi = useMemo(() => createStorePromotionsApi(), []);
  const [invitation, setInvitation] = useState<{ token?: string; group: GroupSnapshot } | null>(null);
  const [confirmation, setConfirmation] = useState<SharedCartTransferConfirmation | null>(null);
  const [conflict, setConflict] = useState<GroupSnapshot | null>(null);
  const [confirmed, setConfirmed] = useState<SharedCartTransferConfirmation | false>(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [currentGroup, setCurrentGroup] = useState<GroupSnapshot | null>(null);
  const snapshotChanged = useCallback((group: GroupSnapshot) => setCurrentGroup(previous => previous?.id === group.id && previous.storeId === group.storeId
    && previous.participantId === group.participantId && previous.revision === group.revision
    && previous.role === group.role && previous.status === group.status ? previous : group), []);
  const group = invitationEpoch === epoch ? currentGroup ?? invitation?.group : undefined;
  const scopes: UpdateScope[] = group ? [{ kind: "customer", id: "self" }] : [];
  if (group) {
    scopes.push({ kind: "public-store", id: group.storeId });
    if (group.role !== "visitor") scopes.push({ kind: "group", id: group.id });
  }
  const updateState = usePilotUpdates(scopes, signals => { data.invalidate(signals); setRefreshVersion(value => value + 1); });
  useEffect(() => {
    let active = true;
    const token = new URLSearchParams(window.location.hash.slice(1)).get("invito") ?? undefined;
    setError(""); setBusy(true);
    const returned = window.location.hash.startsWith("#ritorno-satispay=") ? window.location.hash : "";
    const management = Boolean(groupId && (returned || new URLSearchParams(window.location.search).get("gestione") === "1"));
    const changedIdentity = openingEpoch.current !== epoch;
    openingEpoch.current = epoch;
    if (changedIdentity) setCurrentGroup(null);
    // Identity reconciliation never silently repeats a create/join/transfer command.
    const identityGroupId = openedGroupId.current ?? groupId;
    const opening = changedIdentity ? identityGroupId ? api.read(identityGroupId, token) : Promise.reject(new Error("Non è stato possibile aprire il gruppo."))
      : management && groupId ? api.read(groupId, token) : openSharedCart(api, individualApi, groupId, token, confirmed);
    void opening.then(group => {
      if (!active) return;
      openedGroupId.current = group.id; setInvitationEpoch(epoch);
      setConfirmation(null); setConflict(null); setInvitation({ token, group });
      window.history.replaceState(null, "", `/ordina/gruppo/${encodeURIComponent(group.id)}${management ? "?gestione=1" : ""}${returned}`);
    }).catch(failure => {
      if (!active) return;
      if (failure instanceof SharedCartTransferConfirmation) setConfirmation(failure);
      else if (failure instanceof SharedCartConflict) setConflict(failure.group);
      else setError(failure instanceof Error ? failure.message : "Non è stato possibile aprire il gruppo.");
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [api, individualApi, groupId, attempt, confirmed, epoch]);
  if (error) return <main className={styles.page}><div role="alert"><p>{error}</p><button type="button" disabled={busy} onClick={() => setAttempt(value => value + 1)}>Riprova</button></div></main>;
  if (invitationEpoch !== epoch) return <PizzaLoading label="Caricamento del gruppo…" />;
  if (conflict) return <main className={styles.page}>
    <h1>Hai già un gruppo</h1><p>Lascia o annulla il gruppo corrente prima di entrare in quello dell’invito.</p>
    <span className={styles.eyebrow}>Gruppo</span><h2>{conflict.name}</h2>
    <a className={styles.primaryLink} href={`/ordina/gruppo/${encodeURIComponent(conflict.id)}`}>Apri il gruppo</a>
    <a href="/ordina">Torna al menu</a>
  </main>;
  if (confirmation) return <main className={styles.page}>
    <span className={styles.eyebrow}>Gruppo</span><h1>{confirmation.group.name}</h1>
    <p>Le tue scelte verranno aggiunte al gruppo. Quantità, personalizzazioni e note saranno conservate.</p>
    <PrivacyLinks storeId={confirmation.group.storeId} />
    {confirmation.review && <TransferPriceChanges prices={confirmation.review.prices} />}
    <button type="button" disabled={busy || confirmation.review?.prices.some(price => price.after === null)} onClick={() => setConfirmed(confirmation)}>Entra nel gruppo</button>
    <a className={styles.backLink} href="/ordina">Resta nel carrello</a>
    {confirmation.group.role !== "visitor" && <a className={styles.backLink} href={`/ordina/gruppo/${encodeURIComponent(confirmation.group.id)}?gestione=1`}>Gestisci il gruppo senza trasferire</a>}
  </main>;
  if (!invitation || invitationEpoch !== epoch) return <PizzaLoading label="Caricamento del gruppo…" />;
  return <PersistentGroupScreen key={data.getSessionEpoch()} initialCatalog={data.peekCatalog(invitation.group.storeId)} initialSession={data.peekSession()} api={api} individualApi={individualApi} contactApi={contactApi} promotionsApi={promotionsApi} storePromotionsApi={storePromotionsApi} preferencesApi={preferencesApi} pushApi={pushApi} groupId={invitation.group.id} initialGroup={invitation.group} inviteToken={invitation.token}
    refreshVersion={refreshVersion} connection={updatesMessage(updateState)} onSnapshot={snapshotChanged}
    storefront={storefront} onGroupEnded={group => resetIndividualCart(group.storeId)} />;
}
