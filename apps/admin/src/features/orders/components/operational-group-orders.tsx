"use client";

import type { GroupOperationalOrder, GroupSharePayment, IndividualOrder, IndividualProduct } from "@pizzaos/domain";
import { useEffect, useId, useRef, useState } from "react";
import styles from "./operational-group-orders.module.css";

const currency = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
const money = (cents: number) => currency.format(cents / 100);

export type RefundGroup = (groupId: string, paymentId?: string, cashReturned?: boolean) => Promise<void>;

const paymentLabels: Record<GroupSharePayment["status"], string> = {
  processing: "Pagamento in verifica", requires_action: "Autenticazione carta da completare", failed: "Pagamento fallito",
  paid: "Pagato", refund_pending: "Rimborso in attesa", refunded: "Rimborsato", refund_failed: "Rimborso fallito: intervento necessario"
};

function refundable(payment: GroupSharePayment) {
  return payment.status === "paid" || payment.status === "refund_failed";
}

/** The same ledger remains visible before and after the final order is submitted. */
export function OperationalGroupPayments({ group, busy, onRefund, orderStatus }: {
  orderStatus?: IndividualOrder["status"];
  group: GroupOperationalOrder; busy: boolean; onRefund: RefundGroup;
}) {
  const [returnedCash, setReturnedCash] = useState<Set<string>>(() => new Set());
  const [refund, setRefund] = useState<{ groupId: string; revision: number; paymentId: string } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const selected = refund?.groupId === group.id && refund.revision === group.revision
    ? group.payments.find(payment => payment.id === refund.paymentId && refundable(payment)) : undefined;
  const selectedName = selected && (group.participants.find(person => person.id === selected.participantId)?.name ?? selected.participantName ?? "Ordine di gruppo");
  const confirmationOpen = Boolean(selected);
  useEffect(() => {
    if (!confirmationOpen) return;
    const panel = dialog.current;
    const trigger = document.activeElement;
    panel?.showModal();
    return () => { panel?.close(); if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true }); };
  }, [confirmationOpen]);

  function confirmRefund() {
    if (!selected || busy || selected.method === "cash" && !returnedCash.has(selected.id)) return;
    setRefund(null);
    void onRefund(group.id, selected.id, selected.method === "cash" ? true : undefined);
  }
  const cashToReturn = group.payments.filter(payment => payment.method === "cash" && refundable(payment));
  return <section aria-label="Pagamenti e rimborsi del gruppo">
    <ul className={styles.payments}>{group.payments.map(payment => {
      const person = group.participants.find(item => item.id === payment.participantId);
      const name = person?.name ?? payment.participantName ?? "Ordine di gruppo";
      const cashLabel = orderStatus === "cancelled" || group.status === "cancelled"
        ? "Nessun incasso dovuto" : orderStatus === "completed" ? "Quota in verifica" : "Contanti da incassare";
      const cashConfirmed = payment.method !== "cash" || returnedCash.has(payment.id);
      return <li key={payment.id} className={styles.paymentRow}>
        <div><strong>{name} · {money(payment.amountCents)}</strong>
          <p className={styles.small}>{payment.simulatedCard ? "Simulazione" : payment.method === "cash" ? "Contanti" : payment.method === "card" ? "Stripe" : "Metodo da verificare"} · Quota {payment.id}</p>
          <p role={payment.status === "refund_failed" ? "alert" : undefined} className={payment.status === "refund_failed" ? styles.failed : styles.small}>{payment.method === "cash" && payment.status === "processing" ? cashLabel : payment.method === "cash" && payment.status === "paid" ? "Contanti incassati" : payment.simulatedCard && payment.status === "paid" ? "Pagamento simulato" : payment.simulatedCard && payment.status === "refunded" ? "Rimborso simulato" : paymentLabels[payment.status]}</p>
          {payment.method === "cash" && refundable(payment) && <label className={styles.small}>
            <input type="checkbox" checked={returnedCash.has(payment.id)} disabled={busy} onChange={event => {
              const checked = event.target.checked;
              setReturnedCash(previous => { const next = new Set(previous); if (checked) next.add(payment.id); else next.delete(payment.id); return next; });
            }} /> Ho restituito {money(payment.amountCents)} in contanti a {name}
          </label>}
        </div>
        {refundable(payment) && <button type="button" disabled={busy || !cashConfirmed}
          aria-label={`${payment.status === "refund_failed" ? "Riprova rimborso" : "Rimborsa quota"} ${name}`}
          aria-haspopup="dialog" onClick={() => setRefund({ groupId: group.id, revision: group.revision, paymentId: payment.id })}>{payment.status === "refund_failed" ? "Riprova rimborso" : "Rimborsa quota"}</button>}
      </li>;
    })}</ul>
    {group.payments.some(refundable) && <button type="button" className={styles.refundAll} disabled={busy || cashToReturn.some(payment => !returnedCash.has(payment.id))}
      onClick={() => void onRefund(group.id, undefined, cashToReturn.length > 0 ? true : undefined)}>Rimborsa ordine</button>}
    {selected && <dialog ref={dialog} className={styles.refundDialog} aria-labelledby={titleId} aria-describedby={`${titleId}-description`}
      onCancel={event => { event.preventDefault(); setRefund(null); }}>
      <h2 id={titleId}>Conferma rimborso</h2>
      <p id={`${titleId}-description`}>Vuoi rimborsare la quota di {selectedName} di {money(selected.amountCents)}?{group.status !== "submitted" && " Prima dell’invio, il rimborso elimina le scelte e la partecipazione dell’invitato."}</p>
      <div className={styles.refundActions}>
        <button type="button" onClick={() => setRefund(null)}>Annulla</button>
        <button type="button" disabled={busy || selected.method === "cash" && !returnedCash.has(selected.id)} onClick={confirmRefund}>Conferma rimborso</button>
      </div>
    </dialog>}
  </section>;
}

