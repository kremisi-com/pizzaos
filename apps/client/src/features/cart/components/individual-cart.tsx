"use client";

import { OrderNoteLabel, OrderNoteInput } from "@pizzaos/ui";
import { PizzaLoading } from "@/features/loading";
import Link from "next/link";
import { isCatalogBundle, resolveMealComposition, resolveMenuComposition } from "@pizzaos/domain";
import type { ReactNode } from "react";
import type { CartPriceView, IndividualCart, IndividualStore, StorePromotionsClientApi } from "@pizzaos/domain";
import { PromotionLineEditor, usePromotionLineContexts, promotionPreviewCatalog, promotionUnitPrice } from "../../store-promotions";
import { MenuLineDetails, MenuLineEditor } from "../../menu";
import { CartProductRow } from "./cart-product-row";
import { OrderActionDock } from "./order-action-dock";
import styles from "./cart-screen.module.css";

import liveStyles from "./operational-cart.module.css";

const money = (cents: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(cents / 100);

export function IndividualCartScreen({ cart, store, avoid, disabled, onChange, modification, storePromotionsApi, refreshVersion = 0, pricing, priceTimer, checkoutBlocked = false, lineAmounts }: {
  cart: IndividualCart; store: IndividualStore | null; avoid: string[]; disabled: boolean;
  onChange: (cart: IndividualCart) => void;
  modification?: { header: ReactNode; purchased: ReactNode; purchasedCount: number };
  storePromotionsApi?: StorePromotionsClientApi; refreshVersion?: number;
  pricing?: ReactNode; priceTimer?: ReactNode; checkoutBlocked?: boolean;
  lineAmounts?: CartPriceView["lineAmounts"];
}) {
  const contexts = usePromotionLineContexts(storePromotionsApi, cart.storeId, cart.lines, refreshVersion);
  if (!store || store.id !== cart.storeId) return <PizzaLoading label="Caricamento del menu…" />;

  const rows = cart.lines.map((line, index) => {
    const context = line.promotionActivationId ? contexts[line.promotionActivationId] : undefined;
    const catalog = context ? promotionPreviewCatalog(context.catalog, context.promotion) : store;
    const product = catalog?.products.find(item => item.id === line.productId);
    const preview = product && (isCatalogBundle(product)
      ? resolveMealComposition(product, line.mealSelections ?? [], catalog?.products ?? [])
      : resolveMenuComposition(product, line.selections ?? line.optionIds.map(optionId => ({ optionId, quantity: 1 }))));
    const confirmed = lineAmounts?.find(item => item.lineIndex === index);
    return { line, index, product, catalog, context, amount: confirmed ? confirmed.unitCents === null ? null : confirmed.unitCents * line.quantity
      : line.promotionActivationId && !context ? null : preview
      ? (context ? promotionUnitPrice(context.catalog, context.promotion, preview.unitCents) : preview.unitCents) * line.quantity : null };
  });
  const subtotal = rows.every(row => row.amount !== null) ? rows.reduce((sum, row) => sum + (row.amount ?? 0), 0) : null;
  const count = cart.lines.reduce((sum, line) => sum + line.quantity, 0);
  const visibleCount = count + (modification?.purchasedCount ?? 0);
  function remove(index: number) { onChange({ ...cart, lines: cart.lines.filter((_, i) => i !== index) }); }
  function quantity(index: number, next: number) {
    if (next === 0) remove(index);
    else if (next > 0 && next <= 100) onChange({ ...cart, lines: cart.lines.map((line, i) => i === index ? { ...line, quantity: next } : line) });
  }

  return <div className={`${styles.screen} ${liveStyles.screen} ${!visibleCount && !modification ? liveStyles.emptyScreen : ""}`}>
    <header className={styles.hero}>
      <div className={styles.heroTopRow}><Link className={styles.backButton} href="/ordina#il-menu">← Menu</Link></div>
      <div className={liveStyles.titleRow}>
        <h1 className={styles.heroTitle}>{modification ? "Modifica ordine" : "Carrello"}</h1>
        {priceTimer}
      </div>
      {modification ? modification.header : <p className={styles.heroCopy}>Rivedi prodotti, quantità e totale prima del checkout.</p>}
      {visibleCount > 0 && <div className={styles.itemCount}>{visibleCount} {visibleCount === 1 ? "prodotto" : "prodotti"}</div>}
    </header>
    {pricing}
    {modification?.purchased}
    {!count ? <div className={styles.emptyState}>
      {!modification && <p className={styles.emptyLead}>Carrello vuoto</p>}<p className={styles.emptyCopy}>{modification ? "Puoi aggiungere prodotti fino all'inizio della preparazione." : "Apri il menu e personalizza una pizza per iniziare il checkout."}</p>
      <Link className={styles.menuLink} href="/ordina#il-menu">Sfoglia il menu →</Link>
    </div> : <>
      <section className={styles.itemsSection} aria-label="Prodotti nel carrello">
        {rows.map(({ line, index, product, amount, catalog, context }) => {
          const name = product?.name ?? "Prodotto non più nel menu";
          return <CartProductRow key={line.promotionActivationId ?? `${line.productId}-${index}`} name={name} quantity={line.quantity} amount={amount} disabled={disabled}
            onQuantity={line.promotionActivationId ? undefined : next => quantity(index, next)} onRemove={() => remove(index)} details={<>
              {line.promotionActivationId && <p>{context?.promotion.title ?? "Promozione attivata"}</p>}
              <MenuLineDetails product={product} line={line} products={catalog?.products} avoid={avoid} showUnknown={Boolean(store?.menu)} />
              {line.notes && <p className={styles.itemNotes}>{line.notes}</p>}
            </>}>
            {line.promotionActivationId && storePromotionsApi && <PromotionLineEditor api={storePromotionsApi} storeId={cart.storeId} line={line} disabled={disabled} avoid={avoid} onSave={next => onChange({ ...cart, lines: cart.lines.map((item, i) => i === index ? next : item) })} />}
            {!line.promotionActivationId && store && product && (product.options.length > 0 || product.meal || line.optionIds.length > 0 || Boolean(line.selections?.length)) && <MenuLineEditor className={styles.removeButton} store={store} product={product} line={line} avoid={avoid} disabled={disabled}
              onSave={next => onChange({ ...cart, lines: cart.lines.map((item, i) => i === index ? next : item) })} />}
            <OrderNoteLabel>Note per {name}<OrderNoteInput maxLength={500} disabled={disabled} value={line.notes} onChange={event => onChange({ ...cart, lines: cart.lines.map((item, i) => i === index ? { ...item, notes: event.target.value } : item) })} /></OrderNoteLabel>
          </CartProductRow>;
        })}
      </section>
      <section className={styles.summarySection} aria-labelledby="cart-summary-title">
        <h2 id="cart-summary-title" className={styles.summaryTitle}>Riepilogo ordine</h2>
        <div className={styles.summaryGrid}><p>{modification ? "Da aggiungere" : "Subtotale"}</p><p>{subtotal === null ? "—" : money(subtotal)}</p></div>
        <p className={styles.heroCopy}>{modification ? "L'ordine originale resta invariato finché l'eventuale pagamento aggiuntivo non è confermato." : "Consegna, disponibilità e totale saranno verificati al checkout."}</p>
        {!modification && <div className={styles.summaryActions}>
          <button className={styles.clearCartButton} type="button" disabled={disabled} onClick={() => onChange({ ...cart, lines: [], notes: "", deliveryInstructions: undefined, benefits: undefined })}>Svuota carrello</button>
        </div>}
      </section>
      <OrderActionDock label={modification ? "Da aggiungere" : "Totale stimato"} amount={subtotal}>
        {checkoutBlocked ? <button type="button" disabled>Vai al checkout →</button>
          : <Link href="/ordina/checkout" data-testid="cart-checkout-link">Vai al checkout →</Link>}
      </OrderActionDock>
    </>}
  </div>;
}
