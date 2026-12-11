"use client";
import { PizzaLoading } from "@/features/loading";
import type { CustomerCommunicationPreferences, CustomerCoupon, CustomerEngagementApi, CustomerMembership, CustomerMembershipApi, CustomerOfMonthOffer, CustomerPlan, OrderPushApi } from "@pizzaos/domain";
import { useCallback, useEffect, useRef, useState } from "react";
import { IndividualStripeFields, type ConfirmIndividualPayment } from "../individual-ordering";
import type { FieldMutation } from "./autosave";
import { SaveStatus } from "./account-panels";
import { useFieldEditor } from "./use-field-editor";
import styles from "./profile.module.css";

const money = (value: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(value / 100);
const date = (value: string) => new Date(value).toLocaleDateString("it-IT");
const failure = (value: unknown) => value instanceof Error ? value.message : "Operazione non riuscita. Riprova.";

export function ProfileCoupons({ api, storeId, refreshVersion }: { api: CustomerEngagementApi; storeId: string; refreshVersion: number }) {
  const [coupons, setCoupons] = useState<CustomerCoupon[] | null>(null); const [error, setError] = useState("");
  const [retry, setRetry] = useState(0); const [copied, setCopied] = useState(""); const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => {
    let active = true;
    void api.coupons(storeId).then(value => { if (active) { setCoupons(value); setError(""); } }).catch(value => { if (active) setError(failure(value)); });
    return () => { active = false; };
  }, [api, storeId, refreshVersion, retry]);
  return <section aria-label="Coupon personali"><h3>Coupon personali</h3>
    {!coupons && !error && <PizzaLoading compact label="Caricamento coupon…" />}
    {error && <><p role="alert">{error}</p><button type="button" onClick={() => setRetry(value => value + 1)}>Riprova caricamento coupon</button></>}
    {coupons?.length === 0 && <p>Nessun coupon disponibile.</p>}
    <ul className={styles.list}>{coupons?.map(coupon => <li className={styles.card} key={coupon.id}>
      <code>{coupon.code}</code><strong>{coupon.kind === "percent" ? `${coupon.value / 100}%` : money(coupon.value)} di sconto</strong>
      <p>{coupon.personal ? "Riservato al tuo account." : "Offerta della pizzeria."} {coupon.minimumCents > 0 ? `Spesa minima prodotti ${money(coupon.minimumCents)}.` : ""}
        {coupon.productIds.length > 0 ? " Valido sui prodotti selezionati dalla pizzeria." : " Valido sui prodotti."}</p>
      {coupon.startsAt && <p>Dal {date(coupon.startsAt)}</p>}{coupon.endsAt && <p>Fino al {date(coupon.endsAt)}</p>}
      <button type="button" disabled={!coupon.available} onClick={() => {
        if (!navigator.clipboard) { setError("Copia non disponibile. Seleziona il codice per copiarlo."); return; }
        void navigator.clipboard.writeText(coupon.code).then(() => { if (live.current) setCopied(coupon.id); }).catch(() => { if (live.current) setError("Copia non disponibile. Seleziona il codice per copiarlo."); });
      }}>{coupon.available ? "Copia codice" : "Non disponibile"}</button>
      {copied === coupon.id && <p role="status">Codice copiato.</p>}
    </li>)}</ul>
  </section>;
}