export function OperationalGroupOrders({ groups, products, busy, onRefund }: {
  groups: GroupOperationalOrder[]; products: IndividualProduct[]; busy: boolean; onRefund: RefundGroup;
}) {
  const pending = groups.filter(group => group.status !== "submitted");
  if (pending.length === 0) return null;
  return <section className={styles.groups} aria-label="Ordini di gruppo ancora in corso">
    {pending.map(group => <OperationalGroupDetails key={group.id} group={group} products={products} busy={busy} onRefund={onRefund} />)}
  </section>;
}

export function OperationalGroupDetails({ group, products, busy, onRefund }: {
  group: GroupOperationalOrder; products: IndividualProduct[]; busy: boolean; onRefund?: RefundGroup;
}) {
  const names = new Map(products.map(product => [product.id, product.name]));
  return <article className={styles.group} aria-label={`Ordine di gruppo ${group.id}`}>
    <div className={styles.heading}>
      <div><h2>Ordine di gruppo</h2><span className={styles.badge}>{group.status === "cancelled" ? "Annullato" : "Ordine di gruppo ancora in corso"}</span></div>
      <strong>{money(group.payments.filter(payment => payment.status === "paid").reduce((sum, payment) => sum + payment.amountCents, 0))}</strong>
    </div>
    {group.status !== "cancelled" && <p className={styles.small}>La preparazione inizia dopo la conferma finale del creatore. Gli ingredienti delle quote pagate restano riservati.</p>}
    <ul className={styles.participants}>{group.participants.map(person => <li key={person.id}>
      <details><summary><strong>{person.name}</strong>{person.host ? " · Creatore" : ""}</summary>
        {person.lines.length === 0 ? <p className={styles.small}>Non ha ancora scelto.</p> : <ul>{person.lines.map((line, index) => <li key={`${line.productId}-${index}`}>
          {line.quantity} × {person.quotedLines?.[index]?.name ?? names.get(line.productId) ?? "Prodotto non più nel menu"}
          {person.quotedLines?.[index]?.composition?.choices.map(choice => <p className={styles.small} key={choice.optionId}>{choice.quantity} × {choice.name}</p>)}
          {line.notes && <p className={styles.small}>{line.notes}</p>}
        </li>)}</ul>}
      </details>
    </li>)}</ul>
    {onRefund && <OperationalGroupPayments group={group} busy={busy} onRefund={onRefund} />}
  </article>;
}
