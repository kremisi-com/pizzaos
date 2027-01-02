"use client";

import { collectionMethods } from "../../collection-methods";

import { formatOrderWindow, fulfillmentWindow } from "@pizzaos/domain";
import type { DeliveryDispatchOptionsApi, GroupOperationalOrder, IndividualAction, IndividualOrder, IndividualOrderAction } from "@pizzaos/domain";
import { useCallback, useEffect, useState } from "react";
import styles from "./operational-order-details.module.css";
import { OperationalGroupPayments, type RefundGroup } from "./operational-group-orders";
import { DeliveryDispatchDialog } from "./delivery-dispatch-dialog";

const currency = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
export const money = (cents: number) => currency.format(cents / 100);
export const statusLabels: Record<IndividualOrder["status"], string> = {
  pending_payment: "Pagamento in corso", awaiting_acceptance: "Da accettare", awaiting_customer: "In attesa del cliente", accepted: "Accettato", preparing: "In preparazione", ready: "Pronto", out_for_delivery: "In consegna", completed: "Completato", cancelled: "Annullato"
};
const paymentLabels: Record<IndividualOrder["payment"], string> = {
  requires_action: "Autenticazione carta da completare", processing: "Pagamento in verifica", failed: "Pagamento fallito", paid: "Carta pagata", cash_due: "Contanti da incassare", cash_paid: "Contanti incassati", refund_pending: "Rimborso in attesa", refunded: "Rimborsato", refund_failed: "Rimborso fallito: intervento necessario"
};
function baseAmount(order: IndividualOrder) {
  if (order.settlement) return order.settlement.remainingCents;
  // Cash edits replace the amount due. Only card additions have separate charges.
  if (order.method !== "card") return order.quote.totalCents;
  return order.quote.totalCents - (order.additions ?? [])
    .reduce((sum, item) => sum + (item.applied ? item.deltaCents : 0), 0);
}

export function paymentLabel(order: IndividualOrder): string {
  if (order.operator && order.quote.totalCents === 0) return money(0);
  if (order.simulatedCard && order.payment === "refunded") return "Rimborso simulato";
  if (order.method === "cash" && (order.payment === "paid" || order.payment === "cash_paid" || order.payment === "cash_due")) {
    if (order.status === "cancelled") return "Nessun incasso dovuto";
    const simulated = order.simulatedCard && order.settlement?.prepaidCents;
    const cash = order.settlement
      ? order.payment === "cash_paid" ? order.quote.totalCents - order.settlement.prepaidCents : order.settlement.cashDueCents
      : order.quote.totalCents;
    if (cash === 0) return simulated ? "Quote simulate" : "Saldo iniziale zero";
    const label = order.payment === "cash_paid" ? paymentLabels.cash_paid : order.operator ? "Da incassare" : paymentLabels.cash_due;
    return simulated ? "Quote simulate · " + label : label;
  }
  if (order.simulatedCard && order.payment === "paid") return "Pagamento simulato";
  if (order.payment === "paid" && baseAmount(order) === 0) return "Saldo iniziale zero";
  if (order.method === "external") {
    const status = order.payment === "paid" ? "Incassato" : paymentLabels[order.payment];
    return `Pagamento elettronico esterno · ${status}`;
  }
  return paymentLabels[order.payment];
}
const actionLabels: Record<IndividualOrderAction, string> = { accept: "Accetta ordine", wait_for_customer: "Attendi risposta cliente", cancel: "Annulla ordine", prepare: "Inizia preparazione", ready: "Segna pronto", dispatch: "Avvia consegna", complete: "Completa ordine", retry_refund: "Riprova rimborso" };
function availableActions(order: IndividualOrder, workManaged: boolean): IndividualOrderAction[] {
  const actions: IndividualOrderAction[] = [];
  if (order.status === "awaiting_acceptance" || order.status === "awaiting_customer") actions.push("accept", "cancel");
  if (order.status === "accepted") actions.push(...(workManaged ? [] : ["prepare"] as const), "cancel");
  if (order.status === "preparing") actions.push(...(workManaged ? [] : ["ready"] as const), "cancel");
  if (order.status === "ready") actions.push(order.cart.mode === "delivery" ? "dispatch" : "complete", "cancel");
  if (order.status === "out_for_delivery") actions.push("complete", "cancel");
  if (order.status === "cancelled" && (order.payment === "refund_failed" || order.additions?.some(item => item.payment === "refund_failed"))) actions.push("retry_refund");
  return actions;
}

