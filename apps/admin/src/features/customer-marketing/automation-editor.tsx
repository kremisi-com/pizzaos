"use client";

import type { CustomerMarketingApi, CustomerMarketingAutomationConfiguration, CustomerMarketingAutomationDelivery, CustomerMarketingAutomationMutation, IndividualProduct, PromotionCoupon } from "@pizzaos/domain";
import { useEffect, useRef } from "react";
import { useAutosaveController } from "../autosave";
import { useUnsavedChanges } from "../unsaved-changes";
import { CommercialSaveStatus } from "./save-status";
import styles from "./customer-marketing.module.css";

const keys = ["inactivityEnabled", "inactivityDays", "inactivityCouponId", "inactivityTitle", "inactivityBody", "inactivityValidityDays", "inactivitySendTime", "reviewCouponEnabled", "reviewCouponId", "reviewValidityDays", "reviewSendTime", "birthdaySendTime"] as const;
const same = (left: CustomerMarketingAutomationConfiguration, right: CustomerMarketingAutomationConfiguration) => keys.every(key => Object.is(left[key], right[key]));
const timeValid = (time: string) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);
const daysValid = (days: number) => Number.isSafeInteger(days) && days > 0;
const conflict = () => Object.assign(new Error("Il campo è cambiato altrove. La bozza è conservata."), { code: "revision_conflict" });
function valid(value: CustomerMarketingAutomationConfiguration) {
  return [30, 60, 90].includes(value.inactivityDays) && daysValid(value.inactivityValidityDays) && daysValid(value.reviewValidityDays)
    && [value.inactivitySendTime, value.reviewSendTime, value.birthdaySendTime].every(timeValid)
    && value.inactivityTitle.length <= 120 && value.inactivityBody.length <= 2000
    && (!value.inactivityEnabled || Boolean(value.inactivityCouponId && value.inactivityTitle.trim() && value.inactivityBody.trim()))
    && (!value.reviewCouponEnabled || Boolean(value.reviewCouponId));
}
const money = (cents: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(cents / 100);
function benefit(coupon: PromotionCoupon) {
  return coupon.kind === "percent" ? `${new Intl.NumberFormat("it-IT").format(coupon.value / 100)}% di sconto` : `${money(coupon.value)} di sconto`;
}

function CouponPreview({ coupon, days, products }: { coupon: PromotionCoupon | undefined; days: number; products: IndividualProduct[] }) {
  if (!coupon) return <p className={styles.small}>Seleziona un coupon per visualizzare il beneficio.</p>;
  const productNames = coupon.productIds.map(id => products.find(product => product.id === id)?.name ?? id);
  return <div className={styles.small}>
    <p><strong>{benefit(coupon)}</strong> · {daysValid(days) ? `${days} giorni dall’assegnazione` : "Durata da completare"} · Un utilizzo personale.</p>
    <p>Ordine minimo: {money(coupon.minimumCents)}. Prodotti: {productNames.length ? productNames.join(", ") : "tutti i prodotti ammessi dal coupon"}.</p>
    <p>Il messaggio includerà il codice personale e la scadenza effettiva. Le condizioni vengono confermate all’assegnazione; il coupon modello deve essere attivo e valido.</p>
  </div>;
}

/** Per-field preconditions remain unchanged through conflicts and uncertain responses. */
export function CustomerMarketingAutomationEditor({ api, storeId, initial, coupons, products, onSaved }: {
  api: Pick<CustomerMarketingApi, "automation" | "saveAutomation">; storeId: string;
  initial: CustomerMarketingAutomationConfiguration; coupons: PromotionCoupon[]; products: IndividualProduct[];
  onSaved(value: CustomerMarketingAutomationConfiguration): void;
}) {
  const active = useRef(true);
  const draft = useRef(initial);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const editor = useAutosaveController<CustomerMarketingAutomationConfiguration, CustomerMarketingAutomationMutation>(initial, {
    same,
    changes: (baseline, value) => {
      let input: CustomerMarketingAutomationMutation = {};
      for (const key of keys) if (!Object.is(baseline[key], value[key])) input = { ...input, [key]: { expected: baseline[key], value: value[key] } };
      return Object.keys(input).length ? input : null;
    },
    canSave: () => valid(draft.current),
    save: async input => {
      const saved = await api.saveAutomation(storeId, input);
      if (active.current) onSaved(saved);
      return saved;
    },
    classify: error => {
      const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
      return code === "revision_conflict" ? "conflict" : ["invalid_input", "forbidden", "unauthorized", "not_found"].includes(code) ? "failed" : "uncertain";
    },
    rebase: (local, submitted, confirmed) => {
      let merged = { ...confirmed };
      for (const key of keys) if (!Object.is(local[key], submitted[key])) {
        if (!Object.is(confirmed[key], submitted[key])) throw conflict();
        merged = { ...merged, [key]: local[key] };
      }
      return merged;
    },
    reconcile: async (_baseline, _submitted, input) => {
      const remote = await api.automation(storeId);
      if (!active.current) throw new Error("L’editor è stato chiuso.");
      if (keys.every(key => !input[key] || Object.is(remote[key], input[key]?.value))) return { kind: "confirmed", value: remote };
      return keys.every(key => !input[key] || Object.is(remote[key], input[key]?.expected))
        ? { kind: "unapplied" } : { kind: "conflict", error: conflict() };
    }
  });
  draft.current = editor.snapshot.draft;
  useUnsavedChanges(editor.snapshot.hasUnsavedChanges);
  useEffect(() => { editor.controller.receiveRemote(initial); }, [initial, editor.controller]);
  function change<K extends keyof CustomerMarketingAutomationConfiguration>(key: K, value: CustomerMarketingAutomationConfiguration[K], immediate = false) {
    const next = { ...editor.controller.getSnapshot().draft, [key]: value }; draft.current = next;
    if (immediate) editor.controller.enqueue(next); else editor.controller.setDraft(next);
  }
  const flush = () => editor.controller.enqueue(editor.controller.getSnapshot().draft);
  const value = editor.snapshot.draft;
  const templates = coupons.filter(coupon => !coupon.customerIds?.length);
  const inactivityCoupon = templates.find(coupon => coupon.id === value.inactivityCouponId);
  const reviewCoupon = templates.find(coupon => coupon.id === value.reviewCouponId);
  const couponOptions = templates.map(coupon => <option key={coupon.id} value={coupon.id}>{coupon.code}{coupon.active ? "" : " · Disattivato"}{coupon.public ? " · Pubblico" : " · Nascosto"}</option>);
  return <section className={styles.card} aria-label="Automazioni promozionali"><h3>Automazioni promozionali</h3>
    <p className={styles.small}>Le promozioni usano i coupon di Coupon e fedeltà. La visibilità pubblica del modello è indipendente dall’automazione; ogni destinatario riceve un coupon personale utilizzabile una volta.</p>
    <fieldset><legend>Sconto automatico cliente inattivo</legend>
      <label>Titolo recupero inattività<input value={value.inactivityTitle} maxLength={120} onChange={event => change("inactivityTitle", event.target.value)} onBlur={flush} /></label>
      <label>Messaggio recupero inattività<textarea aria-label="Messaggio recupero inattività" value={value.inactivityBody} maxLength={2000} onChange={event => change("inactivityBody", event.target.value)} onBlur={flush} /></label>
      <label>Coupon recupero inattività<select aria-label="Coupon recupero inattività" value={value.inactivityCouponId ?? ""} onChange={event => change("inactivityCouponId", event.target.value || null, true)}><option value="">Seleziona coupon</option>{value.inactivityCouponId && !inactivityCoupon && <option value={value.inactivityCouponId}>Coupon non disponibile</option>}{couponOptions}</select></label>
      <div className={styles.columns}>
        <label>Giorni di inattività<select aria-label="Giorni di inattività" value={value.inactivityDays} onChange={event => { const days = Number(event.target.value); if (days === 30 || days === 60 || days === 90) change("inactivityDays", days, true); }}><option value={30}>30 giorni</option><option value={60}>60 giorni</option><option value={90}>90 giorni</option></select></label>
        <label>Durata coupon inattività (giorni)<input type="number" min={1} step={1} value={Number.isNaN(value.inactivityValidityDays) ? "" : value.inactivityValidityDays} onChange={event => change("inactivityValidityDays", event.target.value === "" ? Number.NaN : Number(event.target.value))} onBlur={flush} /></label>
      </div>
      <label>Orario recupero inattività<input type="time" value={value.inactivitySendTime} onChange={event => change("inactivitySendTime", event.target.value, true)} /></label>
      <label className={styles.check}><input type="checkbox" checked={value.inactivityEnabled} disabled={!value.inactivityEnabled && !(value.inactivityCouponId && value.inactivityTitle.trim() && value.inactivityBody.trim())} onChange={event => change("inactivityEnabled", event.target.checked, true)} />Sconto automatico cliente inattivo attivo</label>
      <p className={styles.small}>Include i clienti già inattivi, con almeno un ordine completato. Un invio per periodo di inattività; se il cliente completa un ordine prima dell’invio, il recupero viene annullato. Email prima di push, in base ai consensi.</p>
      <CouponPreview coupon={inactivityCoupon} days={value.inactivityValidityDays} products={products} />
    </fieldset>
    <fieldset><legend>Promozione automatica dopo ordine</legend>
      <label>Coupon dopo ordine<select aria-label="Coupon dopo ordine" value={value.reviewCouponId ?? ""} onChange={event => change("reviewCouponId", event.target.value || null, true)}><option value="">Seleziona coupon</option>{value.reviewCouponId && !reviewCoupon && <option value={value.reviewCouponId}>Coupon non disponibile</option>}{couponOptions}</select></label>
      <label>Durata coupon dopo ordine (giorni)<input type="number" min={1} step={1} value={Number.isNaN(value.reviewValidityDays) ? "" : value.reviewValidityDays} onChange={event => change("reviewValidityDays", event.target.value === "" ? Number.NaN : Number(event.target.value))} onBlur={flush} /></label>
      <label className={styles.check}><input type="checkbox" checked={value.reviewCouponEnabled} disabled={!value.reviewCouponEnabled && !value.reviewCouponId} onChange={event => change("reviewCouponEnabled", event.target.checked, true)} />Promozione automatica dopo ordine attiva</label>
      <p className={styles.small}>Il coupon accompagna soltanto la richiesta recensione Google, se attiva e consentita: al massimo una richiesta ogni 180 giorni. Se il modello non è valido, parte soltanto la richiesta recensione.</p>
      <div aria-label="Anteprima beneficio dopo ordine"><CouponPreview coupon={reviewCoupon} days={value.reviewValidityDays} products={products} /><p className={styles.small}>Lo sconto è già disponibile e non richiede di lasciare una recensione.</p></div>
    </fieldset>
    <fieldset><legend>Orari delle comunicazioni</legend>
      <p className={styles.small}>Ogni orario usa il fuso della sede. Le campagne manuali mantengono la data e l’ora scelte nella campagna.</p>
      <div className={styles.columns}>
        <label>Orario richiesta recensione<input type="time" value={value.reviewSendTime} onChange={event => change("reviewSendTime", event.target.value, true)} /></label>
        <label>Orario messaggio compleanno<input type="time" value={value.birthdaySendTime} onChange={event => change("birthdaySendTime", event.target.value, true)} /></label>
      </div>
      <p className={styles.small}>La richiesta recensione parte il giorno dopo consegna o ritiro. Per il compleanno il coupon viene assegnato appena il cliente è idoneo; il messaggio attende il prossimo orario utile nella finestra.</p>
    </fieldset>
    <p className={styles.small}>Modifiche e disattivazioni riguardano le nuove programmazioni. Quelle già programmate conservano le impostazioni originali e verificano ancora il consenso prima dell’invio. I coupon già assegnati restano validi.</p>
    <CommercialSaveStatus snapshot={editor.snapshot} controller={editor.controller} />
  </section>;
}

const deliveryTypes = { inactivity: "Inattività", review: "Recensione", birthday: "Compleanno" };
const deliveryStates = { pending: "In attesa", sent: "Inviato", skipped: "Saltato", failed: "Non riuscito", uncertain: "Esito da verificare" };
const reasonNames: Record<string, string> = { coupon_unavailable: "Coupon non disponibile", consent_changed: "Consenso revocato", customer_returned: "Il cliente ha completato un nuovo ordine", no_channel: "Nessun canale disponibile", missed_schedule: "Invio riprogrammato", window_closed: "Finestra conclusa" };
const publicReasons = new Set(["Il coupon collegato non è attivo o valido.", "Il cliente ha completato un nuovo ordine.", "Consenso promozionale revocato.", "Nessun canale promozionale disponibile o consentito.", "Invio rifiutato dai canali disponibili.", "Invio rifiutato.", "Esito da verificare."]);
export function CustomerMarketingAutomationDeliveries({ deliveries, customers }: { deliveries: CustomerMarketingAutomationDelivery[]; customers: { id: string; name: string }[] }) {
  const customerNames = new Map(customers.map(customer => [customer.id, customer.name]));
  return <section className={styles.card} aria-label="Esiti automazioni"><h3>Esiti automazioni</h3>
    {!deliveries.length ? <p className={styles.small}>Nessun invio automatico registrato.</p> : <div className={styles.table}><table><caption>Invii automatici della sede</caption><thead><tr><th>Cliente</th><th>Tipo</th><th>Programmazione</th><th>Stato</th><th>Motivo</th></tr></thead><tbody>{deliveries.map(delivery => <tr key={delivery.id}><td>{customerNames.get(delivery.customerId) ?? "Cliente"}</td><td>{deliveryTypes[delivery.type]}</td><td><time dateTime={delivery.scheduledAt}>{new Date(delivery.scheduledAt).toLocaleString("it-IT")}</time></td><td>{deliveryStates[delivery.status]}</td><td>{delivery.reason ? reasonNames[delivery.reason] ?? (publicReasons.has(delivery.reason) ? delivery.reason : "Invio non completato.") : "—"}</td></tr>)}</tbody></table></div>}
  </section>;
}
