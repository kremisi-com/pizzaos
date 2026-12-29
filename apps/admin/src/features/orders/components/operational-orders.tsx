"use client";

import { formatOrderWindow, fulfillmentWindow } from "@pizzaos/domain";
import type { DeliveryDispatchOptionsApi, GroupOperationalOrder, IndividualAction, IndividualOrder } from "@pizzaos/domain";
import { OrderComposer, type OrderComposerProps } from "./order-composer";
import { channels } from "./order-channel";
import Image from "next/image";
import { useState } from "react";
import { money, OperationalOrderDetails, paymentLabel, statusLabels } from "./operational-order-details";
import styles from "./orders-dashboard.module.css";
import { OperationalGroupDetails, type RefundGroup } from "./operational-group-orders";

const PAGE_SIZE = 10;
const tones: Record<IndividualOrder["status"], string> = {
  pending_payment: "gray", awaiting_acceptance: "red", awaiting_customer: "orange",
  accepted: "orange", preparing: "orange", ready: "green", out_for_delivery: "orange",
  completed: "green", cancelled: "gray"
};

const groupInProgress = "Ordine di gruppo ancora in corso";
type QueueRow = {
  key: string; id: string; createdAt?: string; name: string; phone: string;
  status: string; statusLabel: string; tone: string; window: string;
  totalCents: number; paymentLabel: string; search: string[];
} & ({ kind: "order"; order: IndividualOrder } | { kind: "group"; group: GroupOperationalOrder });

function queueKey(order: IndividualOrder, groups: GroupOperationalOrder[]) {
  const groupId = order.settlement?.groupId ?? groups.find(group => group.orderId === order.id)?.id;
  return groupId ? `group:${groupId}` : `order:${order.id}`;
}