export function OperationalOrderDetails({ onEdit, order, group, timeZone, busy, action, onRefund, dispatchApi, dispatchVersion = 0, workManaged = false, boardHref }: {
  onEdit?: (order: IndividualOrder) => void;
  order: IndividualOrder;
  group?: GroupOperationalOrder;
  timeZone?: string;
  busy: boolean;
  action: (orderId: string, input: IndividualAction) => Promise<void>;
  onRefund?: RefundGroup;
  dispatchApi?: DeliveryDispatchOptionsApi;
  dispatchVersion?: number;
  workManaged?: boolean;
  boardHref?: string;
}) {
  const [missing, setMissing] = useState<string[]>([]);
  const [clock, setClock] = useState(Date.now);
  const [selectingRider, setSelectingRider] = useState(false);
  const closeDispatch = useCallback(() => setSelectingRider(false), []);
  useEffect(() => {
    if (!order.acceptanceDeadline || order.status !== "awaiting_acceptance") return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [order.acceptanceDeadline, order.status]);

  const seconds = order.acceptanceDeadline ? Math.max(0, Math.ceil((Date.parse(order.acceptanceDeadline) - clock) / 1000)) : null;
  const isNew = order.status === "awaiting_acceptance";
  const isWaiting = order.status === "awaiting_customer";
  const orderClass = isWaiting ? styles.waiting : isNew ? styles.newOrder : "";
  const benefits = order.quote.promotions;
  const products = new Map(order.quote.lines.map(line => [line.productId, line.name]));
  const window = fulfillmentWindow(order);
  const canAccept = seconds !== 0 && !order.additions?.some(item => !item.applied && ["processing", "requires_action"].includes(item.payment));
  return <article aria-label="Dettaglio ordine" className={`${styles.order} ${orderClass}`}>
    <div className={styles.headingRow}>
      <div><p className={styles.small}>Ordine {order.id}</p><h3>{statusLabels[order.status]}</h3></div>
      <strong>{money(order.quote.totalCents)}</strong>
    </div>
    <p>{order.contact.name && <><strong>{order.contact.name}</strong> · </>}{order.cart.mode === "delivery" ? "Consegna" : "Ritiro"} · {formatOrderWindow(window.slotStartsAt, window.slotEndsAt, window.slotTimeZone ?? timeZone)}</p>
    {order.cart.address && <p>{order.cart.address.text}</p>}<p className={order.payment === "refund_failed" ? styles.refundError : styles.small}>{paymentLabel(order)}</p>
    {order.settlement && <div className={styles.notice} aria-label="Riepilogo pagamenti del gruppo">
      <p>Gruppo {order.settlement.groupId}</p>
      <p>Quote anticipate {money(order.settlement.prepaidCents)} · Saldo iniziale {money(order.settlement.remainingCents)}</p>
      <p>{order.simulatedCard ? "Totale con simulazioni:" : "Già pagato:"} {money(order.settlement.paidCents)} (prima dei rimborsi) · {order.status === "cancelled" ? "Nessun incasso dovuto" : <>Contanti da incassare: {money(order.settlement.cashDueCents)}</>}</p>
      {order.settlement.refundedCents > 0 && <p>Rimborsato: {money(order.settlement.refundedCents)}</p>}
      {order.settlement.refundPendingCents > 0 && <p>Rimborso in attesa: {money(order.settlement.refundPendingCents)}</p>}
      {order.settlement.refundFailedCents > 0 && <p className={styles.refundError}>Rimborso fallito: {money(order.settlement.refundFailedCents)}</p>}
    </div>}
    {group && onRefund && <OperationalGroupPayments orderStatus={order.status} group={group} busy={busy} onRefund={onRefund} />}
    {!order.settlement && order.method === "card" && Boolean(order.additions?.length) && <p className={styles.small}>Importo iniziale {money(baseAmount(order))}</p>}
    {order.additions?.map(addition => <p key={addition.id} className={addition.payment === "refund_failed" ? styles.refundError : styles.small}>Aggiunta {money(addition.deltaCents)} · {addition.applied ? "Applicata" : "Non applicata"} · {addition.method === "cash" && (addition.payment === "cash_due" || addition.payment === "cash_paid") ? "Contanti · verifica il totale corrente" : paymentLabels[addition.payment]}</p>)}
    {isNew && seconds !== null && <p className={styles.countdown} role="timer">{seconds > 0 ? `Accetta entro ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : "Tempo scaduto: annullamento in verifica"}</p>}
    {isWaiting && <p className={styles.notice}>Attesa senza scadenza. Scorte e fascia restano riservate fino alla risoluzione manuale.</p>}
    <ul>{order.quote.lines.map((line, index) => <li key={`${line.productId}-${index}`}>
      <strong>{line.quantity} × {line.name}</strong>
      <p className={styles.small}>Prezzo unitario {money(line.unitCents)}
        {line.promotion && <> · {line.promotion.title} (sconto già incluso di {money(line.promotion.discountCents)} per prodotto)</>}
        {!benefits ? <> · Netto riga {money(line.unitCents * line.quantity)}</>
          : benefits.lines[index]?.productId === line.productId
            ? <> · Netto riga {money(benefits.lines[index].netCents)}</>
            : <> · Netto riga da verificare</>}
      </p>
      {line.composition && <>
        {line.composition.mealSteps?.map(step => <div key={`${step.stepId}:${step.productId}`} className={styles.small}>
          <strong>{step.name}: {(step.quantity ?? 1) > 1 ? `${step.quantity} × ` : ""}{step.productName}</strong>{step.priceCents !== 0 && ` (${step.priceCents > 0 ? "+" : ""}${money(step.priceCents * (step.quantity ?? 1))})`}
          {step.composition.choices.length > 0 && <p>{step.composition.choices.map(choice => choice.name).join(" · ")}</p>}
          {step.composition.ingredients.length > 0 && <p>Ingredienti · {step.composition.ingredients.join(", ")}</p>}
          {step.notes && <p>Note cucina: {step.notes}</p>}
        </div>)}
        {line.composition.choices.length > 0 && <p>{line.composition.choices.map(choice => (
          choice.quantity > 1 ? `${choice.quantity} × ${choice.name}` : choice.name
        )).join(" · ")}</p>}
        {line.composition.ingredients.length > 0 && <p className={styles.small}>Ingredienti · {line.composition.ingredients.join(", ")}</p>}
        {line.composition.contains.length > 0 && <p className={styles.small}>Contiene {line.composition.contains.join(", ")}</p>}
        {line.composition.mayContain.length > 0 && <p className={styles.small}>Può contenere {line.composition.mayContain.join(", ")}</p>}
        {!line.composition.foodComplete && <p className={styles.small}>Informazioni allergeni da verificare</p>}
        {line.composition.extraDiscountCents > 0 && <p className={styles.small}>Sconto extra per prodotto · −{money(line.composition.extraDiscountCents)}</p>}
      </>}
      {line.notes && <p>{line.notes}</p>}
    </li>)}</ul>
    <details>
      <summary>Dati per la cassa</summary>
      <p>Ordine creato il {new Date(order.createdAt).toLocaleString("it-IT", { timeZone: timeZone ?? "Europe/Rome" })}</p>
      {order.providerIntentId && <p>Pagamento Stripe {order.providerIntentId}</p>}
      {order.refundId && <p>Rimborso Stripe {order.refundId}</p>}
      {order.additions?.map(item => item.providerIntentId && <p key={item.id}>Aggiunta {money(item.deltaCents)} · {item.providerIntentId}{item.refundId && <> · Rimborso {item.refundId}</>}</p>)}
      <p>Prodotti netti {money(order.quote.subtotalCents)} · Consegna {money(order.quote.deliveryCents)}</p>
      <strong>Totale ordine {money(order.quote.totalCents)}</strong>
      <p className={styles.small}>Per le aggiunte fa fede il totale corrente. Verifica gli incassi e i rimborsi prima di emettere i documenti con il sistema della pizzeria.</p>
    </details>
    {benefits && <div className={styles.notice} aria-label="Benefici applicati all'ordine">
      <p>Prodotti prima degli sconti sull’ordine {money(benefits.originalSubtotalCents)}</p>
      {benefits.membership && <p>Piano {benefits.membership.name} · −{money(benefits.membership.discountCents)}</p>}
      {benefits.coupons.map(coupon => <p key={coupon.id}>Coupon {coupon.code}: −{money(coupon.discountCents)}</p>)}
      {benefits.rewardDiscountCents > 0 && <p>Premio fedeltà: −{money(benefits.rewardDiscountCents)} ({benefits.redeemedPoints} {benefits.redeemedPoints === 1 ? "punto" : "punti"})</p>}
      {order.quote.flexibleDiscountCents !== undefined && <p>Orario flessibile · −{money(order.quote.flexibleDiscountCents)}</p>}
      <strong>Totale netto ordine: {money(order.quote.totalCents)}</strong>
    </div>}
    {order.notes && <p className={styles.notes}>Note del cliente: {order.notes}</p>}
    <div className={styles.contacts}>{order.contact.email && <a href={`mailto:${order.contact.email}?subject=${encodeURIComponent(`Ordine ${order.id}`)}`}>Scrivi email</a>}{order.contact.phone && <a href={`https://wa.me/${order.contact.phone.replace(/[^0-9]/g, "")}?text=${encodeURIComponent(`Ti contattiamo per il tuo ordine ${order.id}.`)}`} target="_blank" rel="noreferrer">Apri WhatsApp</a>}</div>
    {isNew && <details>
      <summary>Articolo non disponibile?</summary>
      <fieldset>
        <legend>Seleziona i prodotti da discutere con il cliente</legend>
        {Array.from(products, ([id, name]) => <label className={styles.check} key={id}>
          <input type="checkbox" checked={missing.includes(id)} onChange={event => {
            setMissing(event.target.checked ? [...missing, id] : missing.filter(productId => productId !== id));
          }} />{name}
        </label>)}
      </fieldset>
      <p className={styles.small}>Contatta il cliente via email o WhatsApp. Se concordate un&apos;alternativa, annulla questo ordine: il cliente ricrea il carrello e invia un nuovo pagamento.</p>
      <button className={styles.secondary} type="button" disabled={busy || missing.length === 0}
        onClick={() => void action(order.id, { action: "wait_for_customer", unavailableProductIds: missing })}>Attendi risposta cliente</button>
    </details>}
    <div className={styles.actions}>
      {onEdit && ["accepted", "preparing"].includes(order.status) && <button type="button" className={styles.secondary}
        disabled={busy} onClick={() => onEdit(order)}>Modifica ordine</button>}
      {workManaged && boardHref && ["accepted", "preparing"].includes(order.status) && <a className={styles.boardLink} href={boardHref} aria-label="Apri la Visualizzazione Operativa per questo ordine">Visualizzazione Operativa</a>}
      {availableActions(order, workManaged).map(kind => kind === "dispatch"
      ? <button key={kind} type="button" aria-haspopup="dialog" disabled={busy || !dispatchApi}
        onClick={() => setSelectingRider(true)}>{actionLabels[kind]}</button>
      : kind === "cancel" && order.method === "external" && order.quote.totalCents > 0
      ? <ExternalCancellation key={JSON.stringify([order.id, order.revision, order.quote.totalCents])}
          order={order} busy={busy} action={action} />
      : kind === "complete" && order.operator && order.payment === "cash_due"
      ? collectionMethods(order.operator.cashOnly).map(method => <button key={method} type="button" disabled={busy}
          onClick={() => void action(order.id, { action: "complete", collection: { method, expectedRevision: order.revision } })}>
          {actionLabels.complete} · {method === "cash" ? "Contanti" : "Pagamento elettronico esterno"}
        </button>)
      : <button key={kind} type="button" className={kind === "cancel" ? styles.danger : kind === "retry_refund" ? styles.secondary : undefined}
        disabled={busy || (kind === "accept" && !canAccept)} onClick={() => void action(order.id, { action: kind })}>{actionLabels[kind]}</button>)}</div>
    {selectingRider && dispatchApi && <DeliveryDispatchDialog api={dispatchApi} orderId={order.id} refreshVersion={dispatchVersion}
      busy={busy} onDispatch={action} onClose={closeDispatch} />}
  </article>;
}

function ExternalCancellation({ order, busy, action }: {
  order: IndividualOrder;
  busy: boolean;
  action: (orderId: string, input: IndividualAction) => Promise<void>;
}) {
  const [returned, setReturned] = useState(false);
  const amountCents = order.quote.totalCents;
  return <details>
    <summary>{actionLabels.cancel}</summary>
    <label className={styles.check}>
      <input type="checkbox" checked={returned} disabled={busy} onChange={event => setReturned(event.target.checked)} />
      Ho già restituito {money(amountCents)} con il pagamento elettronico esterno.
    </label>
    <button type="button" className={styles.danger} disabled={busy || !returned}
      onClick={() => void action(order.id, { action: "cancel",
        externalReturn: { confirmed: true, amountCents, expectedRevision: order.revision } })}>
      Conferma annullamento
    </button>
  </details>;
}
