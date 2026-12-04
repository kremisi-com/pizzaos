"use client";

import type { CustomerBirthdayCampaign, CustomerMarketingApi, PromotionCoupon } from "@pizzaos/domain";
import { useCommercialDraft } from "./draft";
import { CommercialSaveStatus } from "./save-status";
import styles from "./customer-marketing.module.css";

export function CustomerBirthdayEditor({ api, storeId, initial, coupons, onSaved }: {
  api: CustomerMarketingApi; storeId: string; initial: CustomerBirthdayCampaign; coupons: PromotionCoupon[];
  onSaved(value: CustomerBirthdayCampaign): void;
}) {
  const editor = useCommercialDraft<CustomerBirthdayCampaign, CustomerBirthdayCampaign>(initial, {
    keys: ["enabled", "title", "body", "couponId", "daysBefore", "daysAfter"],
    valid: value => Number.isInteger(value.daysBefore) && value.daysBefore >= 0 && value.daysBefore <= 365
      && Number.isInteger(value.daysAfter) && value.daysAfter >= 0 && value.daysAfter <= 365
      && (!value.enabled || Boolean(value.title.trim() && value.body.trim() && value.couponId)),
    hasIdentity: () => true,
    command: (baseline, draft) => ({ ...draft, revision: baseline.revision }),
    save: async input => { const saved = await api.saveBirthday(storeId, input); onSaved(saved); return saved; },
    load: () => api.birthday(storeId)
  });
  const value = editor.snapshot.draft;
  return <section className={styles.card} aria-label="Campagna di compleanno"><h3>Compleanno</h3>
    <p className={styles.small}>Un beneficio per cliente e anno, solo con almeno un canale promozionale attivo. Il 29 febbraio viene trattato come 28 febbraio negli anni non bisestili.</p>
    <div onBlur={() => editor.flush()}>
      <label>Titolo compleanno<input value={value.title} maxLength={120} onChange={event => editor.change("title", event.target.value)} /></label>
      <label>Messaggio compleanno<textarea value={value.body} maxLength={2000} onChange={event => editor.change("body", event.target.value)} /></label>
      <label>Coupon compleanno<select aria-label="Coupon compleanno" value={value.couponId ?? ""} onChange={event => editor.change("couponId", event.target.value || null, true)}>
        <option value="">Seleziona coupon</option>{coupons.map(coupon => <option key={coupon.id} value={coupon.id}>{coupon.code}</option>)}
      </select></label>
      <div className={styles.columns}><label>Giorni prima<input type="number" min={0} max={365} value={Number.isNaN(value.daysBefore) ? "" : value.daysBefore} onChange={event => editor.change("daysBefore", event.target.value === "" ? Number.NaN : Number(event.target.value))} /></label>
        <label>Giorni dopo<input type="number" min={0} max={365} value={Number.isNaN(value.daysAfter) ? "" : value.daysAfter} onChange={event => editor.change("daysAfter", event.target.value === "" ? Number.NaN : Number(event.target.value))} /></label></div>
      <label className={styles.check}><input type="checkbox" checked={value.enabled} onChange={event => {
        const enabled = event.target.checked;
        if (enabled && !window.confirm("Attivare la campagna di compleanno con queste condizioni?")) return;
        editor.change("enabled", enabled, true);
      }} />Campagna di compleanno attiva</label>
    </div>
    <CommercialSaveStatus snapshot={editor.snapshot} controller={editor.controller} />
  </section>;
}
