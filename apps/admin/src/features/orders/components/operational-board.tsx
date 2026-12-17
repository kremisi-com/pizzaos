"use client";

import { formatOrderWindow, fulfillmentWindow } from "@pizzaos/domain";
import type {
  DeliveryDispatchOptionsApi, IndividualAction, IndividualSlot, OperationalBoard, OperationalBoardOrder, OperationalRun,
  OperationalWorkView
} from "@pizzaos/domain";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { OperationalOrderDetails, statusLabels } from "./operational-order-details";
import styles from "./operational-board.module.css";
import { OrderComposer, type OrderComposerProps } from "./order-composer";
import { channels } from "./order-channel";
import { OrderAudio } from "./order-audio";

type View = "active" | "acceptance" | "ready" | "later";
type Selection =
  | { kind: "order"; id: string }
  | { kind: "departure"; run: OperationalRun; version: string }
  | { kind: "reschedule"; row: OperationalBoardOrder };

const laterAfter = 15 * 60_000;
const shortId = (id: string) => `#${id.slice(0, 8)}`;
const waiting = (row: OperationalBoardOrder) => ["awaiting_acceptance", "awaiting_customer"].includes(row.order.status);
const active = (row: OperationalBoardOrder) => ["accepted", "preparing"].includes(row.order.status);
const nextStart = (work: readonly OperationalWorkView[]) => Math.min(...work
  .filter(task => task.state === "pending" && task.startAt)
  .map(task => Date.parse(task.startAt ?? "")));

export interface OperationalBoardViewProps {
  composer?: OrderComposerProps;
  storeId: string;
  board: OperationalBoard;
  departmentsFromBoard: readonly { id: string; name: string }[];
  slots: IndividualSlot[];
  rulesHref: string;
  busy: boolean;
  canWrite: boolean;
  dispatchApi: DeliveryDispatchOptionsApi;
  dispatchVersion: number;
  onAction(orderId: string, input: IndividualAction): Promise<void>;
  onWork(row: OperationalBoardOrder, work: OperationalWorkView): Promise<boolean>;
  onDeparture(run: OperationalRun, version: string): Promise<boolean>;
  onReschedule(row: OperationalBoardOrder, slotId: string): Promise<boolean>;
  message: string;
}