export function ProfileMonthlyOffers({ readAwards, storeId, timeZone = "Europe/Rome", refreshVersion }: {
  readAwards(storeId: string): Promise<CustomerOfMonthOffer[]>;
  storeId: string;
  timeZone?: string;
  refreshVersion: number;
}) {
  const [offers, setOffers] = useState<CustomerOfMonthOffer[]>([]);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    void readAwards(storeId).then(value => {
      if (active) { setOffers(value); setError(""); }
    }).catch(value => { if (active) setError(failure(value)); });
    return () => { active = false; };
  }, [readAwards, storeId, refreshVersion, retry]);
  if (!offers.length && !error) return null;

  const deadline = new Intl.DateTimeFormat("it-IT", { dateStyle: "medium", timeStyle: "short", timeZone });
  return <section aria-label="Premi cliente del mese">
    <h3>Premi cliente del mese</h3>
    {error && <><p role="alert">{error}</p><button type="button" onClick={() => setRetry(value => value + 1)}>Riprova caricamento premi</button></>}
    <ul className={styles.list}>{offers.map(offer => <li className={styles.card} key={offer.id}>
      <strong>{offer.title}</strong>
      {offer.activationId === null && <p>Attivabile fino al <time dateTime={offer.endsAt}>{deadline.format(new Date(offer.endsAt))}</time></p>}
      {offer.available ? <a href={`/ordina/promozioni/${encodeURIComponent(offer.id)}?sede=${encodeURIComponent(storeId)}`}>
        {offer.activationId === null ? "Apri promozione" : "Recupera promozione"}
      </a> : <p>Non disponibile</p>}
    </li>)}</ul>
  </section>;
}