export function OperationalOrders({ composer, orders, groups = [], products = [], timeZone, busy, onRefresh, onAction, onRefund, dispatchApi, dispatchVersion, operationalBoard }: {
  composer?: OrderComposerProps;
  orders: IndividualOrder[];
  groups?: GroupOperationalOrder[];
  products?: import("@pizzaos/domain").IndividualProduct[];
  timeZone?: string;
  busy: boolean;
  onRefresh: () => void;
  onAction: (orderId: string, input: IndividualAction) => Promise<void>;
  onRefund?: RefundGroup;
  dispatchApi?: DeliveryDispatchOptionsApi;
  dispatchVersion?: number;
  operationalBoard?: { href: string; configured?: boolean };
}) {
  const [editing, setEditing] = useState<import("@pizzaos/domain").IndividualOrder>();
  const [selectedId, setSelectedId] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  // A group awaiting its final card confirmation is already represented by the in-progress group.
  const operationalOrders = orders.filter(order => !order.settlement || Boolean(order.submittedAt));
  const canonicalKeys = new Set(operationalOrders.map(order => queueKey(order, groups)));
  const rows: QueueRow[] = [
    ...operationalOrders.map((order): QueueRow => ({
      kind: "order", order, key: queueKey(order, groups), id: order.id, createdAt: order.createdAt,
      name: order.contact.name || "—", phone: order.contact.phone, status: order.status,
      statusLabel: statusLabels[order.status], tone: tones[order.status],
      window: formatOrderWindow(
        fulfillmentWindow(order).slotStartsAt,
        fulfillmentWindow(order).slotEndsAt,
        fulfillmentWindow(order).slotTimeZone ?? timeZone
      ),
      totalCents: order.quote.totalCents, paymentLabel: paymentLabel(order),
      search: [order.id, order.contact.name, order.contact.phone, ...(order.settlement ? [order.settlement.groupId] : []),
        ...groups.filter(group => group.orderId === order.id || group.id === order.settlement?.groupId)
          .flatMap(group => [group.id, ...group.participants.map(person => person.name)])]
    })),
    // Keep a submitted group until its canonical order arrives in the separate orders read.
    ...groups.filter(group => !canonicalKeys.has(`group:${group.id}`)).map((group): QueueRow => ({
      kind: "group", group, key: `group:${group.id}`, id: group.id, createdAt: group.createdAt,
      name: group.participants.find(person => person.host)?.name ?? "Ordine di gruppo", phone: "—",
      status: group.status === "cancelled" ? "cancelled" : "group_in_progress",
      statusLabel: group.status === "cancelled" ? statusLabels.cancelled : groupInProgress,
      tone: group.status === "cancelled" ? "gray" : "orange", window: "—",
      totalCents: group.payments.filter(payment => payment.status === "paid").reduce((sum, payment) => sum + payment.amountCents, 0),
      paymentLabel: group.payments.some(payment => payment.simulatedCard) ? "Quote simulate" : "Pagato", search: [group.id, ...group.participants.map(person => person.name)]
    }))
  ];
  rows.sort((a, b) => (b.createdAt ? Date.parse(b.createdAt) : -Infinity) - (a.createdAt ? Date.parse(a.createdAt) : -Infinity)
    || a.id.localeCompare(b.id) || a.key.localeCompare(b.key));
  const normalizedQuery = query.trim().toLowerCase();
  const matches = rows.filter(row => (!status || row.status === status)
    && row.search.some(value => value.toLowerCase().includes(normalizedQuery)));
  const pageCount = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const selectedIndex = matches.findIndex(row => row.key === selectedId);
  // Follow an explicitly selected group if final submission moves it to another page.
  const currentPage = selectedIndex >= 0 ? Math.floor(selectedIndex / PAGE_SIZE) + 1 : Math.min(page, pageCount);
  const offset = (currentPage - 1) * PAGE_SIZE;
  const visible = matches.slice(offset, offset + PAGE_SIZE);
  const selected = visible.find(row => row.key === selectedId) ?? visible[0];
  const metrics = [
    { label: "Da accettare", count: operationalOrders.filter(order => order.status === "awaiting_acceptance").length, tone: "red", icon: "/images/live-orders/writing.png" },
    { label: "Ordini in corso", count: operationalOrders.filter(order => !["completed", "cancelled", "pending_payment"].includes(order.status)).length, tone: "orange", icon: "/images/live-orders/chef.png" },
    { label: "Rimborsi da gestire", count: operationalOrders.filter(order => order.payment === "refund_failed" || order.settlement?.refundFailedCents || order.additions?.some(item => item.payment === "refund_failed")).length, tone: "purple", icon: "/images/live-orders/check.png" }
  ];

  return <section className={styles.dashboard} aria-label="Dashboard ordini">
    <div className={styles.operationalKpis}>
      {metrics.map(metric => <article key={metric.label} className={styles.kpiCard} data-tone={metric.tone}>
        <span className={styles.kpiIcon} aria-hidden="true"><Image src={metric.icon} alt="" width={24} height={24} /></span>
        <div><span className={styles.kpiLabel}>{metric.label}</span><strong>{metric.count}</strong></div>
      </article>)}
    </div>
    <div className={styles.contentGrid}>
      <section className={styles.ordersPanel} aria-label="Elenco ordini">
        <div className={`${styles.toolbar} ${styles.operationalToolbar}`}>
          <label className={styles.searchField}>
            <span className={styles.srOnly}>Cerca ordine, cliente o telefono</span>
            <input value={query} onChange={event => { setQuery(event.target.value); setPage(1); setSelectedId(""); }} placeholder="Cerca ordine, cliente o telefono" />
          </label>
          <select aria-label="Filtra stato" value={status} onChange={event => { setStatus(event.target.value); setPage(1); setSelectedId(""); }}>
            <option value="">Tutti gli stati</option>
            <option value="group_in_progress">{groupInProgress}</option>
            {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          {composer && <OrderComposer {...composer} editing={editing} closeEdit={() => setEditing(undefined)} />}
          <button type="button" className={styles.secondaryAction} disabled={busy} onClick={onRefresh}>
            <Image src="/images/orders-toolbar/update.png" alt="" width={16} height={16} />Aggiorna ordini
          </button>
        </div>
        <div className={styles.tableShell}>
          <table className={`${styles.ordersTable} ${styles.operationalTable}`}>
            <thead><tr><th>Ordine</th><th>Cliente</th><th>Tipo</th><th>Stato</th><th>Orario</th><th>Totale</th><th>Pagamento</th></tr></thead>
            <tbody>{visible.map(row => <tr key={row.key} className={selected?.key === row.key ? styles.selectedRow : undefined} onClick={() => setSelectedId(row.key)}>
              <td><button type="button" className={styles.orderLink} aria-label={`Apri ordine ${row.kind === "group" ? "di gruppo " : ""}${row.id} di ${row.name}`} aria-pressed={selected?.key === row.key} onClick={() => setSelectedId(row.key)}>#{row.id.slice(0, 8)}</button></td>
              <td><strong>{row.name}</strong>{row.phone && <small>{row.phone}</small>}
                {row.kind === "order" && row.order.operator && row.order.operator.channel !== "online" && <small>{channels[row.order.operator.channel]}</small>}</td>
              <td>{row.kind === "group" ? "Ordine di gruppo" : row.order.cart.mode === "delivery" ? "Consegna" : "Ritiro"}</td>
              <td><span className={styles.statusBadge} data-tone={row.tone}>{row.statusLabel}</span></td>
              <td>{row.window}</td>
              <td><strong>{money(row.totalCents)}</strong>{row.kind === "group" && <small>{row.group.payments.some(payment => payment.simulatedCard) ? "Simulato" : "Pagato"}</small>}</td>
              <td><span className={styles.payment}>{row.paymentLabel}</span></td>
            </tr>)}</tbody>
          </table>
          {visible.length === 0 && <div className={styles.emptyState}><strong>{rows.length ? "Nessun ordine trovato." : "Non ci sono ordini per questa sede."}</strong></div>}
        </div>
        {matches.length > 0 && <footer className={styles.tableFooter}>
          <span>Mostra {offset + 1}–{offset + visible.length} di {matches.length} ordini</span>
          {pageCount > 1 && <div className={styles.pagination} aria-label="Paginazione ordini">
            <button type="button" aria-label="Pagina precedente" disabled={currentPage === 1} onClick={() => { setSelectedId(""); setPage(currentPage - 1); }}>‹</button>
            <button type="button" aria-label="Pagina successiva" disabled={currentPage === pageCount} onClick={() => { setSelectedId(""); setPage(currentPage + 1); }}>›</button>
          </div>}
        </footer>}
      </section>
      {selected && <aside className={styles.detailColumn}>
        {selected.kind === "group"
          ? <OperationalGroupDetails key={selected.key} group={selected.group} products={products} busy={busy} onRefund={onRefund} />
          : <OperationalOrderDetails onEdit={composer ? setEditing : undefined} key={selected.order.id} order={selected.order} timeZone={timeZone} busy={busy} action={onAction}
            dispatchApi={dispatchApi} dispatchVersion={dispatchVersion} boardHref={operationalBoard?.href}
            workManaged={selected.order.operationalWorkManaged || (selected.order.status === "accepted" && operationalBoard?.configured)}
            group={groups.find(group => group.orderId === selected.id || group.id === selected.order.settlement?.groupId)} onRefund={onRefund} />}
      </aside>}
    </div>
  </section>;
}
