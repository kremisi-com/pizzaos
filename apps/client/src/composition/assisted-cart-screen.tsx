"use client";

import type { AssistedCartPreview, IndividualCart } from "@pizzaos/domain";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { copyIndividualCart, readCheckoutAttempt, readIndividualDraft, readOrderModification, writeIndividualDraft } from "@/features/individual-ordering";
import { PizzaLoading } from "@/features/loading";
import { createGroupOrderingApi } from "./api/group-ordering-api";
import { createIndividualApi, IndividualApiError, readAssistedCart } from "./api/individual-api";
import styles from "./assisted-cart.module.css";

const individual = createIndividualApi();
const groups = createGroupOrderingApi();
const money = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
const signature = (cart: IndividualCart | null) => JSON.stringify(cart && copyIndividualCart(cart));

type View =
  | { status: "loading" }
  | { status: "error"; code: string }
  | { status: "ready"; preview: AssistedCartPreview; current: IndividualCart | null };

export function AssistedCartScreen({ id }: { id: string }) {
  const router = useRouter();
  const [view, setView] = useState<View>({ status: "loading" });
  const [readVersion, setReadVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; href?: string; link?: string }>();
  const operation = useRef<AbortController | null>(null);

  useEffect(() => {
    const request = new AbortController();
    void readAssistedCart(id, request.signal).then(preview => {
      if (!request.signal.aborted) setView({ status: "ready", preview, current: readIndividualDraft(localStorage) });
    }).catch(error => {
      if (!request.signal.aborted) setView({ status: "error", code: error instanceof IndividualApiError ? error.code : "service_unavailable" });
    });
    return () => { request.abort(); operation.current?.abort(); };
  }, [id, readVersion]);

  async function adopt() {
    if (view.status !== "ready" || operation.current) return;
    const pending = new AbortController();
    operation.current = pending;
    setBusy(true);
    setFeedback(undefined);
    try {
      const { preview, current } = view;
      const [context, orders] = await Promise.all([groups.context(preview.cart.storeId), individual.orders()]);
      const fresh = await readAssistedCart(id, pending.signal);
      if (pending.signal.aborted) return;
      if (readCheckoutAttempt(localStorage) || orders.some(order =>
        (order.status === "pending_payment" && (order.payment === "requires_action" || order.payment === "processing"))
        || order.additions?.some(item => !item.applied && (item.payment === "requires_action" || item.payment === "processing")))) {
        setFeedback({ message: "Prima recupera il pagamento in corso.", href: "/ordina/checkout", link: "Recupera pagamento" });
        return;
      }
      if (context.activeId || context.conflicts?.length || readOrderModification(localStorage)) {
        setFeedback({ message: "Hai un carrello di gruppo o una modifica d’ordine in corso.", href: "/ordina/carrello", link: "Apri il carrello attuale" });
        return;
      }
      const latest = readIndividualDraft(localStorage);
      if (signature(latest) !== signature(current)) {
        setView({ status: "ready", preview: fresh, current: latest });
        setFeedback({ message: "Il carrello attuale è cambiato. Controlla prima di continuare." });
        return;
      }
      writeIndividualDraft(localStorage, fresh.cart);
      router.replace("/ordina/carrello");
    } catch (error) {
      if (pending.signal.aborted) return;
      if (error instanceof IndividualApiError && ["unauthorized", "not_found"].includes(error.code)) {
        setView({ status: "error", code: error.code });
      } else {
        setFeedback({ message: "Impossibile aprire il carrello. Controlla il carrello attuale o riprova." });
      }
    } finally {
      if (operation.current === pending) operation.current = null;
      if (!pending.signal.aborted) setBusy(false);
    }
  }

  if (view.status === "loading") return <PizzaLoading label="Caricamento carrello" />;
  if (view.status === "error") {
    const returnTo = `/ordina/carrello/assistito/${id}`;
    return <section className={styles.page}>
      <h1>Carrello</h1>
      {view.code === "unauthorized" ? <>
        <p>Accedi con lo stesso account PizzaOS che hai collegato a ChatGPT.</p>
        <a href={`/accesso?ritorno=${encodeURIComponent(returnTo)}`}>Accedi</a>
      </> : view.code === "not_found" ? <>
        <p>Il carrello è scaduto o non è disponibile per questo account.</p>
        <a href="/ordina">Apri il menu</a>
      </> : <>
        <p>Impossibile caricare il carrello.</p>
        <button type="button" onClick={() => { setView({ status: "loading" }); setReadVersion(value => value + 1); }}>Riprova</button>
      </>}
    </section>;
  }

  const { preview, current } = view;
  const replacesCart = Boolean(current?.lines.length);
  return <section className={styles.page} data-clarity-mask="true">
    <h1>Carrello preparato con ChatGPT</h1>
    <p>{preview.cart.mode === "pickup" ? "Ritiro" : "Consegna · Inserirai l’indirizzo al checkout"}</p>
    <ul className={styles.lines}>
      {preview.lines.map((line, index) => <li key={index}>
        <span>{line.quantity} × {line.name}</span><span>{money.format(line.quantity * line.unitCents / 100)}</span>
      </li>)}
    </ul>
    <p className={styles.subtotal}><span>Subtotale prodotti</span><strong>{money.format(preview.subtotalCents / 100)}</strong></p>
    <p>Prezzi e disponibilità saranno verificati prima della conferma.</p>
    {replacesCart && <p>Hai già {current?.lines.reduce((sum, line) => sum + line.quantity, 0)} prodotti nel carrello. Puoi sostituirli o mantenere il carrello attuale.</p>}
    {feedback && <p role="status">{feedback.message} {feedback.href && <a href={feedback.href}>{feedback.link}</a>}</p>}
    <div className={styles.actions}>
      <button type="button" disabled={busy} onClick={() => void adopt()}>{replacesCart ? "Sostituisci carrello" : "Usa questo carrello"}</button>
      <a href="/ordina/carrello">Apri il carrello attuale</a>
    </div>
  </section>;
}
