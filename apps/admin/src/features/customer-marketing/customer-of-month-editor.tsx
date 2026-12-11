"use client";

import type { CustomerMarketingApi, CustomerOfMonthConfiguration, CustomerOfMonthMutation, CustomerOfMonthResult, PromotionCoupon, StorePromotion } from "@pizzaos/domain";
import { useEffect, useRef, useState } from "react";
import { useAutosaveController } from "../autosave";
import { useConfirmNavigation, useUnsavedChanges } from "../unsaved-changes";
import { CommercialSaveStatus } from "./save-status";
import styles from "./customer-marketing.module.css";

const keys = ["enabled", "reward", "title", "body", "validityDays", "sendTime"] as const;
type Configuration = CustomerOfMonthConfiguration;
type MonthlyApi = Required<Pick<CustomerMarketingApi, "customerOfMonth" | "saveCustomerOfMonth">>;

function sameField(left: Configuration, right: Configuration, key: keyof Configuration) {
  if (key === "reward") return left.reward?.kind === right.reward?.kind && left.reward?.templateId === right.reward?.templateId;
  return Object.is(left[key], right[key]);
}

function valid(value: Configuration) {
  return Number.isSafeInteger(value.validityDays) && value.validityDays > 0
    && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value.sendTime)
    && (!value.enabled || Boolean(value.reward && value.title.trim() && value.body.trim()));
}

const conflict = () => Object.assign(new Error("Le impostazioni sono cambiate altrove. La bozza è conservata."), { code: "revision_conflict" });
const rewardKey = (reward: NonNullable<Configuration["reward"]>) => `${reward.kind}:${reward.templateId}`;

