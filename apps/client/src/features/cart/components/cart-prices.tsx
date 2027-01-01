"use client";

import type { CartPriceView, IndividualLine, IndividualStore } from "@pizzaos/domain";
import { isCatalogBundle, resolveMealComposition, resolveMenuComposition } from "@pizzaos/domain";
import { useEffect, useState } from "react";
import styles from "./cart-prices.module.css";

type PriceChange = CartPriceView["changes"][number];
const money = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });

export interface TransferPrice {
  lineIndex: number;
  name: string;
  before: number | null;
  after: number | null;
}

export function TransferPriceChanges({ prices }: {
  prices: readonly TransferPrice[];
}) {
  const changes = prices.filter(price => price.before !== price.after || price.after === null);
  if (!changes.length) return null;
  return <section className={styles.panel} aria-label="Variazioni di prezzo nel gruppo">
    <p>Controlla i prezzi del carrello condiviso prima di trasferire le tue scelte.</p>
    <ul className={styles.changes}>{changes.map(price => <li key={price.lineIndex}><strong>{price.name}</strong>
      <span>{price.before !== null && <>Prima {money.format(price.before / 100)} · </>}
        {price.after === null ? "Scelta non più disponibile" : `Nel gruppo ${money.format(price.after / 100)}`}</span></li>)}</ul>
  </section>;
}

export function cartLineUnitPrice(line: IndividualLine, store: IndividualStore | null): number | null {
  const product = store?.products.find(item => item.id === line.productId);
  if (!store || !product?.available || product.standaloneAvailable === false) return null;
  const selections = line.selections ?? line.optionIds.map(optionId => ({ optionId, quantity: 1 }));
  if (!store.menu && !product.groups && !isCatalogBundle(product)) {
    const options = selections.map(choice => product.options.find(option => option.id === choice.optionId && option.available !== false));
    return options.some(option => !option) ? null : options.reduce((total, option) => total + (option?.priceCents ?? 0), product.priceCents);
  }
  const resolved = isCatalogBundle(product)
    ? resolveMealComposition(product, line.mealSelections ?? [], store.products)
    : resolveMenuComposition(product, selections);
  return resolved.valid ? resolved.unitCents : null;
}

export function useVisibleCartRefresh(enabled: boolean, onRefresh: () => void) {
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => { if (!document.hidden) onRefresh(); };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [enabled, onRefresh]);
}

export function useCartPriceExpiry(expiresAt: string | null | undefined, onExpire: () => void): boolean {
  const [elapsed, setElapsed] = useState<string | null>(null);
  useEffect(() => {
    if (!expiresAt) return;
    const timer = setTimeout(() => {
      setElapsed(expiresAt);
      onExpire();
    }, Math.max(0, Date.parse(expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [expiresAt, onExpire]);
  return Boolean(expiresAt && elapsed === expiresAt);
}

export function CartPrices({ prices, expired = false, busy, onRenew, onReview, canReview, onClear, onRetry, reviewLink, participantName, error, noticesOnly = false }: {
  prices: CartPriceView | null;
  expired?: boolean;
  busy: boolean;
  onRenew?: () => void;
  onReview?: (change: PriceChange) => void;
  canReview?: (change: PriceChange) => boolean;
  onClear?: () => void;
  onRetry?: () => void;
  reviewLink?: string;
  participantName?: (participantId: string) => string | undefined;
  error?: string;
  noticesOnly?: boolean;
}) {
  const needsRenew = prices?.reviewRequired && (!prices.expiresAt || expired || Date.parse(prices.expiresAt) <= Date.now() || prices.changes.some(change => !change.structural));
  const changes = prices?.changes ?? [];
  if (!expired && !prices?.reviewRequired && !onRetry && !error) return null;
  return <section className={noticesOnly ? styles.notices : styles.panel} aria-label="Verifica del carrello">
    {prices?.reviewRequired && <p role="status">Alcuni prodotti o prezzi sono cambiati. Controlla il carrello prima di continuare</p>}
    {expired && !prices?.reviewRequired && !onRetry && <p role="status">Verifica del carrello in corso…</p>}
    {!prices && onRetry && <p role="status">Non è stato possibile verificare il carrello.</p>}
    {error && <p role="alert">{error}</p>}
    {changes.length > 0 && <ul className={styles.changes}>{changes.map((change, index) => {
      const person = change.participantId ? participantName?.(change.participantId) : undefined;
      return <li key={`${change.participantId ?? ""}-${change.lineIndex ?? index}-${change.productId}`}>
        <strong>{change.name}{person ? ` · ${person}` : ""}</strong>
        <span>{change.previousUnitCents !== null && <>Prima {money.format(change.previousUnitCents / 100)} · </>}
          {change.currentUnitCents === null ? "Scelta non più disponibile" : `Ora ${money.format(change.currentUnitCents / 100)}`}</span>
        {change.structural && change.currentUnitCents !== null && !needsRenew && onReview && (!canReview || canReview(change)) && <button type="button" disabled={busy} onClick={() => onReview(change)}>Conferma la modifica di {change.name}</button>}
      </li>;
    })}</ul>}
    <div className={styles.actions}>
      {needsRenew && onRenew && <button type="button" disabled={busy || changes.some(change => change.currentUnitCents === null)} onClick={onRenew}>Conferma gli aggiornamenti</button>}
      {needsRenew && onClear && <button type="button" disabled={busy} onClick={onClear}>Svuota carrello</button>}
      {reviewLink && prices?.reviewRequired && changes.some(change => change.structural || change.currentUnitCents === null) && <a href={reviewLink}>Rivedi le scelte nel carrello</a>}
      {onRetry && <button type="button" disabled={busy} onClick={onRetry}>Riprova verifica carrello</button>}
    </div>
  </section>;
}