export function OperationalBoardView({
  board, departmentsFromBoard, slots, rulesHref, busy, canWrite, onWork, onAction, onDeparture, onReschedule, dispatchApi, dispatchVersion,
  composer, message, storeId
}: OperationalBoardViewProps) {
  const [editing, setEditing] = useState<import("@pizzaos/domain").IndividualOrder>();
  const [department, setDepartment] = useState("");
  const [view, setView] = useState<View>("active");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [pinnedRows, setPinnedRows] = useState<string[] | null>(null);
  const previousGrid = useRef<{ view: View; departmentId: string; ids: string[] } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [newSlot, setNewSlot] = useState("");
  const formatTime = useMemo(() => new Intl.DateTimeFormat("it-IT", {
    timeZone: board.timeZone, hour: "2-digit", minute: "2-digit"
  }), [board.timeZone]);
  useEffect(() => {
    const start = Date.now();
    setElapsed(0);
    const timer = window.setInterval(() => setElapsed(Date.now() - start), 1000);
    return () => window.clearInterval(timer);
  }, [board.serverTime]);
  const now = Date.parse(board.serverTime) + elapsed;
  const time = (instant: string) => formatTime.format(Date.parse(instant));
  const departments = new Map(departmentsFromBoard.map(item => [item.id, item.name]));
  for (const row of board.orders) {
    for (const work of row.work) if (!departments.has(work.departmentId)) departments.set(work.departmentId, work.departmentName);
  }
  const departmentId = departments.has(department) ? department : "";
  const visibleWork = (row: OperationalBoardOrder) => departmentId
    ? row.work.filter(task => task.departmentId === departmentId) : row.work;
  const rows = board.orders.filter(row => !departmentId || visibleWork(row).length);
  const isLater = (row: OperationalBoardOrder) => {
    const work = visibleWork(row);
    const start = nextStart(work);
    return work.every(task => task.state !== "started") && Number.isFinite(start) && start - now > laterAfter;
  };
  const buttonBusy = busy || !canWrite;
  const toAccept = board.orders.filter(waiting);
  const toDeliver = board.orders.filter(row => row.order.status === "ready");
  const readyOrders = new Set(toDeliver.map(row => row.order.id));
  const activeGroups = new Set(board.orders.flatMap(row => row.work
    .filter(task => task.state === "started").map(task => task.capacityGroup)));
  const canDepart = (run: OperationalRun) => !run.riderBusy && run.orderIds.length > 0 && run.orderIds.every(id => readyOrders.has(id));
  const completed = departmentId ? rows.filter(row => visibleWork(row).every(task => task.state === "ready")) : [];
  const completedIds = new Set(completed.map(row => row.order.id));
  const later = rows.filter(row => active(row) && !completedIds.has(row.order.id) && isLater(row));
  const primary = rows.filter(row => active(row) && !completedIds.has(row.order.id) && !isLater(row));
  const orders = view === "acceptance" ? toAccept : view === "ready" ? toDeliver : view === "later" ? later : primary;
  const pinned = new Map(pinnedRows?.map((id, index) => [id, index]) ?? []);
  const ordered = pinned.size ? [...orders].sort((a, b) => (
    (pinned.get(a.order.id) ?? Number.MAX_SAFE_INTEGER) - (pinned.get(b.order.id) ?? Number.MAX_SAFE_INTEGER)
  )) : retainStartedPositions(orders, previousGrid.current?.view === view && previousGrid.current.departmentId === departmentId
    ? previousGrid.current.ids : []);
  useEffect(() => {
    previousGrid.current = { view, departmentId, ids: ordered.map(row => row.order.id) };
  }, [departmentId, ordered, view]);
  const selectedOrder = selection?.kind === "order" ? board.orders.find(row => row.order.id === selection.id) : undefined;
  const selectedRun = selection?.kind === "departure" ? board.runs.find(run => run.id === selection.run.id) : undefined;
  const toggle = (next: View) => { setPinnedRows(null); setView(view === next ? "active" : next); };

  return <>
    <div className={styles.toolbar}>
      <nav aria-label="Reparti" className={styles.filters}>
        <button type="button" aria-pressed={!departmentId && view === "active"} onClick={() => {
          setDepartment(""); setView("active"); setPinnedRows(null);
        }}>Tutti</button>
        {[...departments].map(([id, name]) => <button key={id} type="button" aria-pressed={departmentId === id && view === "active"}
          onClick={() => { setDepartment(id); setView("active"); setPinnedRows(null); }}>{name}</button>)}
      </nav>
      <nav aria-label="Stato comande" className={styles.filters}>
        <button type="button" aria-pressed={view === "acceptance"} onClick={() => toggle("acceptance")}><span>Da accettare</span> <span>{toAccept.length}</span></button>
        <button type="button" aria-pressed={view === "ready"} onClick={() => toggle("ready")}><span>Da consegnare</span> <span>{toDeliver.length}</span></button>
        <button type="button" aria-pressed={view === "later"} onClick={() => toggle("later")}><span>Più Tardi</span> <span>{later.length}</span></button>
        {composer && <OrderComposer {...composer} editing={editing} closeEdit={() => setEditing(undefined)} />}
        <a href={rulesHref}>Regole</a>
        <OrderAudio key={storeId} storeId={storeId} orders={board.orders} />
        <time className={styles.clock} dateTime={new Date(now).toISOString()}>{formatTime.format(now)}</time>
      </nav>
    </div>

    {view === "ready" && board.runs.length > 0 && <div className={styles.runs} aria-label="Giri suggeriti">
      {board.runs.map(run => {
        const ready = canDepart(run);
        return <div key={run.id} className={styles.run}>
          <div><strong>{run.riderName}</strong> · {run.orderIds.map(shortId).join(" · ")}
            <p>Partenza prevista alle {time(run.departureAt)}{run.estimated && " · Tempi stimati"}
              {run.usesRoadTimes && <GoogleMapsCredit />}
            </p>
            {run.riderBusy && <p>Il rider ha ancora consegne in corso.</p>}
          </div>
          <button type="button" className={styles.button} disabled={buttonBusy || !ready}
            onClick={() => setSelection({ kind: "departure", run, version: board.version })}>Conferma partenza</button>
        </div>;
      })}
    </div>}

    <section aria-label="Comande" className={styles.grid} onFocusCapture={() => {
      if (!pinnedRows) setPinnedRows(ordered.map(row => row.order.id));
    }} onBlurCapture={event => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setPinnedRows(null);
    }}>
      {ordered.length === 0 && <p className={styles.empty}>Nessun ordine da mostrare.</p>}
      {ordered.map(row => <OrderCard key={row.order.id} row={row} work={visibleWork(row)} activeGroups={activeGroups} now={now} time={time}
        busy={buttonBusy} onWork={onWork} onOpen={() => setSelection({ kind: "order", id: row.order.id })}
        onReschedule={() => { setNewSlot(row.suggestedSlotId ?? ""); setSelection({ kind: "reschedule", row }); }} />)}
    </section>

    {view === "active" && completed.length > 0 && <details className={styles.completed}>
      <summary>Completati ({completed.length})</summary>
      <ul>{completed.map(row => <li key={row.order.id}>
        <button type="button" className={styles.orderLink} onClick={() => setSelection({ kind: "order", id: row.order.id })}>
          <strong>{shortId(row.order.id)}</strong> · {visibleWork(row).flatMap(task =>
            task.items.map(item => `${item.quantity} × ${item.name}`)).join(" · ")}
        </button>
      </li>)}</ul>
    </details>}

    {selection?.kind === "order" && <BoardDialog title={`Ordine ${shortId(selection.id)}`} busy={busy} close={() => setSelection(null)}>
      {message && <p role="alert">{message}</p>}
      {selectedOrder ? <OperationalOrderDetails onEdit={composer ? order => { setEditing(order); setSelection(null); } : undefined} key={selectedOrder.order.id} order={selectedOrder.order}
        timeZone={board.timeZone} busy={buttonBusy} action={onAction} dispatchApi={dispatchApi} dispatchVersion={dispatchVersion}
        workManaged={selectedOrder.work.length > 0} />
        : <p>L’ordine è uscito dalla coda.</p>}
    </BoardDialog>}
    {selection?.kind === "departure" && <BoardDialog title="Conferma partenza" busy={busy} close={() => setSelection(null)}>
      <p>{selection.run.riderName} · {selection.run.orderIds.map(shortId).join(" · ")}</p>
      {message && <p role="alert">{message}</p>}
      {selection.version !== board.version && <p role="status">Il giro è cambiato. Chiudi e verifica le nuove tappe.</p>}
      <button className={styles.primary} type="button" disabled={buttonBusy || selection.version !== board.version || !selectedRun || !canDepart(selectedRun)}
        onClick={() => void onDeparture(selection.run, selection.version).then(done => { if (done) setSelection(null); })}>Avvia consegna</button>
    </BoardDialog>}
    {selection?.kind === "reschedule" && <BoardDialog title="Conferma nuovo orario" busy={busy} close={() => setSelection(null)}>
      <label className={styles.field}>Nuova fascia
        <select value={newSlot} disabled={buttonBusy} onChange={event => setNewSlot(event.target.value)}>
          <option value="">Scegli una fascia</option>
          {slots.filter(slot => slot.capacity > 0 && Date.parse(slot.startsAt) > now
            && slot.id !== fulfillmentWindow(selection.row.order).slotId)
            .map(slot => <option key={slot.id} value={slot.id}>
              {formatOrderWindow(slot.startsAt, slot.endsAt, slot.timeZone ?? board.timeZone)}
            </option>)}
        </select>
      </label>
      {message && <p role="alert">{message}</p>}
      <button type="button" className={styles.primary} disabled={buttonBusy || !newSlot}
        onClick={() => void onReschedule(selection.row, newSlot).then(done => { if (done) setSelection(null); })}>Conferma orario</button>
    </BoardDialog>}
  </>;
}

