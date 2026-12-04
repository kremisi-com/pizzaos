"use client";

import type { CustomerDirectoryEntry, CustomerMarketingApi, PromotionCoupon } from "@pizzaos/domain";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAdminToast } from "../notifications";
import { useConfirmNavigation, useUnsavedChanges } from "../unsaved-changes";
import { failureMessage, useCommercialDraft } from "./draft";
import { CommercialSaveStatus } from "./save-status";
import styles from "./customer-marketing.module.css";

function BirthDateCorrection({ api, storeId, customer, onUpdated }: {
  api: CustomerMarketingApi; storeId: string; customer: CustomerDirectoryEntry; onUpdated(value: CustomerDirectoryEntry): void;
}) {
  const initial = useMemo(() => ({ revision: 0, birthDate: customer.birthDate }), [customer.birthDate]);
  const mounted = useRef(true); const toast = useAdminToast();
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const editor = useCommercialDraft(initial, {
    keys: ["birthDate"], hasIdentity: () => true,
    valid: value => value.birthDate === null || /^\d{4}-\d{2}-\d{2}$/.test(value.birthDate),
    command: (baseline, draft) => ({ expected: baseline.birthDate, value: draft.birthDate }),
    save: async change => {
      const saved = await api.correctBirthDate(storeId, customer.id, change);
      if (mounted.current) { onUpdated(saved); toast("Data di nascita corretta.", "success"); }
      return { revision: 0, birthDate: saved.birthDate };
    },
    load: async () => {
      const remote = (await api.customers(storeId)).find(value => value.id === customer.id);
      return remote ? { revision: 0, birthDate: remote.birthDate } : null;
    }
  });
  return <section><label>Data di nascita del cliente<input type="date" value={editor.snapshot.draft.birthDate ?? ""} onChange={event => editor.change("birthDate", event.target.value || null)} /></label>
    <button type="button" disabled={!editor.snapshot.hasUnsavedChanges || editor.snapshot.state === "saving" || editor.snapshot.state === "conflict" || editor.snapshot.state === "uncertain"} onClick={() => {
      if (window.confirm("Confermi la correzione della data di nascita? La modifica viene registrata sul profilo del cliente.")) editor.flush();
    }}>Conferma correzione</button>
    <CommercialSaveStatus snapshot={editor.snapshot} controller={editor.controller} />
  </section>;
}

export function CustomerDirectory({ api, storeId, customers, coupons, onUpdated }: {
  api: CustomerMarketingApi; storeId: string; customers: CustomerDirectoryEntry[]; coupons: PromotionCoupon[];
  onUpdated(value: CustomerDirectoryEntry): void;
}) {
  const [selectedId, setSelectedId] = useState("");
  const [couponId, setCouponId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pendingAssignment = useRef<{ customerId: string; couponId: string; requestId: string } | null>(null);
  const mounted = useRef(true); const toast = useAdminToast();
  const confirmNavigation = useConfirmNavigation();
  useUnsavedChanges(busy || Boolean(pendingAssignment.current));
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const selected = customers.find(customer => customer.id === selectedId);
  function choose(id: string) {
    if (!confirmNavigation()) return;
    setSelectedId(id); setError("");
  }
  async function assign() {
    if (!selected || !couponId || busy) return;
    setBusy(true); setError("");
    const previous = pendingAssignment.current;
    const command = previous ?? { customerId: selected.id, couponId, requestId: crypto.randomUUID() };
    pendingAssignment.current = command;
    try {
      if (previous) await api.customers(storeId);
      await api.assignCoupon(storeId, command.couponId, command.customerId, command.requestId);
      if (!mounted.current) return;
      pendingAssignment.current = null; toast("Coupon assegnato.", "success");
    } catch (failure) { if (mounted.current) { setError(failureMessage(failure)); toast(failureMessage(failure), "error"); } }
    finally { if (mounted.current) setBusy(false); }
  }
  return <section className={styles.panel} aria-label="Clienti della sede"><h2>Clienti della sede</h2>
    <p className={styles.small}>Clienti con ordini, piani acquistati o comunicazioni attive per questa sede.</p>
    {!customers.length ? <p>Nessun cliente collegato alla sede.</p> : <div className={styles.table}><table><thead><tr><th>Cliente</th><th>Contatti</th><th>Nascita</th><th>Comunicazioni</th><th>Azioni</th></tr></thead><tbody>
      {customers.map(customer => <tr key={customer.id}><td>{customer.name}</td><td>{customer.email}<br />{customer.phone || "—"}</td><td>{customer.birthDate ? new Intl.DateTimeFormat("it-IT", { timeZone: "UTC" }).format(new Date(`${customer.birthDate}T00:00:00Z`)) : "—"}</td><td>{[customer.communications.email && "Email", customer.communications.push && "Push"].filter(Boolean).join(", ") || "Disattivate"}</td><td><button type="button" className={styles.secondary} disabled={busy || Boolean(pendingAssignment.current)} onClick={() => choose(customer.id)}>Gestisci {customer.name}</button></td></tr>)}
    </tbody></table></div>}
    {selected && <div className={styles.card}><h3>{selected.name}</h3><div className={styles.columns}>
      <BirthDateCorrection key={selected.id} api={api} storeId={storeId} customer={selected} onUpdated={onUpdated} />
      <section><label>Coupon da assegnare al cliente<select aria-label="Coupon da assegnare al cliente" value={couponId} disabled={busy || Boolean(pendingAssignment.current)} onChange={event => setCouponId(event.target.value)}><option value="">Seleziona coupon</option>{coupons.map(coupon => <option key={coupon.id} value={coupon.id}>{coupon.code}</option>)}</select></label>
        <button type="button" disabled={busy || !couponId} onClick={() => void assign()}>{pendingAssignment.current ? "Verifica e riprova assegnazione" : "Assegna coupon"}</button></section>
    </div></div>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
  </section>;
}
