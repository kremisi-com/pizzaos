"use client";

import type { IndividualAdditionQuote, IndividualAdditionRequest, IndividualApi, IndividualLine, IndividualOrder, IndividualProduct } from "@pizzaos/domain";
import { useCallback, useEffect, useRef, useState } from "react";
import { isIndividualCart, copyIndividualCart } from "../draft";
import { IndividualStripeFields, type ConfirmIndividualPayment } from "./individual-stripe-fields";
import { CheckoutSummary } from "./checkout-presentation";
import styles from "./order-modification.module.css";

const money = (cents: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(cents / 100);
interface Attempt { customerId: string; input: IndividualAdditionRequest; }

/** Shared canonical delta payment. An uncertain request retains its original payload. */
export function OrderAdditionPayment({ api, order, lines, products = [], disabled = false, revision = "", onChanged, onApplied, onLocked, onBusyChange, beforeSubmit }: {
  api: IndividualApi; order: IndividualOrder; lines: IndividualLine[]; disabled?: boolean; revision?: string;
  onChanged: () => Promise<void>; onApplied: () => void; onLocked?: (locked: boolean) => void;
  onBusyChange?: (busy: boolean) => void;
  beforeSubmit?: () => boolean;
  products?: readonly IndividualProduct[];
}) {
  const [quote, setQuote] = useState<IndividualAdditionQuote | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [ready, setReady] = useState(false);
  const request = useRef(0);
  const inFlight = useRef(false);
  const current = useRef(true);
  const attemptRef = useRef<Attempt | null>(null);
  const confirm = useRef<ConfirmIndividualPayment | null>(null);
  const onReady = useCallback((value: ConfirmIndividualPayment | null) => { confirm.current = value; setReady(Boolean(value)); }, []);
  const pending = order.additions?.some(item => !item.applied && ["requires_action", "processing"].includes(item.payment));
  const signature = JSON.stringify([lines, order.revision, revision]);
  const keyName = `pizzaos.individual-addition-request.${order.id}`;

  useEffect(() => { current.current = true; return () => { current.current = false; }; }, []);
  useEffect(() => { request.current++; setQuote(null); }, [signature]);
  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(keyName) ?? "null");
      if (saved && typeof saved === "object" && "customerId" in saved && saved.customerId === order.customerId && "input" in saved) {
        const input = saved.input;
        if (input && typeof input === "object" && "lines" in input
          && isIndividualCart({ storeId: order.storeId, mode: "pickup", slotId: null, notes: "", lines: input.lines })
          && "fingerprint" in input && typeof input.fingerprint === "string"
          && "idempotencyKey" in input && typeof input.idempotencyKey === "string") {
          const value: Attempt = { customerId: order.customerId, input: { lines: input.lines as IndividualLine[], fingerprint: input.fingerprint, idempotencyKey: input.idempotencyKey } };
          attemptRef.current = value; setAttempt(value);
        }
      }
    } catch { /* The in-memory attempt remains available when storage is denied. */ }
  }, [keyName, order.customerId, order.storeId]);
  useEffect(() => { onLocked?.(busy || Boolean(pending) || Boolean(attempt)); }, [busy, pending, attempt, onLocked]);
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);

  function forget() {
    attemptRef.current = null; setAttempt(null);
    try { localStorage.removeItem(keyName); localStorage.removeItem(`pizzaos.individual-addition.${order.id}`); } catch { /* No payment credentials are stored. */ }
  }
  async function verify() {
    if (inFlight.current || disabled || pending || attemptRef.current || !lines.length || !api.additionQuote) return;
    if (beforeSubmit && !beforeSubmit()) return;
    inFlight.current = true; setBusy(true); setError(""); setQuote(null);
    const generation = ++request.current;
    try { const next = await api.additionQuote(order.id, lines); if (current.current && generation === request.current) setQuote(next); }
    catch (failure) { if (current.current && generation === request.current) setError(failure instanceof Error ? failure.message : "Non è stato possibile verificare l'aggiunta."); }
    finally { inFlight.current = false; if (current.current) setBusy(false); }
  }
  async function settle(resume: boolean) {
    if (inFlight.current || !api.additions || (!resume && (!quote || disabled || pending || attemptRef.current))) return;
    if (beforeSubmit && !beforeSubmit()) return;
    inFlight.current = true; setBusy(true); setConfirming(true); setError(""); setNotice("");
    try {
      let original = attemptRef.current;
      if (!resume && quote) {
        original = { customerId: order.customerId, input: { lines: copyIndividualCart({ storeId: order.storeId, mode: "pickup", slotId: null, notes: "", lines }).lines,
          fingerprint: quote.fingerprint, idempotencyKey: crypto.randomUUID() } };
        attemptRef.current = original; setAttempt(original);
        try { localStorage.setItem(keyName, JSON.stringify(original)); } catch { /* Keep the same request in memory. */ }
      }
      let result = original ? await api.additions(order.id, original.input) : await api.reconcile(order.id);
      if (result.clientSecret && order.method === "card") {
        if (!confirm.current) throw new Error("Completa il caricamento del pagamento sicuro prima di continuare.");
        await confirm.current(result.clientSecret);
        result = await api.reconcile(order.id);
      }
      if (result.order.additions?.some(item => !item.applied && ["processing", "requires_action"].includes(item.payment))) {
        setNotice("Pagamento dell'aggiunta in verifica. Non inviare un'altra aggiunta.");
      } else {
        forget(); setQuote(null);
        if (result.order.additions?.at(-1)?.applied) { onApplied(); return; }
        setNotice("L'aggiunta non è stata applicata. L'ordine originale resta invariato.");
      }
      await onChanged();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Verifica lo stato del pagamento prima di riprovare.");
      const code = failure && typeof failure === "object" && "code" in failure ? String(failure.code) : "";
      if (["price_changed", "product_unavailable", "customization_changed", "inventory_changed", "invalid_input", "invalid_transition"].includes(code)) { forget(); setQuote(null); }
      await onChanged().catch(() => undefined);
    } finally { inFlight.current = false; if (current.current) { setBusy(false); setConfirming(false); } }
  }
  return <section className={styles.payment} aria-label="Conferma aggiunta" aria-busy={busy}>
    {error && <p className={styles.error} role="alert">{error}</p>}
    {notice && <p className={styles.notice} role="status">{notice}</p>}
    {!pending && !attempt && <button type="button" disabled={disabled || busy || !lines.length} onClick={() => void verify()}>Verifica totale aggiunta</button>}
    {quote && <CheckoutSummary quote={quote.quote} products={products}><div className={styles.totals}><p><span>Da aggiungere</span><strong>{money(quote.deltaCents)}</strong></p><p><span>Nuovo totale ordine</span><strong>{money(quote.quote.totalCents)}</strong></p></div></CheckoutSummary>}
    {(quote || pending || attempt || confirming) && order.method === "card" && <IndividualStripeFields onReady={onReady} />}
    {quote && !pending && !attempt && <button type="button" disabled={disabled || busy || (order.method === "card" && !ready)} onClick={() => void settle(false)}>{order.method === "card" ? `Conferma e paga aggiunta ${money(quote.deltaCents)}` : `Conferma aggiunta ${money(quote.deltaCents)} in contanti`}</button>}
    {(pending || attempt) && <><p className={styles.notice}>L&apos;aggiunta è in verifica. Non verrà applicata finché il pagamento non sarà confermato.</p><button type="button" disabled={busy} onClick={() => void settle(true)}>Recupera pagamento aggiunta</button></>}
  </section>;
}
