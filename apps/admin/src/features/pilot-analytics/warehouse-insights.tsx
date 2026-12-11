import type { PilotAnalyticsOverview, PilotAnalyticsPriceProposal } from "@pizzaos/domain";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import styles from "./pilot-analytics.module.css";
import { useAdminToast } from "../notifications";

export interface AnalyticsStore { id: string; name: string; timeZone?: string; }

const euro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
const quantity = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1 });
const proposalStatus = { pending: "Da valutare", applied: "Applicata", conflict: "Listino cambiato" };

function clock(timeZone: string, showDate = false) {
  return new Intl.DateTimeFormat("it-IT", {
    timeZone, ...(showDate ? { dateStyle: "short" } : {}), timeStyle: "short"
  });
}

function measure(value: number | null): string {
  return value === null ? "—" : quantity.format(value);
}

export function AnalyticsWarehouseStatus({ warehouse, timeZone }: { warehouse: PilotAnalyticsOverview; timeZone: string }) {
  if (warehouse.status === "unavailable") return <p className={styles.dataNotice}>Statistiche avanzate al momento indisponibili.</p>;
  return <div className={styles.dataNotice}>
    {warehouse.status === "stale" && <strong>Dati in ritardo. Le proposte non possono essere confermate.</strong>}
    {warehouse.coverageFrom && warehouse.coverageFrom > warehouse.fromDate && <p>Il periodo inizia prima della copertura disponibile.</p>}
    {warehouse.partialScope && <p>Copertura parziale del marchio. Il riepilogo include i giorni di appartenenza delle sedi al marchio.</p>}
    <p>{warehouse.fromDate} — {warehouse.throughDate}{warehouse.scope === "store" && ` · ${timeZone}`}</p>
    <p>
      {warehouse.updatedAt ? `Dati aggiornati al ${clock(timeZone, true).format(new Date(warehouse.updatedAt))}` : "Ultimo aggiornamento sconosciuto"}
      {" · "}
      {warehouse.coverageFrom ? `Copertura dal ${warehouse.coverageFrom}` : "Copertura storica sconosciuta"}
    </p>
  </div>;
}

