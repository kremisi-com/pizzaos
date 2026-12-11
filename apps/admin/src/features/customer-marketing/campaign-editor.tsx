"use client";

import type { CustomerCampaign, CustomerCampaignDelivery, CustomerCampaignInput, CustomerClassificationWorkspace, CustomerDirectoryEntry, CustomerMarketingApi, PromotionCoupon } from "@pizzaos/domain";
import { useEffect, useRef, useState } from "react";
import { useAdminToast } from "../notifications";
import { useCommercialDraft, failureMessage } from "./draft";
import { CommercialSaveStatus } from "./save-status";
import styles from "./customer-marketing.module.css";

const localDate = (iso: string | null) => iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "";
const statuses = { draft: "Bozza", scheduled: "Programmata", sending: "Invio in corso", completed: "Completata", cancelled: "Annullata" };
const deliveryStatuses = { eligible: "Idoneo", skipped: "Non idoneo", pending: "In attesa", sent: "Inviato", failed: "Non riuscito", uncertain: "Esito da verificare" };

export function CustomerCampaignEditor({ api, storeId, initial, customers, classification, coupons, onSaved }: {
  api: CustomerMarketingApi; storeId: string; initial: CustomerCampaign | null;
  customers: CustomerDirectoryEntry[]; coupons: PromotionCoupon[]; onSaved(value: CustomerCampaign): void;
  classification?: CustomerClassificationWorkspace;
}) {
  const [seed] = useState<CustomerCampaign>(() => initial ?? { id: "", revision: 0, title: "", body: "", customerIds: null, couponId: null, scheduledAt: null, status: "draft" });
  const identity = useRef(seed.id);
  const mounted = useRef(true);
  const toast = useAdminToast();
  const [preview, setPreview] = useState<{ revision: number; deliveries: CustomerCampaignDelivery[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [segment, setSegment] = useState("");
  const sendId = useRef("");
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const editor = useCommercialDraft<CustomerCampaign, CustomerCampaignInput>(initial ?? seed, {
    keys: ["title", "body", "customerIds", "couponId", "scheduledAt"],
    valid: value => Boolean(value.title.trim() && value.body.trim() && (value.customerIds === null || value.customerIds.length)),
    hasIdentity: value => Boolean(value.id),
    command: (baseline, draft, requestId) => ({ ...(baseline.id ? { id: baseline.id, revision: baseline.revision } : { requestId }),
      title: draft.title, body: draft.body, customerIds: draft.customerIds, couponId: draft.couponId, scheduledAt: draft.scheduledAt }),
    save: async input => { const saved = await api.saveCampaign(storeId, input); identity.current = saved.id; if (mounted.current) onSaved(saved); return saved; },
    load: async () => (await api.campaigns(storeId)).find(value => value.id === identity.current) ?? null
  });
  const value = editor.snapshot.draft;
  const matched = customers.filter(customer => {
    if (!segment) return true;
    const entry = classification?.customers[customer.id];
    return segment === "goldenlist" ? entry?.goldenlist === true : entry?.tagIds.includes(segment.slice(4));
  });
  const selectedIds = new Set(value.customerIds ?? []);
  const locked = value.status !== "draft";
  const clean = !editor.snapshot.hasUnsavedChanges && Boolean(value.id);
  async function inspect() {
    setBusy(true); setError("");
    try { const deliveries = await api.preview(storeId, value.id); if (mounted.current) setPreview({ revision: value.revision, deliveries }); }
    catch (failure) { if (mounted.current) { setError(failureMessage(failure)); toast(failureMessage(failure), "error"); } }
    finally { if (mounted.current) setBusy(false); }
  }
  async function send() {
    if (!preview || preview.revision !== value.revision || !clean || locked || busy) return;
    if (!window.confirm("Confermi l'invio della campagna ai destinatari dell'anteprima?")) return;
    setBusy(true); setError(""); const previousRequest = sendId.current; sendId.current ||= crypto.randomUUID();
    try {
      if (previousRequest) {
        const remote = (await api.campaigns(storeId)).find(campaign => campaign.id === value.id);
        if (remote && remote.status !== "draft") {
          if (mounted.current) { editor.controller.receiveRemote(remote); onSaved(remote); toast("Invio della campagna confermato.", "success"); }
          return;
        }
        if (!remote || remote.revision !== value.revision) throw new Error("La campagna è cambiata altrove. La richiesta non è stata riapplicata.");
      }
      const saved = await api.send(storeId, value.id, value.revision, sendId.current);
      if (!mounted.current) return;
      editor.controller.receiveRemote(saved); onSaved(saved);
      toast(saved.scheduledAt ? "Campagna programmata." : "Invio della campagna confermato.", "success");
    } catch (failure) { if (mounted.current) { setError(`${failureMessage(failure)} La richiesta resta disponibile per la verifica e il retry.`); toast(failureMessage(failure), "error"); } }
    finally { if (mounted.current) setBusy(false); }
  }
  async function reconcile() {
    setBusy(true); setError("");
    try {
      await api.reconcile(storeId, value.id);
      const [deliveries, campaigns] = await Promise.all([api.preview(storeId, value.id), api.campaigns(storeId)]);
      if (!mounted.current) return;
      const saved = campaigns.find(campaign => campaign.id === value.id);
      if (saved) { editor.controller.receiveRemote(saved); onSaved(saved); }
      setPreview({ revision: saved?.revision ?? value.revision, deliveries });
    } catch (failure) { if (mounted.current) { setError(failureMessage(failure)); toast(failureMessage(failure), "error"); } }
    finally { if (mounted.current) setBusy(false); }
  }
  return <section className={styles.card} aria-label="Editor campagna">
    <h3>{value.id ? value.title : "Nuova campagna"}</h3><p className={styles.small}>{statuses[value.status]}</p>
    <fieldset disabled={locked} onBlur={() => editor.flush()}>
      <label>Titolo campagna<input value={value.title} maxLength={120} required onChange={event => editor.change("title", event.target.value)} /></label>
      <label>Messaggio<textarea value={value.body} maxLength={2000} required onChange={event => editor.change("body", event.target.value)} /></label>
      <label>Destinatari<select aria-label="Destinatari" value={value.customerIds === null ? "all" : "selected"} onChange={event => editor.change("customerIds", event.target.value === "all" ? null : [], true)}>
        <option value="all">Tutti i clienti idonei</option><option value="selected">Seleziona clienti</option>
      </select></label>
      {value.customerIds !== null && <fieldset><legend>Clienti selezionati</legend>
        {classification && <><label>Filtra destinatari<select aria-label="Filtra destinatari" value={segment} onChange={event => setSegment(event.target.value)}>
          <option value="">Tutti</option><option value="goldenlist">Goldenlist</option>
          {classification.tags.map(tag => <option key={tag.id} value={`tag:${tag.id}`}>{tag.name}</option>)}
        </select></label>
          <button type="button" className={styles.secondary} disabled={!matched.some(customer => !selectedIds.has(customer.id))}
            onClick={() => editor.change("customerIds", [...new Set([...selectedIds, ...matched.map(customer => customer.id)])], true)}>Seleziona i risultati</button>
          <p className={styles.small}>{selectedIds.size} selezionati</p>
        </>}
        {matched.map(customer => <label className={styles.check} key={customer.id}>
        <input type="checkbox" checked={value.customerIds?.includes(customer.id) ?? false} onChange={event => editor.change("customerIds", event.target.checked ? [...value.customerIds ?? [], customer.id] : value.customerIds?.filter(id => id !== customer.id) ?? [], true)} />{customer.name} · {customer.email}
      </label>)}</fieldset>}
      <label>Coupon da assegnare<select aria-label="Coupon da assegnare" value={value.couponId ?? ""} onChange={event => editor.change("couponId", event.target.value || null, true)}>
        <option value="">Nessun coupon</option>{coupons.map(coupon => <option key={coupon.id} value={coupon.id}>{coupon.code}</option>)}
      </select></label>
      <label>Data e ora di invio<input type="datetime-local" value={localDate(value.scheduledAt)} onChange={event => editor.change("scheduledAt", event.target.value ? new Date(event.target.value).toISOString() : null)} /></label>
      <p className={styles.small}>Lascia la data vuota per inviare dopo la conferma. Email prima di push, in base alle preferenze del cliente.</p>
    </fieldset>
    <CommercialSaveStatus snapshot={editor.snapshot} controller={editor.controller} />
    <div className={styles.actions}><button type="button" className={styles.secondary} disabled={!clean || busy} onClick={() => void inspect()}>{locked ? "Aggiorna esiti" : "Anteprima destinatari"}</button>
      {!locked && <button type="button" disabled={!clean || busy || !preview || preview.revision !== value.revision} onClick={() => void send()}>{value.scheduledAt ? "Conferma programmazione" : "Conferma invio"}</button>}
      {locked && <button type="button" disabled={busy} onClick={() => void reconcile()}>Verifica consegne</button>}
    </div>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {preview && <div className={styles.table}><table><caption>Destinatari e canali</caption><thead><tr><th>Cliente</th><th>Canale</th><th>Stato</th></tr></thead><tbody>{preview.deliveries.map(delivery => <tr key={delivery.customerId}>
      <td>{customers.find(customer => customer.id === delivery.customerId)?.name ?? delivery.customerId}</td><td>{delivery.channel === "email" ? "Email" : delivery.channel === "push" ? "Push" : "—"}</td><td>{deliveryStatuses[delivery.status]}</td>
    </tr>)}</tbody></table></div>}
  </section>;
}
