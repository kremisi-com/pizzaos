"use client";

import type { CustomerPlan, CustomerPlanInput, CustomerPlansAdminApi, IndividualProduct } from "@pizzaos/domain";
import { useEffect, useRef, useState } from "react";
import { useAdminToast } from "../notifications";
import { useCommercialDraft, failureMessage, sameValue } from "./draft";
import { CommercialSaveStatus } from "./save-status";
import styles from "./customer-marketing.module.css";

const keys = ["name", "priceCents", "months", "recurring", "kind", "value", "productIds", "orderLimit"] as const;
export function CustomerPlanEditor({ api, storeId, initial, products, onSaved }: {
  api: CustomerPlansAdminApi; storeId: string; initial: CustomerPlan | null; products: IndividualProduct[]; onSaved(value: CustomerPlan): void;
}) {
  const [seed] = useState<CustomerPlan>(() => initial ?? { id: "", revision: 0, name: "", priceCents: 0, months: 0, recurring: false, kind: "percent", value: 0, productIds: [], orderLimit: null, published: false });
  const identity = useRef(seed.id); const mounted = useRef(true);
  const pendingPublication = useRef<CustomerPlan | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const toast = useAdminToast();
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const editor = useCommercialDraft<CustomerPlan, CustomerPlanInput>(initial ?? seed, {
    keys, hasIdentity: value => Boolean(value.id),
    valid: value => Boolean(value.name.trim() && value.priceCents > 0 && value.value > 0 && (value.kind !== "percent" || value.value <= 10000)
      && Number.isInteger(value.months) && value.months >= 1 && value.months <= 36 && (value.orderLimit === null || Number.isInteger(value.orderLimit) && value.orderLimit > 0)),
    command: (baseline, draft, requestId) => ({ ...(baseline.id ? { id: baseline.id, revision: baseline.revision } : { requestId }),
      name: draft.name, priceCents: draft.priceCents, months: draft.months, recurring: draft.recurring,
      kind: draft.kind, value: draft.value, productIds: draft.productIds, orderLimit: draft.orderLimit }),
    save: async input => { const saved = await api.savePlan(storeId, input); identity.current = saved.id; if (mounted.current) onSaved(saved); return saved; },
    load: async () => (await api.plans(storeId)).find(value => value.id === identity.current) ?? null
  });
  const value = editor.snapshot.draft;
  async function publish() {
    if (busy || editor.snapshot.hasUnsavedChanges || !value.id) return;
    if (!pendingPublication.current && !window.confirm("Pubblicare il piano con queste condizioni? Gli acquisti esistenti conservano le condizioni acquistate.")) return;
    const previous = pendingPublication.current; const command = previous ?? structuredClone(value);
    pendingPublication.current = command; setBusy(true); setError("");
    try {
      let saved: CustomerPlan | undefined;
      if (previous) {
        const remote = (await api.plans(storeId)).find(plan => plan.id === command.id);
        if (remote?.published && keys.every(key => sameValue(remote[key], command[key]))) saved = remote;
        else if (!remote || remote.revision !== command.revision) throw new Error("Il piano è cambiato altrove. La richiesta non è stata riapplicata.");
      }
      saved ??= await api.publish(storeId, command.id, command.revision);
      if (mounted.current) { editor.controller.receiveRemote(saved); onSaved(saved); pendingPublication.current = null; toast("Piano pubblicato.", "success"); }
    } catch (failure) { if (mounted.current) { setError(failureMessage(failure)); toast(failureMessage(failure), "error"); } }
    finally { if (mounted.current) setBusy(false); }
  }
  return <section className={styles.card} aria-label="Editor piano"><h3>{value.id ? value.name : "Nuovo piano"}</h3>
    <p className={styles.small}>{value.published ? "Pubblicato" : "Bozza"}. Le modifiche salvate diventano acquistabili soltanto dopo la pubblicazione.</p>
    <fieldset disabled={busy || Boolean(pendingPublication.current)} onBlur={() => editor.flush()}>
      <label>Nome piano<input value={value.name} maxLength={100} required onChange={event => editor.change("name", event.target.value)} /></label>
      <div className={styles.columns}><label>Prezzo piano (€)<input type="number" min="0.01" step="0.01" required value={value.priceCents ? value.priceCents / 100 : ""} onChange={event => editor.change("priceCents", Math.round(Number(event.target.value) * 100))} /></label>
        <label>Durata in mesi<input type="number" min={1} max={36} step={1} required value={value.months || ""} onChange={event => editor.change("months", Number(event.target.value))} /></label></div>
      <label>Formula<select aria-label="Formula" value={value.recurring ? "recurring" : "prepaid"} onChange={event => editor.change("recurring", event.target.value === "recurring", true)}><option value="prepaid">Card prepagata</option><option value="recurring">Abbonamento con rinnovo automatico</option></select></label>
      <div className={styles.columns}><label>Tipo di sconto<select aria-label="Tipo di sconto" value={value.kind} onChange={event => editor.change("kind", event.target.value === "fixed" ? "fixed" : "percent", true)}><option value="percent">Percentuale</option><option value="fixed">Importo fisso</option></select></label>
        <label>{value.kind === "percent" ? "Sconto piano (%)" : "Sconto piano (€)"}<input type="number" min="0.01" max={value.kind === "percent" ? 100 : 1000000} step="0.01" required value={value.value ? value.value / 100 : ""} onChange={event => editor.change("value", Math.round(Number(event.target.value) * 100))} /></label></div>
      <label>Ordini agevolati per periodo<input type="number" min={1} max={100000000} step={1} placeholder="Senza limite" value={value.orderLimit ?? ""} onChange={event => editor.change("orderLimit", event.target.value === "" ? null : Number(event.target.value))} /></label>
      <fieldset><legend>Prodotti ammessi</legend><p className={styles.small}>Nessuna selezione: tutti i prodotti. Consegna esclusa.</p>{products.map(product => <label className={styles.check} key={product.id}><input type="checkbox" checked={value.productIds.includes(product.id)} onChange={event => editor.change("productIds", event.target.checked ? [...value.productIds, product.id] : value.productIds.filter(id => id !== product.id), true)} />{product.name}</label>)}</fieldset>
    </fieldset>
    <CommercialSaveStatus snapshot={editor.snapshot} controller={editor.controller} />
    <button type="button" disabled={busy || editor.snapshot.hasUnsavedChanges || !value.id || value.published && !pendingPublication.current} onClick={() => void publish()}>{pendingPublication.current ? "Verifica pubblicazione" : "Pubblica piano"}</button>
    {error && <p role="alert" className={styles.error}>{error}</p>}
  </section>;
}
