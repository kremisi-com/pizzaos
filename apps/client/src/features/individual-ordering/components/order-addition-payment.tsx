"use client";

import { orderStorageKey } from "../draft";
import { productType, type IndividualAdditionQuote, type IndividualAdditionRequest, type IndividualApi, type IndividualLine, type IndividualOrder, type IndividualProduct } from "@pizzaos/domain";
import { useCallback, useEffect, useRef, useState } from "react";
import { isIndividualCart, copyIndividualCart } from "../draft";
import { CartProductRow, OrderActionDock } from "../../cart";
import { MealCompositionDetails, MenuLineDetails } from "../../menu";
import { IndividualStripeFields, type ConfirmIndividualPayment } from "./individual-stripe-fields";
import styles from "./order-modification.module.css";

const money = (cents: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(cents / 100);
interface Attempt { customerId: string; input: IndividualAdditionRequest; }

export const cashAdditionRecovery = {
  action: "Recupera esito aggiunta",
  notice: "L’esito dell’aggiunta è da verificare. Recuperalo prima di riprovare.",
};

/** Shared canonical delta payment. An uncertain request retains its original payload. */
export function OrderAdditionPayment({ api, order, lines, products = [], stripeAccount, disabled = false, revision = "", dock = false, onChanged, onApplied, onLocked, onBusyChange, beforeSubmit }: {
  api: IndividualApi; order: IndividualOrder; lines: IndividualLine[]; disabled?: boolean; revision?: string;
  onChanged: () => Promise<void>; onApplied: () => void; onLocked?: (locked: boolean) => void;
  onBusyChange?: (busy: boolean) => void;
  beforeSubmit?: () => boolean;
  products?: readonly IndividualProduct[];
  stripeAccount?: string;
  dock?: boolean;
}) {
  const [verified, setVerified] = useState<{ signature: string; value: IndividualAdditionQuote } | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [retry, setRetry] = useState(0);
  const [operation, setOperation] = useState<"submit" | "recover" | null>(null);
  const busy = operation !== null;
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
  const pending = order.additions?.find(item => !item.applied && ["requires_action", "processing"].includes(item.payment));
  const signature = JSON.stringify([lines, order.revision, revision]);
  const quote = verified?.signature === signature ? verified.value : null;
  const keyName = orderStorageKey(`pizzaos.individual-addition-request.${order.id}`);

  useEffect(() => { current.current = true; return () => { current.current = false; }; }, []);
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
  useEffect(() => {
    const generation = ++request.current;
    setVerified(null);
    if (disabled || pending || attemptRef.current || !lines.length || !api.additionQuote) {
      setVerifying(false); return;
    }
    let active = true;
    setVerifying(true); setError("");
    void api.additionQuote(order.id, lines).then(value => {
      if (active && generation === request.current) setVerified({ signature, value });
    }).catch(failure => {
      if (active) setError(failure instanceof Error ? failure.message : "Non è stato possibile verificare l'aggiunta.");
    }).finally(() => { if (active) setVerifying(false); });
    return () => { active = false; };
  }, [api, order.id, lines, signature, disabled, pending, attempt, retry]);
  useEffect(() => { onLocked?.(busy || Boolean(pending) || Boolean(attempt)); }, [busy, pending, attempt, onLocked]);
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);

  function forget() {
    attemptRef.current = null; setAttempt(null);
    try { localStorage.removeItem(keyName); localStorage.removeItem(orderStorageKey(`pizzaos.individual-addition.${order.id}`)); } catch { /* No payment credentials are stored. */ }
  }
  async function settle(resume: boolean) {
    if (inFlight.current || !api.additions || (!resume && (!quote || disabled || pending || attemptRef.current))) return;
    if (beforeSubmit && !beforeSubmit()) return;
    inFlight.current = true; setOperation(resume ? "recover" : "submit"); setError(""); setNotice("");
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
        await confirm.current(result.clientSecret, ...(result.stripeAccount ? [{ stripeAccount: result.stripeAccount }] as const : []));
        result = await api.reconcile(order.id);
      }
      if (result.order.additions?.some(item => !item.applied && ["processing", "requires_action"].includes(item.payment))) {
        setNotice("Pagamento dell'aggiunta in verifica. Non inviare un'altra aggiunta.");
      } else {
        forget(); setVerified(null);
        if (result.order.additions?.at(-1)?.applied) { onApplied(); return; }
        setNotice("L'aggiunta non è stata applicata. L'ordine originale resta invariato.");
      }
      await onChanged();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Verifica lo stato del pagamento prima di riprovare.");
      const code = failure && typeof failure === "object" && "code" in failure ? String(failure.code) : "";
      if (["price_changed", "product_unavailable", "customization_changed", "inventory_changed", "invalid_input", "invalid_transition", "ordering_suspended", "payment_method_unavailable", "online_payment_required"].includes(code)) { forget(); setVerified(null); }
      await onChanged().catch(() => undefined);
    } finally { inFlight.current = false; if (current.current) setOperation(null); }
  }
  const summaryLines = attempt?.input.lines ?? pending?.lines ?? lines;
  const canonical = quote ?? (pending ? { quote: pending.quote, deltaCents: pending.deltaCents } : null);
  const newLines = canonical?.quote.lines.slice(-summaryLines.length);
  const showRecovery = (pending || attempt) && !(order.method === "cash" && operation === "submit");
  const action = showRecovery
    ? <button type="button" disabled={busy} onClick={() => void settle(true)}>
      {order.method === "cash" ? cashAdditionRecovery.action : "Recupera pagamento aggiunta"}
    </button>
    : <button type="button" disabled={disabled || busy || !quote || (order.method === "card" && !ready)} onClick={() => void settle(false)}>{order.method === "card" ? `Conferma e paga aggiunta${quote ? ` · ${money(quote.deltaCents)}` : ""}` : `Conferma aggiunta${quote ? ` ${money(quote.deltaCents)}` : ""} in contanti`}</button>;
  return <section className={styles.payment} aria-label="Conferma aggiunta" aria-busy={busy || verifying}>
    {summaryLines.length > 0 && <section className={styles.additionSummary} aria-label="Riepilogo da confermare">
      <h2>Riepilogo da confermare</h2>
      {summaryLines.map((line, index) => {
        const product = products.find(item => item.id === line.productId);
        const priced = newLines?.[index];
        const name = priced?.name ?? product?.name ?? "Prodotto non più nel menu";
        return <CartProductRow key={`${line.productId}-${index}`} name={name} title={`${line.quantity} × ${name}`} quantity={line.quantity}
          amount={priced ? priced.unitCents * priced.quantity : null} details={<>
            {priced ? <><MealCompositionDetails composition={priced.composition} compactBox={Boolean(product && productType(product) === "box")} />
              {Boolean(priced.composition?.choices.length) && <p>{priced.composition?.choices.map(choice => `${choice.quantity > 1 ? `${choice.quantity} × ` : ""}${choice.name}`).join(", ")}</p>}</>
              : <MenuLineDetails product={product} line={line} products={products} avoid={[]} />}
            {line.notes && <p>{line.notes}</p>}
          </>} />;
      })}
    </section>}
    {canonical && <div className={styles.totals}><p><span>Da aggiungere</span><strong>{money(canonical.deltaCents)}</strong></p><p><span>Nuovo totale ordine</span><strong>{money(canonical.quote.totalCents)}</strong></p></div>}
    {verifying && <p className={styles.progress} role="status">Aggiornamento del totale…</p>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    {error && !pending && !attempt && <button className={styles.retry} type="button" disabled={disabled || busy || verifying} onClick={() => setRetry(value => value + 1)}>Riprova</button>}
    {notice && <p className={styles.notice} role="status">{notice}</p>}
    {(quote || pending || attempt || busy) && order.method === "card" && <IndividualStripeFields onReady={onReady} stripeAccount={pending?.stripeAccount ?? stripeAccount ?? order.stripeAccount} />}
    {showRecovery && <p className={styles.notice}>
      {order.method === "cash" ? cashAdditionRecovery.notice : "L'aggiunta è in verifica. Non verrà applicata finché il pagamento non sarà confermato."}
    </p>}
    {dock ? <OrderActionDock label="Da aggiungere" amount={canonical?.deltaCents ?? null}>{action}</OrderActionDock> : action}
  </section>;
}
