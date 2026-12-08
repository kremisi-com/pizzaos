"use client";

import type { RestaurantBillingProfile, RestaurantBillingVat, RestaurantBillingVatChange } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { useEffect, useState } from "react";
import { useUnsavedChanges } from "../unsaved-changes";
import type { RestaurantBillingApi } from "./billing-contract";
import { useBillingAction } from "./use-billing-action";
import styles from "./restaurant-onboarding.module.css";

interface Editing { expected: RestaurantBillingVat | null; value: string }

function wasSaved(vatIds: RestaurantBillingVat[], change: RestaurantBillingVatChange) {
  return (!change.expected || !vatIds.some(vat => vat.id === change.expected?.id))
    && (change.value === null || vatIds.some(vat => vat.value === change.value));
}

export function BillingVatEditor({ storeId, api, profile, onConfirmed }: {
  storeId: string;
  api: Pick<RestaurantBillingApi, "billingProfile" | "saveBillingVat">;
  profile: RestaurantBillingProfile;
  onConfirmed: (vatIds: RestaurantBillingVat[]) => void;
}) {
  const [vatIds, setVatIds] = useState(profile.vatIds);
  const [pending, setPending] = useState(profile.pendingVat ?? null);
  const [editing, setEditing] = useState<Editing | null>(() => profile.pendingVat
    ? { expected: profile.pendingVat.expected, value: profile.pendingVat.value ?? "" } : null);
  const [saved, setSaved] = useState(false);
  const action = useBillingAction();
  useEffect(() => {
    if (editing || action.busy) return;
    setVatIds(profile.vatIds);
    if (profile.pendingVat) {
      setPending(profile.pendingVat);
      setEditing({ expected: profile.pendingVat.expected, value: profile.pendingVat.value ?? "" });
    }
  }, [profile, editing, action.busy]);
  useUnsavedChanges(pending !== null || action.busy || Boolean(editing && editing.value.trim() !== (editing.expected?.value ?? "")));

  function apply(change: RestaurantBillingVatChange, retry: boolean) {
    void action.run(async active => {
      setPending(change);
      setSaved(false);
      function complete(updated: RestaurantBillingVat[]) {
        onConfirmed(updated);
        setVatIds(updated);
        setPending(null);
        setEditing(null);
        setSaved(true);
      }
      if (retry) {
        const remote = await api.billingProfile(storeId);
        if (!active()) return;
        if (!remote.pendingVat && wasSaved(remote.vatIds, change)) return complete(remote.vatIds);
      }
      try {
        const updated = await api.saveBillingVat(storeId, change);
        if (active()) complete(updated);
      } catch (failure) {
        if (!active()) return;
        const remote = await api.billingProfile(storeId).catch(() => null);
        if (!active()) return;
        if (remote && remote.pendingVat?.requestId !== change.requestId) {
          if (!remote.pendingVat && wasSaved(remote.vatIds, change)) return complete(remote.vatIds);
          if (failure && typeof failure === "object" && "status" in failure && typeof failure.status === "number"
            && failure.status >= 400 && failure.status < 500) setPending(null);
          setVatIds(remote.vatIds);
        }
        throw failure;
      }
    });
  }

  return <section className={styles.vat}>
    <h3>Partita IVA</h3>
    {vatIds.length > 0 && <ul>
      {vatIds.map(vat => <li key={vat.id}>{vat.value} <Button type="button" variant="secondary" disabled={editing !== null || action.busy}
        onClick={() => { setSaved(false); setEditing({ expected: vat, value: vat.value }); }}>Modifica</Button></li>)}
    </ul>}
    {!editing && <Button type="button" variant="secondary" disabled={action.busy} onClick={() => {
      setSaved(false);
      setEditing({ expected: null, value: "" });
    }}>Aggiungi</Button>}
    {editing && <form className={styles.fields} onSubmit={event => {
      event.preventDefault();
      if (pending) return apply(pending, true);
      const value = editing.value.trim().toUpperCase() || null;
      if (value !== (editing.expected?.value ?? null)) apply({ requestId: crypto.randomUUID(), expected: editing.expected, value }, false);
    }}>
      <div className={styles.formGrid}><label>Partita IVA<input value={editing.value} maxLength={32}
        autoCapitalize="characters" spellCheck={false} disabled={pending !== null || action.busy}
        onChange={event => setEditing({ ...editing, value: event.target.value })} /></label></div>
      <div className={styles.actions}>
        <Button type="submit" disabled={action.busy || (!pending && editing.value.trim().toUpperCase() === (editing.expected?.value ?? ""))}>
          {pending ? "Verifica esito" : "Salva"}
        </Button>
        <Button type="button" variant="secondary" disabled={action.busy || pending !== null}
          onClick={() => setEditing(null)}>Annulla</Button>
      </div>
    </form>}
    {action.busy && <p role="status">Salvataggio in corso…</p>}
    {!action.busy && pending && <p role="status">Aggiornamento della partita IVA da verificare.</p>}
    {saved && <p role="status">Partita IVA aggiornata.</p>}
    {action.error && <p role="alert" className={styles.error}>{action.error}</p>}
  </section>;
}
