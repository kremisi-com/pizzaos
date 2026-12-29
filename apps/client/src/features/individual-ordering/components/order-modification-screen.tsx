"use client";

import { orderStorageKey } from "../draft";
import { PizzaLoading } from "@/features/loading";
import type { FoodPreferencesApi, IndividualApi, IndividualCart, IndividualOrder, IndividualStore } from "@pizzaos/domain";
import { useCallback, useEffect, useRef, useState } from "react";
import { CartProductRow, IndividualCartScreen } from "../../cart";
import { appendMenuLine, MealCompositionDetails, MenuCartEntry, OperationalMenu, useMenuPreferences } from "../../menu";
import { useStoreClientTheme } from "../../identity";
import { endOrderModification, readOrderModification, writeOrderModification, type OrderModificationDraft } from "../order-modification";
import { cashAdditionRecovery, OrderAdditionPayment } from "./order-addition-payment";
import styles from "./order-modification.module.css";

export function OrderModificationScreen({ api, draft, view, preferencesApi, refreshVersion = 0, blocked = false, onExit }: {
  api: IndividualApi; draft: OrderModificationDraft; view: "menu" | "cart" | "checkout" | "all";
  preferencesApi?: FoodPreferencesApi; refreshVersion?: number; blocked?: boolean; onExit: (orderId?: string) => void;
}) {
  const [cart, setCart] = useState(draft.cart);
  const [order, setOrder] = useState<IndividualOrder | null>(null);
  const [store, setStore] = useState<IndividualStore | null>(null);
  const [error, setError] = useState("");
  const [valid, setValid] = useState(false);
  const [loading, setLoading] = useState(true);
  const [locked, setLocked] = useState(false);
  const [paying, setPaying] = useState(false);
  const [savedAttempt, setSavedAttempt] = useState(false);
  const [reload, setReload] = useState(0);
  const [loadedContext, setLoadedContext] = useState("");
  const contextRevision = JSON.stringify([draft.id, refreshVersion, reload]);
  const [exiting, setExiting] = useState(false);
  const generation = useRef(0);
  const cartRef = useRef(cart);
  const endedDialog = useRef<HTMLDialogElement>(null);
  const preferences = useMenuPreferences(preferencesApi, valid ? draft.customerId : undefined);
  useStoreClientTheme(store);
  useEffect(() => {
    try { setSavedAttempt(Boolean(localStorage.getItem(orderStorageKey(`pizzaos.individual-addition-request.${draft.orderId}`)))); } catch { /* Payment retains the in-memory attempt. */ }
  }, [draft.orderId, reload, refreshVersion]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    void Promise.all([api.session(), api.orders(), api.catalog(draft.cart.storeId)]).then(async ([session, orders, catalog]) => {
      if (!active) return;
      const current = orders.find(item => item.id === draft.orderId && item.customerId === draft.customerId && item.storeId === draft.cart.storeId);
      if (session.actor?.id !== draft.customerId || !current) {
        setValid(false); setOrder(null); setStore(null); setError("Accedi con lo stesso account per riprendere la modifica ordine."); return;
      }
      const visible = current.settlement && api.publicCatalog ? await api.publicCatalog(catalog.id) : catalog;
      if (!active) return;
      setOrder(current); setStore(current.settlement ? { ...visible, cashAllowed: catalog.cashAllowed } : visible);
      setValid(true); setLoadedContext(contextRevision); setError("");
    }).catch(failure => { if (active) setError(failure instanceof Error ? failure.message : "Non è stato possibile recuperare l'ordine."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api, draft.orderId, draft.customerId, draft.cart.storeId, contextRevision, refreshVersion, reload]);
  useEffect(() => {
    function sync() {
      try {
        const current = readOrderModification(localStorage);
        if (!current || current.id !== draft.id) { setValid(false); setError("La modifica ordine è terminata. Riapri il carrello."); return; }
        cartRef.current = current.cart; setCart(current.cart);
      } catch { setValid(false); setError("Non è stato possibile recuperare la modifica ordine."); }
    }
    const storage = (event: StorageEvent) => {
      if (event.key === null || event.key === orderStorageKey("pizzaos.order-modification.v1")) sync();
      if (event.key === orderStorageKey(`pizzaos.individual-addition-request.${draft.orderId}`)) setReload(value => value + 1);
    };
    window.addEventListener("storage", storage); window.addEventListener("focus", sync);
    return () => { window.removeEventListener("storage", storage); window.removeEventListener("focus", sync); };
  }, [draft.id, draft.orderId]);
  const refresh = useCallback(async () => { setReload(value => value + 1); }, []);
  const recovering = savedAttempt || Boolean(order?.additions?.some(item => !item.applied && ["requires_action", "processing"].includes(item.payment)));
  const ended = valid && !loading && loadedContext === contextRevision && !recovering && !paying
    && Boolean(order && !["awaiting_acceptance", "awaiting_customer", "accepted"].includes(order.status));
  useEffect(() => {
    const dialog = endedDialog.current;
    if (!ended || !dialog) return;
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute("open", "");
    dialog.querySelector<HTMLButtonElement>("button")?.focus();
  }, [ended]);
  const cashAdditionBlocked = order?.method === "cash" && store?.cashAllowed === false;
  const editable = valid && !loading && loadedContext === contextRevision && !error && !blocked && !recovering && !cashAdditionBlocked
    && Boolean(order && !order.simulatedCard && ["awaiting_acceptance", "awaiting_customer", "accepted"].includes(order.status));
  function change(next: IndividualCart) {
    if (!editable || locked) return;
    try { writeOrderModification(localStorage, { ...draft, cart: next }); cartRef.current = next; setCart(next); generation.current++; }
    catch (failure) { setValid(false); setError(failure instanceof Error ? failure.message : "Non è stato possibile salvare le scelte."); }
  }
  function exit(applied = false) {
    try { endOrderModification(localStorage, draft.id); setExiting(true); if (applied) onExit(draft.orderId); else onExit(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Non è stato possibile uscire dalla modifica ordine."); }
  }
  function currentModification(): boolean {
    try {
      const current = readOrderModification(localStorage);
      if (current?.id === draft.id && current.customerId === draft.customerId && JSON.stringify(current.cart.lines) === JSON.stringify(cartRef.current.lines)) return true;
    } catch { /* An unverifiable composition must be reopened before sending. */ }
    setValid(false); setError("La modifica ordine è cambiata. Riapri il carrello prima di continuare."); return false;
  }
  const context = <div className={styles.context}>
    {cashAdditionBlocked && !recovering && <p role="status">Per questo ordine non è più possibile aggiungere prodotti.</p>}
    {view !== "cart" && view !== "all" && <strong>Modifica ordine</strong>}
    <p>I prodotti già inviati restano invariati. Puoi aggiungere prodotti fino all&apos;inizio della preparazione; l&apos;eventuale pagamento aggiuntivo deve essere confermato.</p>
    <button type="button" disabled={exiting || paying} onClick={() => exit()}>Annulla modifica ordine</button>
  </div>;
  const checkoutHeader = <header className={styles.checkoutHeader}>
    <a className={styles.backLink} href="/ordina/carrello">← Carrello</a>
    <h1>Modifica ordine</h1>
    <p>I prodotti già inviati restano invariati.</p>
    <button className={styles.cancelLink} type="button" disabled={exiting || paying} onClick={() => exit()}>Annulla modifica ordine</button>
  </header>;
  const purchased = order && valid ? <section className={styles.purchased} aria-label="Prodotti già inviati">
    <h2>Riepilogo ordine</h2><p>I prodotti già inviati non possono essere modificati.</p>
    {order.quote.lines.map((line, index) => <CartProductRow key={`${line.productId}-${index}`} name={line.name}
      title={`${line.quantity} × ${line.name}`} quantity={line.quantity} amount={line.quantity * line.unitCents}
      details={<>{line.notes && <p>{line.notes}</p>}<MealCompositionDetails composition={line.composition} />
        {Boolean(line.composition?.choices.length) && <p>{line.composition?.choices.map(choice => `${choice.quantity} × ${choice.name}`).join(", ")}</p>}</>} />)}
  </section> : null;

  if (ended) return <main className={styles.page}>
    <dialog ref={endedDialog} className={styles.endedDialog} aria-labelledby="modification-ended-title" aria-describedby="modification-ended-description"
      onCancel={event => { event.preventDefault(); exit(); }}>
      <h2 id="modification-ended-title">{order?.status === "cancelled" ? "Ordine annullato" : "Ordine non più modificabile"}</h2>
      <p id="modification-ended-description">{order?.status === "cancelled" ? "L’ordine è stato annullato" : "La preparazione dell’ordine è già iniziata o l’ordine è concluso"} e non è più possibile modificarlo. La modifica ordine viene annullata e tornerai al carrello standard.</p>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <button className={styles.link} type="button" disabled={exiting} onClick={() => exit()}>Torna al carrello</button>
    </dialog>
  </main>;

  return <main className={styles.page}>
    {view === "checkout" && <div className={styles.content}>{checkoutHeader}</div>}
    {view === "menu" && <div className={styles.content}>{context}</div>}
    {loading && <PizzaLoading label={"Caricamento dell'ordine…"} />}
    {error && <div className={styles.content}><p className={styles.error} role="alert">{error}</p><button type="button" onClick={() => setReload(value => value + 1)}>Riprova</button></div>}
    {blocked && <p className={styles.content} role="alert">Concludi il flusso del gruppo prima di modificare l&apos;ordine.</p>}
    {order && valid && !["awaiting_acceptance", "awaiting_customer", "accepted"].includes(order.status) && <p className={styles.content} role="status">L&apos;ordine non consente più aggiunte. Puoi tornare al carrello standard.</p>}
    {recovering && order && view !== "checkout" && <div className={styles.content}>
      <p className={styles.notice}>{order.method === "cash" ? cashAdditionRecovery.notice : "Pagamento dell'aggiunta in verifica. Non inviare un'altra aggiunta."}</p>
      <a className={styles.link} href="/ordina/checkout">{order.method === "cash" ? cashAdditionRecovery.action : "Recupera pagamento aggiunta"}</a>
    </div>}
    {(view === "cart" || view === "all") && <IndividualCartScreen cart={cart} store={store} avoid={preferences.avoid} disabled={!editable || locked}
      onChange={change} modification={{ header: context, purchased, purchasedCount: order?.quote.lines.reduce((sum, line) => sum + line.quantity, 0) ?? 0 }} />}
    {(view === "menu" || view === "all") && <div className={styles.content} id="il-menu"><h1>Il menu</h1>
      {store && valid && <OperationalMenu store={store} preferences={preferences} disabled={!editable || locked}
        onAdd={line => change({ ...cartRef.current, lines: appendMenuLine(cartRef.current.lines, line) })} />}
      <MenuCartEntry count={cart.lines.reduce((sum, line) => sum + line.quantity, 0) + (order?.quote.lines.reduce((sum, line) => sum + line.quantity, 0) ?? 0)} />
    </div>}
    {(view === "checkout" || view === "all") && <div className={`${styles.content} ${styles.checkoutContent}`}>
      {view === "all" && <a className={styles.backLink} href="/ordina/carrello">← Carrello</a>}
      {order && !order.simulatedCard && valid && <OrderAdditionPayment api={api} order={order} lines={cart.lines} products={store?.products} stripeAccount={store?.checkoutCard ?? undefined} disabled={!editable}
        dock={view === "checkout"}
        revision={JSON.stringify([refreshVersion, generation.current, store?.products, store?.menu])} onChanged={refresh} onLocked={setLocked} onBusyChange={setPaying} beforeSubmit={currentModification} onApplied={() => exit(true)} />}
    </div>}
  </main>;
}
