"use client";

import type { IndividualApi, IndividualLine, IndividualOrder, IndividualStore } from "@pizzaos/domain";
import { useEffect, useState } from "react";
import { MenuLineDetails, MenuLineEditor } from "../../menu";
import { OrderAdditionPayment } from "./order-addition-payment";
import styles from "./individual-ordering.module.css";

const money = (cents: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(cents / 100);

export function IndividualAdditions({ api, order, avoid, onChanged }: { api: IndividualApi; order: IndividualOrder; avoid: string[]; onChanged: () => Promise<void> }) {
  const [store, setStore] = useState<IndividualStore | null>(null);
  const [lines, setLines] = useState<IndividualLine[]>([]);
  const [productId, setProductId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = order.additions?.find(item => !item.applied && ["requires_action", "processing"].includes(item.payment));
  const enabled = ["awaiting_acceptance", "awaiting_customer", "accepted"].includes(order.status);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void api.catalog(order.storeId).then(value => { if (active) { setStore(value); setProductId(value.products.find(product => product.available && product.standaloneAvailable !== false)?.id ?? ""); } }).catch(failure => { if (active) setError(failure instanceof Error ? failure.message : "Menu non disponibile."); });
    return () => { active = false; };
  }, [api, order.storeId, enabled]);
  if (!enabled || !api.additionQuote || !api.additions) return null;
  const product = store?.products.find(item => item.id === productId && item.available && item.standaloneAvailable !== false);
  function addLine(line: IndividualLine) {
    if (!store?.products.some(item => item.id === line.productId && item.available && item.standaloneAvailable !== false)) return;
    setLines(current => [...current, { ...line, quantity }]);
  }
  return <details className={styles.additions}><summary>Aggiungi prodotti a questo ordine</summary><p className={styles.small}>Puoi aggiungere prodotti fino all&apos;inizio della preparazione. L&apos;ordine originale resta invariato finché l&apos;eventuale pagamento aggiuntivo non è confermato.</p>
    {error && <p className={styles.error} role="alert">{error}</p>}
    {!pending && <><label>Prodotto da aggiungere<select value={productId} onChange={event => setProductId(event.target.value)}>{store?.products.filter(item => item.available && item.standaloneAvailable !== false).map(item => <option key={item.id} value={item.id}>{item.name} · {money(item.priceCents)}</option>)}</select></label>
      <label>Quantità da aggiungere<input type="number" min="1" max="99" step="1" value={quantity} onChange={event => setQuantity(Number(event.target.value))} /></label>
      {store && product && (product.options.length > 0 || product.meal) && <MenuLineEditor key={product.id} store={store} product={product} quantity={quantity} disabled={busy || !Number.isInteger(quantity) || quantity < 1 || quantity > 100}
        avoid={avoid} onSave={addLine} />}
      {!product?.groups?.length && !product?.meal && <button type="button" className={styles.secondary} disabled={busy || !product || !Number.isInteger(quantity) || quantity < 1 || quantity > 100}
        onClick={() => addLine({ productId, quantity, optionIds: [], notes: "" })}>Inserisci nell&apos;aggiunta</button>}
      {lines.length > 0 && <ul>{lines.map((line, index) => {
        const entry = store?.products.find(item => item.id === line.productId);
        return <li key={`${line.productId}-${index}`}>{line.quantity} × {entry?.name ?? line.productId}
          <MenuLineDetails product={entry} line={line} products={store?.products} avoid={avoid} showUnknown={Boolean(store?.menu)} />
          <button type="button" className={styles.secondary} disabled={busy} onClick={() => { setLines(current => current.filter((_, i) => i !== index)); }}>Rimuovi dall&apos;aggiunta</button>
        </li>;
      })}</ul>}
    </>}
    <OrderAdditionPayment api={api} order={order} lines={lines} products={store?.products} stripeAccount={store?.checkoutCard ?? undefined}
      onChanged={onChanged} onLocked={setBusy} onApplied={() => { setLines([]); void onChanged(); }} />
  </details>;
}