export function ProfileCommunications({ api, storeId, refreshVersion, onPending }: { api: CustomerEngagementApi; storeId: string; refreshVersion: number; onPending?: (pending: boolean) => void }) {
  const read = useCallback(() => api.preferences(storeId), [api, storeId]);
  const write = useCallback((input: FieldMutation<CustomerCommunicationPreferences>) => api.savePreferences(storeId, input), [api, storeId]);
  const { editor, state } = useFieldEditor(read, write, refreshVersion);
  useEffect(() => { onPending?.(editor.hasPending()); }, [editor, state, onPending]);
  return <div className={styles.form}><h3>Offerte e promozioni</h3><p>Le preferenze riguardano questa pizzeria. Gli aggiornamenti degli ordini restano separati.</p>
    {state.value && <>{(["email", "push"] as const).map(channel => <label className={styles.check} key={channel}>
      <input type="checkbox" checked={state.value?.[channel] ?? false} onChange={event => { editor.edit(channel, event.target.checked); editor.save(channel); }} />
      {channel === "email" ? "Offerte via email" : "Offerte via push"}</label>)}</>}
    <SaveStatus state={state} retry={editor.retry} discard={editor.discardConflict} />
  </div>;
}
function pushData(subscription: PushSubscription) {
  const value = subscription.toJSON();
  if (!value.endpoint || !value.keys?.p256dh || !value.keys.auth) throw new Error("Iscrizione non disponibile.");
  return { endpoint: value.endpoint, keys: { p256dh: value.keys.p256dh, auth: value.keys.auth } };
}
export function ProfileOrderPush({ api, storeId }: { api: OrderPushApi; storeId: string }) {
  const [status, setStatus] = useState("Caricamento notifiche…"); const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [retry, setRetry] = useState(0);
  const [supported, setSupported] = useState(false); const live = useRef(true);
  useEffect(() => {
    live.current = true; let active = true;
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
    const standalone = window.matchMedia?.("(display-mode: standalone)").matches === true || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (ios && !standalone) setStatus("Su iPhone e iPad aggiungi il sito alla schermata Home e riaprilo dalla Home per attivare le notifiche.");
    else if (!window.isSecureContext || !("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) setStatus("Notifiche push non disponibili in questo browser.");
    else if (Notification.permission === "denied") setStatus("Notifiche bloccate: abilita il permesso nelle impostazioni del browser.");
    else void navigator.serviceWorker.getRegistration("/").then(async registration => {
      const subscription = await registration?.pushManager.getSubscription(); const configuration = await api.configuration(storeId, subscription?.endpoint);
      if (active) { setSupported(configuration.enabled); setSubscribed(configuration.subscribed); setStatus(configuration.enabled ? configuration.subscribed ? "Notifiche ordine attive su questo dispositivo." : "Notifiche ordine disattivate su questo dispositivo." : "Notifiche temporaneamente non disponibili."); }
    }).catch(value => { if (active) setError(failure(value)); });
    return () => { active = false; live.current = false; };
  }, [api, storeId, retry]);
  async function toggle() {
    setBusy(true); setError("");
    try {
      if (subscribed) {
        const registration = await navigator.serviceWorker.getRegistration("/"); const subscription = await registration?.pushManager.getSubscription();
        if (subscription) await api.unsubscribe(storeId, subscription.endpoint);
      } else {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") { if (live.current) setStatus("Consenso notifiche non concesso. Controlla le impostazioni del browser."); return; }
        const registration = await navigator.serviceWorker.register("/order-push-sw.js", { scope: "/" });
        await navigator.serviceWorker.ready;
        const configuration = await api.configuration(storeId); if (!configuration.enabled || !configuration.publicKey) throw new Error("Notifiche non disponibili.");
        const decoded = atob(configuration.publicKey.replace(/-/g, "+").replace(/_/g, "/"));
        const applicationServerKey = Uint8Array.from(decoded, char => char.charCodeAt(0)).buffer;
        const subscription = await registration.pushManager.getSubscription() ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
        await api.subscribe(storeId, pushData(subscription));
      }
      if (live.current) setRetry(value => value + 1);
    } catch (value) { if (live.current) setError(failure(value)); }
    finally { if (live.current) setBusy(false); }
  }
  return <div className={styles.form}><h3>Aggiornamenti degli ordini</h3><p role="status">{status}</p>
    {supported && <button type="button" disabled={busy} onClick={() => void toggle()}>{subscribed ? "Disattiva notifiche ordine" : "Attiva notifiche ordine"}</button>}
    {error && <><p role="alert">{error}</p><button type="button" onClick={() => setRetry(value => value + 1)}>Riprova notifiche</button></>}
  </div>;
}

interface Recovery { requestId: string; planId: string; membershipId?: string; }
export function ProfileMemberships({ api, storeId, actorId, refreshVersion, stripeAccount, acceptingCards = true, onMembership }: {
  api: CustomerMembershipApi; storeId: string; actorId: string; refreshVersion: number; onMembership: (value: CustomerMembership | null) => void;
  stripeAccount?: string; acceptingCards?: boolean;
}) {
  const [plans, setPlans] = useState<CustomerPlan[] | null>(null); const [membership, setMembership] = useState<CustomerMembership | null>(null);
  const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [retry, setRetry] = useState(0); const [paymentPlan, setPaymentPlan] = useState<string | null>(null);
  const [cardReady, setCardReady] = useState(false); const confirm = useRef<ConfirmIndividualPayment | null>(null);
  const live = useRef(true); const recovery = useRef<Recovery | null>(null); const cancellation = useRef<string | null>(null);
  const operationVersion = useRef(0); const writing = useRef(false);
  const marker = `pizzaos.membership-recovery.${encodeURIComponent(actorId)}.${encodeURIComponent(storeId)}`;
  const ready = useCallback((value: ConfirmIndividualPayment | null) => { confirm.current = value; setCardReady(Boolean(value)); }, []);
  function remember(value: Recovery | null) { recovery.current = value; try { if (value) sessionStorage.setItem(marker, JSON.stringify(value)); else sessionStorage.removeItem(marker); } catch { /* Memory recovery remains available. */ } }
  useEffect(() => {
    live.current = true;
    try { const data: unknown = JSON.parse(sessionStorage.getItem(marker) ?? "null");
      if (data && typeof data === "object" && "requestId" in data && typeof data.requestId === "string" && "planId" in data && typeof data.planId === "string") recovery.current = { requestId: data.requestId, planId: data.planId, ...("membershipId" in data && typeof data.membershipId === "string" ? { membershipId: data.membershipId } : {}) };
    } catch { /* Marker is optional and contains no payment secrets. */ }
    return () => { live.current = false; };
  }, [marker]);
  useEffect(() => {
    let active = true;
    const observedVersion = operationVersion.current;
    void Promise.all([api.plans(storeId), api.current(storeId)]).then(([offers, current]) => {
      if (!active || writing.current || observedVersion !== operationVersion.current) return;
      setPlans(offers); setMembership(current); onMembership(current); setError("");
      if (current?.status === "pending" || current?.status === "past_due") setPaymentPlan(current.plan.id);
      else if (current && !current.refundPending) { recovery.current = null; setPaymentPlan(null); try { sessionStorage.removeItem(marker); } catch { /* Optional recovery marker. */ } }
    }).catch(value => { if (active && !writing.current && observedVersion === operationVersion.current) setError(failure(value)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api, storeId, refreshVersion, retry, onMembership, marker]);
  async function purchase(planId: string) {
    if (!confirm.current || writing.current) return;
    writing.current = true; operationVersion.current++;
    setBusy(true); setError("");
    try {
      const saved = recovery.current;
      if (saved && saved.planId !== planId) throw new Error("Verifica prima il pagamento del piano precedente.");
      const original = saved ?? { requestId: crypto.randomUUID(), planId, ...(membership?.status === "pending" || membership?.status === "past_due" ? { membershipId: membership.id } : {}) }; remember(original);
      let result = original.membershipId ? await api.reconcile(storeId, original.membershipId) : await api.purchase(storeId, planId, original.requestId);
      if (!live.current) return;
      remember({ ...original, membershipId: result.membership.id }); setMembership(result.membership);
      if (result.clientSecret) { await confirm.current(result.clientSecret, ...(result.stripeAccount ? [{ stripeAccount: result.stripeAccount }] as const : [])); result = await api.reconcile(storeId, result.membership.id); }
      if (!live.current) return;
      setMembership(result.membership); onMembership(result.membership);
      if (["active", "expired", "refunded"].includes(result.membership.status)) { remember(null); setPaymentPlan(null); }
      else setError("Pagamento non ancora confermato. Verifica lo stato prima di un nuovo acquisto.");
    } catch (value) { if (live.current) setError(failure(value)); }
    finally { writing.current = false; if (live.current) setBusy(false); }
  }
  async function prepare(planId: string) {
    if (writing.current) return;
    writing.current = true; operationVersion.current++;
    setBusy(true); setError("");
    try {
      const original = recovery.current ?? { requestId: crypto.randomUUID(), planId };
      if (original.planId !== planId) throw new Error("Verifica prima l’acquisto precedente.");
      remember(original);
      const result = await api.purchase(storeId, planId, original.requestId);
      if (!live.current) return;
      setMembership(result.membership); onMembership(result.membership);
      if (["active", "expired", "refunded"].includes(result.membership.status)) { remember(null); setPaymentPlan(null); }
      else { remember({ ...original, membershipId: result.membership.id }); setPaymentPlan(result.membership.plan.id); }
    } catch (value) {
      if (!live.current) return;
      if (value && typeof value === "object" && "code" in value
        && (value.code === "ordering_suspended" || value.code === "payment_method_unavailable")) remember(null);
      setError(failure(value));
    }
    finally { writing.current = false; if (live.current) setBusy(false); }
  }
  async function reconcile() {
    const id = membership?.id ?? recovery.current?.membershipId;
    if (!id) { if (recovery.current) await prepare(recovery.current.planId); return; }
    if (writing.current) return;
    writing.current = true; operationVersion.current++;
    setBusy(true); setError("");
    try { const result = await api.reconcile(storeId, id); if (live.current) { setMembership(result.membership); onMembership(result.membership); if (["active", "expired", "refunded"].includes(result.membership.status)) { remember(null); setPaymentPlan(null); } } }
    catch (value) { if (live.current) setError(failure(value)); }
    finally { writing.current = false; if (live.current) setBusy(false); }
  }
  async function cancel() {
    if (writing.current || !membership || !window.confirm("Interrompere il rinnovo? I benefici restano disponibili fino alla scadenza del periodo pagato.")) return;
    writing.current = true; operationVersion.current++;
    cancellation.current ??= crypto.randomUUID(); setBusy(true); setError("");
    try { const next = await api.cancelRenewal(storeId, membership.id, cancellation.current); if (live.current) { setMembership(next); onMembership(next); } }
    catch (value) { if (live.current) setError(failure(value)); }
    finally { writing.current = false; if (live.current) setBusy(false); }
  }
  const active = membership?.status === "active";
  return <div className={styles.form}>
    {loading && <PizzaLoading compact label="Caricamento abbonamento…" />}
    {error && <><p role="alert">{error}</p><button type="button" disabled={busy} onClick={() => setRetry(value => value + 1)}>Riprova caricamento abbonamento</button></>}
    {membership && <article className={styles.card}><h3>{membership.plan.name}</h3>
      <p>{active ? "Attivo" : membership.status === "pending" ? "Pagamento da confermare" : membership.status === "past_due" ? "Pagamento da recuperare" : membership.status === "refunded" ? "Rimborsato" : "Scaduto"}</p>
      {membership.refundPending && <p>Rimborso in verifica.</p>}{membership.refundFailed && <p>Rimborso non riuscito. Contatta la pizzeria.</p>}
      {membership.endsAt && <p>{membership.cancelAtPeriodEnd || !membership.plan.recurring ? "Scadenza" : "Fine periodo"}: {date(membership.endsAt)}</p>}
      <p>{membership.plan.kind === "percent" ? `${membership.plan.value / 100}%` : money(membership.plan.value)} di sconto sui prodotti ammessi.</p>
      {membership.plan.orderLimit !== null && <p>Ordini utilizzati: {membership.usedOrders} · Impegnati: {membership.heldOrders} · Limite: {membership.plan.orderLimit}</p>}
      {active && membership.plan.recurring && !membership.cancelAtPeriodEnd && <button type="button" disabled={busy} onClick={() => void cancel()}>Disdici rinnovo</button>}
      {membership.cancelAtPeriodEnd && <p>Il rinnovo è disattivato.</p>}
      {(membership.status === "pending" || membership.status === "past_due") && <button type="button" disabled={busy} onClick={() => void reconcile()}>Verifica pagamento</button>}
    </article>}
    {!loading && !active && !membership?.refundPending && membership?.status !== "pending" && membership?.status !== "past_due" && <ul className={styles.list}>{plans?.map(plan => <li key={plan.id} className={styles.card}>
      <h3>{plan.name}</h3><strong>{money(plan.priceCents)} / {plan.months} {plan.months === 1 ? "mese" : "mesi"}</strong>
      <p>{plan.recurring ? "Rinnovo automatico, disdettabile a fine periodo." : "Card prepagata senza rinnovo automatico."}</p>
      <p>{plan.kind === "percent" ? `${plan.value / 100}%` : money(plan.value)} di sconto {plan.productIds.length ? "sui prodotti selezionati" : "sui prodotti"}.{plan.orderLimit !== null ? ` Fino a ${plan.orderLimit} ordini per periodo.` : ""}</p>
      <button type="button" disabled={busy || !acceptingCards || Boolean(recovery.current && recovery.current.planId !== plan.id)} onClick={() => void prepare(plan.id)}>Acquista</button>
    </li>)}</ul>}
    {!loading && plans?.length === 0 && !membership && <p>Nessun abbonamento disponibile per questa pizzeria.</p>}
    {!acceptingCards && !active && Boolean(plans?.length) && <p>Gli acquisti con carta sono temporaneamente indisponibili.</p>}
    {paymentPlan && !active && <div className={styles.card}>
      {membership && <><strong>{membership.plan.name} · {money(membership.plan.priceCents)}</strong><p>{membership.plan.months} {membership.plan.months === 1 ? "mese" : "mesi"} · {membership.plan.recurring ? "Rinnovo automatico" : "Senza rinnovo"}</p></>}
      {process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ? <><IndividualStripeFields onReady={ready} stripeAccount={stripeAccount} />
        <button type="button" disabled={busy || !cardReady} onClick={() => void purchase(paymentPlan)}>{busy ? "Verifica pagamento…" : "Conferma acquisto con carta"}</button></>
        : <p role="alert">Pagamento carta non configurato. L&apos;acquisto non è disponibile.</p>}
    </div>}
    {recovery.current && !membership && <button type="button" disabled={busy} onClick={() => void reconcile()}>Verifica acquisto precedente</button>}
  </div>;
}