export function AnalyticsWarehouseData({ warehouse, stores }: { warehouse: PilotAnalyticsOverview; stores: readonly AnalyticsStore[] }) {
  const storeById = new Map(stores.map(store => [store.id, store]));
  const showStore = warehouse.scope === "brand";
  const clocks = new Map<string, { time: Intl.DateTimeFormat; dateAndTime: Intl.DateTimeFormat }>();

  function showInstant(value: string, store: AnalyticsStore | undefined, showDate = false) {
    const timeZone = store?.timeZone ?? "Europe/Rome";
    const format = clocks.get(timeZone) ?? { time: clock(timeZone), dateAndTime: clock(timeZone, true) };
    clocks.set(timeZone, format);
    return (showDate ? format.dateAndTime : format.time).format(new Date(value));
  }
  return <>
    <section className={styles.dataSection}>
      <h3>Prodotti più venduti</h3>
      {warehouse.products.length === 0 ? <p>Nessun prodotto venduto nel periodo.</p> :
        <ol className={styles.products}>{warehouse.products.map(product => <li key={JSON.stringify([product.storeId, product.productId])}>
          <div>{product.name}{showStore && <small className={styles.productStore}>{storeById.get(product.storeId)?.name ?? product.storeId}</small>}</div>
          <strong>{product.quantity}</strong>
        </li>)}</ol>}
    </section>
    <section className={styles.dataSection}>
      <h3>Carico per fascia</h3>
      {warehouse.workload.length === 0 ? <p>Nessun dato di carico nel periodo.</p> : <div className={styles.tableWrap} tabIndex={0} role="region" aria-label="Scorri il carico per fascia">
        <table className={styles.table} aria-label="Carico per fascia">
          <thead><tr>{showStore && <th scope="col">Sede</th>}<th scope="col">Data</th><th scope="col">Fascia</th>
            <th scope="col">Ordini inviati</th><th scope="col">Posti occupati</th><th scope="col">Capacità</th></tr></thead>
          <tbody>{warehouse.workload.map(slot => {
            const store = storeById.get(slot.storeId);
            return <tr key={JSON.stringify([slot.storeId, slot.startsAt, slot.endsAt])}>
              {showStore && <td>{store?.name ?? slot.storeId}</td>}<td>{slot.localDate}</td>
              <td>{showInstant(slot.startsAt, store)}–{showInstant(slot.endsAt, store)}</td>
              <td>{slot.submittedOrders}</td><td>{measure(slot.occupied)}</td><td>{measure(slot.capacity)}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>}
    </section>
    <section className={styles.dataSection}>
      <h3>Previsioni per fascia</h3>
      {warehouse.forecast.length === 0 ? <p>Nessuna previsione disponibile.</p> : <div className={styles.tableWrap} tabIndex={0} role="region" aria-label="Scorri le previsioni per fascia">
        <table className={styles.table} aria-label="Previsioni per fascia">
          <thead><tr>{showStore && <th scope="col">Sede</th>}<th scope="col">Data</th><th scope="col">Fascia</th>
            <th scope="col">Ordini attesi</th><th scope="col">Intervallo</th><th scope="col">Capacità</th><th scope="col">Emissione</th></tr></thead>
          <tbody>{warehouse.forecast.map(slot => {
            const store = storeById.get(slot.storeId);
            const interval = slot.lowerOrders === null || slot.upperOrders === null ? "—" : `${measure(slot.lowerOrders)}–${measure(slot.upperOrders)}`;
            return <tr key={JSON.stringify([slot.storeId, slot.startsAt, slot.endsAt])}>
              {showStore && <td>{store?.name ?? slot.storeId}</td>}<td>{slot.localDate}</td>
              <td>{showInstant(slot.startsAt, store)}–{showInstant(slot.endsAt, store)}</td>
              <td>{slot.expectedOrders === null ? "Storico insufficiente" : measure(slot.expectedOrders)}</td>
              <td>{interval}</td><td>{measure(slot.capacity)}</td><td>{showInstant(slot.issuedAt, store, true)}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>}
    </section>
  </>;
}

function centsFromPrice(value: string): number | null {
  const price = value.trim();
  if (!/^\d+(?:[,.]\d{1,2})?$/.test(price)) return null;
  const [whole, fraction = ""] = price.split(/[,.]/);
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

function ProposalDialog({ proposal, onClose, onConfirm }: {
  proposal: PilotAnalyticsPriceProposal; onClose: () => void; onConfirm: () => void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const panel = dialog.current;
    const trigger = document.activeElement;
    panel?.showModal();
    return () => {
      panel?.close();
      if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true });
    };
  }, []);

  return <dialog ref={dialog} className={styles.dialog} aria-labelledby={`${id}-heading`} aria-describedby={`${id}-consequence`}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <h3 id={`${id}-heading`}>Conferma modifica di prezzo</h3>
    <p id={`${id}-consequence`}>{proposal.productName} · {euro.format(proposal.currentPriceCents / 100)} → {euro.format(proposal.proposedPriceCents / 100)}.
      La conferma aggiorna il menu pubblicato.</p>
    <p>{proposal.reason}</p>
    <div className={styles.controls}>
      <button type="button" className={styles.secondary} onClick={onClose}>Annulla</button>
      <button type="button" onClick={onConfirm}>Conferma modifica di prezzo</button>
    </div>
  </dialog>;
}

export function AnalyticsPriceProposals({ warehouse, busy, draftPrice, confirmPrice }: {
  warehouse: PilotAnalyticsOverview | null;
  busy: boolean;
  draftPrice?: (productId: string, proposedPriceCents: number) => void;
  confirmPrice?: (proposalId: string) => void;
}) {
  const id = useId();
  const showToast = useAdminToast();
  const [productId, setProductId] = useState("");
  const [candidate, setCandidate] = useState("");
  const [proposalId, setProposalId] = useState<string | null>(null);
  if (!warehouse || warehouse.scope !== "store" || warehouse.status === "unavailable") return null;
  const mayWrite = warehouse.status === "current" && !busy;
  const selectedProduct = warehouse.products.find(product => product.productId === productId);
  const selection = mayWrite && confirmPrice
    ? warehouse.proposals.find(proposal => proposal.id === proposalId && proposal.status === "pending") : undefined;
  if (!draftPrice && !confirmPrice && warehouse.proposals.length === 0) return null;

  function submitDraft(event: FormEvent) {
    event.preventDefault();
    if (!selectedProduct || !draftPrice || !mayWrite) return;
    const cents = centsFromPrice(candidate);
    if (cents === null || cents <= 0) {
      showToast("Inserisci un prezzo maggiore di zero con al massimo due decimali.", "error");
      return;
    }
    draftPrice(selectedProduct.productId, cents);
  }

  return <section className={styles.dataSection}>
    <h3>Proposte di prezzo</h3>
    {draftPrice && (warehouse.products.length === 0 ? <p>Servono dati di vendita sui prodotti per preparare una proposta.</p> :
      <form className={styles.controls} onSubmit={submitDraft}>
        <label htmlFor={`${id}-product`}>Prodotto</label>
        <select id={`${id}-product`} value={selectedProduct?.productId ?? ""} disabled={!mayWrite} onChange={event => setProductId(event.target.value)}>
          <option value="">Seleziona un prodotto</option>
          {warehouse.products.map(product => <option key={product.productId} value={product.productId}>{product.name}</option>)}
        </select>
        <label htmlFor={`${id}-candidate`}>Prezzo proposto (€)</label>
        <input id={`${id}-candidate`} inputMode="decimal" value={candidate} disabled={!mayWrite} onChange={event => setCandidate(event.target.value)} />
        <button type="submit" disabled={!mayWrite || !selectedProduct || !candidate.trim()}>Prepara proposta</button>
      </form>)}
    {warehouse.proposals.length === 0 ? <p>Nessuna proposta di prezzo.</p> :
      <ul className={styles.proposals}>{warehouse.proposals.map(proposal => <li key={proposal.id}>
        <div>
          <strong>{proposal.productName}</strong>
          <p>{euro.format(proposal.currentPriceCents / 100)} → {euro.format(proposal.proposedPriceCents / 100)} · {proposalStatus[proposal.status]}</p>
          <p>{proposal.reason}</p>
        </div>
        {confirmPrice && mayWrite && proposal.status === "pending" && <button type="button" aria-haspopup="dialog"
          aria-label={`Valuta modifica di prezzo per ${proposal.productName}`} onClick={() => setProposalId(proposal.id)}>Valuta modifica</button>}
      </li>)}</ul>}
    {selection && <ProposalDialog proposal={selection} onClose={() => setProposalId(null)}
      onConfirm={() => { setProposalId(null); confirmPrice?.(selection.id); }} />}
  </section>;
}