function retainStartedPositions(rows: OperationalBoardOrder[], priorIds: string[]): OperationalBoardOrder[] {
  const priorIndices = new Map(priorIds.map((id, index) => [id, index]));
  const started = rows.filter(row => priorIndices.has(row.order.id) && row.work.some(task => task.state === "started"));
  if (!started.length) return rows;
  const anchored = new Set(started.map(row => row.order.id));
  const ordered = rows.filter(row => !anchored.has(row.order.id));
  started.sort((a, b) => (priorIndices.get(a.order.id) ?? 0) - (priorIndices.get(b.order.id) ?? 0));
  for (const row of started) ordered.splice(priorIndices.get(row.order.id) ?? 0, 0, row);
  return ordered;
}

function GoogleMapsCredit() {
  return <span className={styles.googleMaps} translate="no">Google Maps</span>;
}

function OrderCard({ row, work, activeGroups, now, time, busy, onOpen, onWork, onReschedule }: {
  row: OperationalBoardOrder;
  work: OperationalWorkView[];
  activeGroups: ReadonlySet<string>;
  now: number;
  time(instant: string): string;
  busy: boolean;
  onOpen(): void;
  onWork(row: OperationalBoardOrder, work: OperationalWorkView): Promise<boolean>;
  onReschedule(): void;
}) {
  const { order } = row;
  const window = fulfillmentWindow(order);
  const start = nextStart(work);
  const urgent = row.risk === "late" || Number.isFinite(start) && start <= now;
  const activeWork = order.status === "accepted" || order.status === "preparing";
  return <article className={styles.card} data-urgent={urgent || undefined} aria-label={`Ordine ${shortId(order.id)}`}>
    <div className={styles.cardHeading}>
      <h2><button className={styles.orderLink} type="button" onClick={onOpen}>
        <strong>{shortId(order.id)}</strong> · {order.cart.mode === "pickup" ? "Ritiro" : "Consegna"}
        {order.operator && order.operator.channel !== "online" && <> · {channels[order.operator.channel]}</>}
      </button></h2>
      <span>{row.targetAt && order.cart.mode === "delivery"
        ? <>Al banco entro le <strong>{time(row.targetAt)}</strong></>
        : window.slotStartsAt && <> {order.cart.mode === "pickup" ? "Ritiro alle" : "Fascia dalle"} <strong>{time(window.slotStartsAt)}</strong></>}
      </span>
    </div>
    {row.usesRoadTimes && <GoogleMapsCredit />}
    {row.risk ? <div className={styles.cardStatus}>
      <span className={styles.warning}>{row.risk === "late" ? "Rischio di ritardo" : "Giro non disponibile"}</span>
      {row.estimatedReadyAt && row.risk === "late" && <span>Pronto previsto alle {time(row.estimatedReadyAt)}</span>}
      {activeWork && <button className={styles.actionLink} type="button" disabled={busy} onClick={onReschedule}>Nuovo orario</button>}
    </div> : null}
    {work.length ? work.map(task => <div key={task.id} className={styles.work}>
      <div className={styles.workHeading}>
        <strong>{task.departmentName}</strong>
        <span className={styles.badge} data-state={task.state} data-due={task.state === "pending" && !task.capacityBlocked && Boolean(task.startAt && Date.parse(task.startAt) <= now) || undefined}>
          {task.state === "ready" ? "Pronto" : task.state === "started" ? "In lavorazione"
            : task.capacityBlocked ? "In attesa del reparto" : !task.startAt ? "Da avviare" : Date.parse(task.startAt) <= now ? "Inizia ora" : `Inizia alle ${time(task.startAt)}`}
        </span>
      </div>
      <ul className={styles.items}>{task.items.map(item => <li key={item.id}>
        <strong>{item.quantity} × {item.name}</strong>
        {item.instructions.map((note, index) => <span className={styles.note} key={index}>{note}</span>)}
      </li>)}</ul>
      {activeWork && task.state !== "ready" && <button type="button"
        className={task.state === "pending" && task.startAt && Date.parse(task.startAt) <= now ? styles.primary : styles.button}
        disabled={busy || task.capacityBlocked === true || task.state === "pending" && activeGroups.has(task.capacityGroup)} onClick={() => void onWork(row, task)}>
        {task.state === "pending" ? `Avvia ${task.departmentName}` : `${task.departmentName} pronto`}
      </button>}
    </div>) : <>
      <p className={styles.badge}>{statusLabels[order.status]}</p>
      <ul className={styles.items}>{order.quote.lines.map((line, index) => <li key={`${line.productId}:${index}`}>
        <strong>{line.quantity} × {line.name}</strong>
        {line.notes && <span className={styles.note}>{line.notes}</span>}
      </li>)}</ul>
    </>}
    {work.length > 0 && row.work.length > work.length && <p className={styles.otherWork}>
      {row.work.filter(task => !work.includes(task)).map(task => `${task.departmentName}: ${task.state === "ready" ? "pronto" : task.state === "started" ? "in lavorazione" : "da avviare"}`).join(" · ")}
    </p>}
  </article>;
}

function BoardDialog({ title, busy, close, children }: { title: string; busy: boolean; close(): void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const target = dialog.current;
    const trigger = document.activeElement;
    target?.showModal();
    return () => {
      target?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  return <dialog ref={dialog} className={styles.dialog} aria-labelledby={heading} aria-busy={busy}
    onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <div className={styles.dialogHeader}>
      <h2 id={heading}>{title}</h2><button className={styles.button} type="button" disabled={busy} onClick={close}>Chiudi</button>
    </div>
    {children}
  </dialog>;
}