export function CustomerOfMonthEditor({ api, storeId, initial, coupons, offers, onSaved }: {
  api: MonthlyApi;
  storeId: string;
  initial: Configuration;
  coupons: PromotionCoupon[];
  offers: StorePromotion[];
  onSaved(value: Configuration): void;
}) {
  const active = useRef(true);
  const draft = useRef(initial);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState("");
  const confirmNavigation = useConfirmNavigation();
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const { controller, snapshot } = useAutosaveController<Configuration, CustomerOfMonthMutation>(initial, {
    same: (left, right) => keys.every(key => sameField(left, right, key)),
    changes: (baseline, value) => {
      const input: CustomerOfMonthMutation = {};
      for (const key of keys) {
        if (!sameField(baseline, value, key)) Object.assign(input, { [key]: { expected: baseline[key], value: value[key] } });
      }
      return Object.keys(input).length ? input : null;
    },
    canSave: () => valid(draft.current),
    save: async input => {
      const saved = await api.saveCustomerOfMonth(storeId, input);
      if (active.current) onSaved(saved);
      return saved;
    },
    classify: error => {
      const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
      return code === "revision_conflict" ? "conflict"
        : ["invalid_input", "forbidden", "unauthorized", "not_found"].includes(code) ? "failed" : "uncertain";
    },
    rebase: (local, submitted, confirmed) => {
      const merged = { ...confirmed };
      for (const key of keys) {
        if (sameField(local, submitted, key)) continue;
        if (!sameField(confirmed, submitted, key)) throw conflict();
        Object.assign(merged, { [key]: local[key] });
      }
      return merged;
    },
    reconcile: async (baseline, submitted, input) => {
      const remote = await api.customerOfMonth(storeId);
      if (!active.current) throw new Error("L’editor è stato chiuso.");
      const changed = keys.filter(key => input[key]);
      if (changed.every(key => sameField(remote, submitted, key))) {
        onSaved(remote);
        return { kind: "confirmed", value: remote };
      }
      return changed.every(key => sameField(remote, baseline, key))
        ? { kind: "unapplied" } : { kind: "conflict", error: conflict() };
    }
  });
  draft.current = snapshot.draft;
  useUnsavedChanges(snapshot.hasUnsavedChanges);
  useEffect(() => { controller.receiveRemote(initial); }, [controller, initial]);

  function change<K extends keyof Configuration>(key: K, value: Configuration[K], immediate = false) {
    const next = { ...controller.getSnapshot().draft, [key]: value };
    draft.current = next;
    if (immediate) controller.enqueue(next);
    else controller.setDraft(next);
  }
  const flush = () => controller.enqueue(controller.getSnapshot().draft);
  async function discardConflict() {
    if (resetting || !confirmNavigation()) return;
    setError(""); setResetting(true);
    try {
      const current = await api.customerOfMonth(storeId);
      if (active.current) { controller.reset(current); onSaved(current); }
    } catch (failure) {
      if (active.current) setError(failure instanceof Error ? failure.message : "Impossibile ricaricare la configurazione.");
    } finally { if (active.current) setResetting(false); }
  }
  const value = snapshot.draft;
  const templates = coupons.filter(coupon => coupon.active && !coupon.customerIds?.length);
  const models = offers.filter(offer => offer.published?.audience === "monthly-award" && !offer.suspended);
  const selected = value.reward ? rewardKey(value.reward) : "";
  const currentTemplate = value.reward?.templateId;
  const availableSelection = value.reward?.kind === "coupon" ? templates.some(coupon => coupon.id === currentTemplate)
    : value.reward?.kind === "offer" && models.some(offer => offer.id === currentTemplate);

  return <section className={styles.card} aria-label="Cliente del mese">
    <h3>Cliente del mese</h3>
    <p className={styles.small}>Il primo giorno del mese riceve il premio il cliente raggiungibile che ha ottenuto più punti fedeltà nel mese precedente.</p>
    <fieldset disabled={resetting}>
      <label>Premio cliente del mese<select aria-label="Premio cliente del mese" value={selected} onChange={event => {
        const choice = event.target.value;
        if (choice.startsWith("coupon:")) change("reward", { kind: "coupon", templateId: choice.slice("coupon:".length) }, true);
        else if (choice.startsWith("offer:")) change("reward", { kind: "offer", templateId: choice.slice("offer:".length) }, true);
        else change("reward", null, true);
      }}>
        <option value="" disabled={value.enabled}>Seleziona il premio</option>
        {selected && !availableSelection && <option value={selected}>Modello selezionato non disponibile</option>}
        {templates.length > 0 && <optgroup label="Coupon personale">{templates.map(coupon => <option key={coupon.id} value={`coupon:${coupon.id}`}>{coupon.code}</option>)}</optgroup>}
        {models.length > 0 && <optgroup label="Promozione riservata">{models.map(offer => <option key={offer.id} value={`offer:${offer.id}`}>{offer.published?.title}</option>)}</optgroup>}
      </select></label>
      <label>Titolo notifica cliente del mese<input maxLength={120} value={value.title} onChange={event => change("title", event.target.value)} onBlur={flush} /></label>
      <label>Messaggio cliente del mese<textarea aria-label="Messaggio cliente del mese" maxLength={2000} value={value.body} onChange={event => change("body", event.target.value)} onBlur={flush} /></label>
      <div className={styles.columns}>
        <label>Durata premio (giorni)<input type="number" min={1} step={1} value={Number.isNaN(value.validityDays) ? "" : value.validityDays}
          onChange={event => change("validityDays", event.target.valueAsNumber)} onBlur={flush} /></label>
        <label>Orario assegnazione nel fuso della sede<input type="time" value={value.sendTime} onChange={event => change("sendTime", event.target.value, true)} /></label>
      </div>
      <label className={styles.check}><input type="checkbox" checked={value.enabled}
        disabled={!value.enabled && (!availableSelection || !valid({ ...value, enabled: true }))}
        onChange={event => change("enabled", event.target.checked, true)} />Cliente del mese attivo</label>
    </fieldset>
    <CommercialSaveStatus snapshot={snapshot} controller={controller} />
    {snapshot.state === "conflict" && <button type="button" className={styles.secondary} disabled={resetting}
      onClick={() => void discardConflict()}>Ricarica e scarta la bozza locale</button>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
  </section>;
}

const resultStates = { awarded: "Premio assegnato", no_eligible_customer: "Nessun cliente idoneo", invalid_reward: "Modello premio non valido" };
const notificationStates = { pending: "In attesa", sent: "Inviata", skipped: "Saltata", failed: "Non riuscita", uncertain: "Esito da verificare" };
const monthFormat = new Intl.DateTimeFormat("it-IT", { month: "long", year: "numeric", timeZone: "UTC" });

export function CustomerOfMonthResults({ results, customers }: {
  results: CustomerOfMonthResult[];
  customers: { id: string; name: string }[];
}) {
  if (!results.length) return null;
  const names = new Map(customers.map(customer => [customer.id, customer.name]));
  return <section className={styles.card} aria-label="Esiti cliente del mese">
    <h3>Esiti cliente del mese</h3>
    <div className={styles.table}><table>
      <thead><tr><th>Mese</th><th>Cliente</th><th>Punti</th><th>Esito</th><th>Notifica</th></tr></thead>
      <tbody>{results.map(result => <tr key={result.month}>
        <td><time dateTime={result.month}>{monthFormat.format(new Date(`${result.month}-01T00:00:00Z`))}</time></td>
        <td>{result.customerId ? names.get(result.customerId) || result.customerId : "—"}</td>
        <td>{result.points ?? "—"}</td><td>{resultStates[result.status]}</td>
        <td>{result.notification ? notificationStates[result.notification] : "—"}</td>
      </tr>)}</tbody>
    </table></div>
  </section>;
}
