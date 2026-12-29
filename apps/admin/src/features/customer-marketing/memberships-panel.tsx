"use client";

import type { CustomerDirectoryEntry, CustomerMembership, CustomerPlansAdminApi } from "@pizzaos/domain";
import { useEffect, useRef, useState } from "react";
import { useAdminToast } from "../notifications";
import { WithdrawalNotices } from "./withdrawal-notices";
import { failureMessage } from "./draft";
import styles from "./customer-marketing.module.css";

const currency = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
const statuses = { pending: "Pagamento da completare", active: "Attivo", past_due: "Rinnovo da pagare", expired: "Scaduto", refunded: "Rimborsato" };
export function CustomerMembershipsPanel({ api, storeId, memberships, customers, onUpdated, refreshVersion }: {
  api: CustomerPlansAdminApi; refreshVersion: number; storeId: string; memberships: (CustomerMembership & { customerId: string })[];
  customers: CustomerDirectoryEntry[]; onUpdated(value: CustomerMembership & { customerId: string }): void;
}) {
  const [busy, setBusy] = useState(""); const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const requests = useRef(new Map<string, string>()); const mounted = useRef(true); const toast = useAdminToast();
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function refund(membership: CustomerMembership & { customerId: string }) {
    if (busy) return;
    const previous = requests.current.get(membership.id);
    if (!previous && !window.confirm("Rimborsare l'intero periodo del piano? Alla conferma del rimborso i benefici saranno revocati; gli ordini precedenti restano invariati.")) return;
    const requestId = previous ?? crypto.randomUUID(); requests.current.set(membership.id, requestId);
    setBusy(membership.id); setError(""); setNotice("");
    try {
      const remote = previous ? (await api.memberships(storeId)).find(value => value.id === membership.id) : null;
      if (remote?.refundFailed && previous) {
        if (mounted.current) { requests.current.delete(membership.id); onUpdated({ ...remote, customerId: membership.customerId }); setError("Il rimborso non è riuscito. Puoi confermare un nuovo tentativo."); }
        return;
      }
      const saved = remote?.status === "refunded" ? remote : await api.refund(storeId, membership.id, requestId);
      if (!mounted.current) return;
      onUpdated({ ...saved, customerId: membership.customerId });
      if (saved.refundFailed) { requests.current.delete(membership.id); setError("Il rimborso non è riuscito. Puoi confermare un nuovo tentativo."); }
      else if (saved.status === "refunded") { requests.current.delete(membership.id); toast("Rimborso confermato.", "success"); }
      else setNotice("Esito del rimborso da verificare. I benefici saranno revocati solo dopo la conferma.");
    } catch (failure) { if (mounted.current) { setError(failureMessage(failure)); toast(failureMessage(failure), "error"); } }
    finally { if (mounted.current) setBusy(""); }
  }
  return <section className={styles.card} aria-label="Piani acquistati"><h3>Piani acquistati</h3>
    <WithdrawalNotices refreshVersion={refreshVersion} key={storeId} api={api} storeId={storeId} />
    {!memberships.length ? <p>Nessun piano acquistato nella sede.</p> : <div className={styles.table}><table><thead><tr><th>Cliente e piano</th><th>Stato</th><th>Periodo</th><th>Utilizzi</th><th>Azioni</th></tr></thead><tbody>{memberships.map(membership => <tr key={membership.id}>
      <td>{customers.find(customer => customer.id === membership.customerId)?.name ?? membership.customerId}<br />{membership.plan.name}
        <p className={styles.small}>{membership.plan.recurring ? "Abbonamento" : "Card prepagata"} · Prezzo del periodo {currency.format(membership.plan.priceCents / 100)} · {membership.plan.months} {membership.plan.months === 1 ? "mese" : "mesi"}</p>
        <p className={styles.small}>Riferimento {membership.id}</p>
      </td>
      <td>{statuses[membership.status]}{membership.plan.recurring && membership.cancelAtPeriodEnd && <p className={styles.small}>Rinnovo disdetto</p>}{membership.refundFailed && <p className={styles.small}>Rimborso non riuscito</p>}{membership.refundPending && <p className={styles.small}>Rimborso da verificare</p>}</td>
      <td>{membership.startsAt ? new Date(membership.startsAt).toLocaleDateString("it-IT") : "—"} – {membership.endsAt ? new Date(membership.endsAt).toLocaleDateString("it-IT") : "—"}</td>
      <td>{membership.usedOrders} utilizzati · {membership.heldOrders} impegnati{membership.plan.orderLimit !== null && ` / ${membership.plan.orderLimit}`}</td>
      <td><button type="button" className={styles.secondary} disabled={Boolean(busy) || membership.status === "refunded" || membership.status === "pending"} onClick={() => void refund(membership)}>{requests.current.has(membership.id) || membership.refundPending ? "Verifica rimborso" : membership.refundFailed ? "Riprova rimborso" : "Rimborsa periodo"}</button></td>
    </tr>)}</tbody></table></div>}
    {memberships.length > 0 && <p className={styles.small}>Verifica incassi e rimborsi del periodo su Stripe prima di emettere i documenti con il sistema della pizzeria.</p>}
    {notice && <p role="status">{notice}</p>}{error && <p role="alert" className={styles.error}>{error}</p>}
  </section>;
}
