"use client";

import type { AdminTip, TipLedger, TipLedgerApi, TipLedgerFilters } from "@pizzaos/domain";
import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./tip-ledger.module.css";

const format = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
const money = (cents: number) => format.format(cents / 100);
const dateTime = (value: string, timeZone?: string) => new Date(value).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short", timeZone });
const labels = {
  due: "Da liquidare", settled: "Liquidata", review: "Da verificare", store: "Solo locale", refunded: "Rimborsata"
} satisfies Record<NonNullable<TipLedgerFilters["status"]>, string>;

function status(tip: AdminTip) {
  if (tip.adjustment === "refunded") return "Rimborsata";
  if (tip.adjustment === "partial_refund") return "Rimborso parziale";
  if (tip.adjustment === "disputed") return "Contestazione in corso";
  if (tip.adjustment === "dispute_lost") return "Contestazione persa";
  return tip.settlement ? labels.settled : tip.riderCents ? labels.due : labels.store;
}

export function TipLedgerPanel({ api, storeId, timeZone }: { api: TipLedgerApi; storeId: string; timeZone?: string }) {
  const [ledger, setLedger] = useState<TipLedger | null>(null);
  const [riderId, setRiderId] = useState("");
  const [filter, setFilter] = useState<TipLedgerFilters["status"]>();
  const [pending, setPending] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const mounted = useRef(false);
  const version = useRef(0);
  const locked = useRef(false);

  const read = useCallback(async (cursor?: string) => {
    const current = ++version.current;
    setLoading(true);
    setError("");
    try {
      const result = await api.list(storeId, { riderId: riderId || undefined, status: filter, cursor });
      if (mounted.current && current === version.current) {
        setLedger(previous => cursor && previous ? { ...result, tips: [...previous.tips, ...result.tips] } : result);
      }
    } catch (failure) {
      if (mounted.current && current === version.current) setError(failure instanceof Error ? failure.message : "Registro mance temporaneamente indisponibile.");
    } finally { if (mounted.current && current === version.current) setLoading(false); }
  }, [api, filter, riderId, storeId]);

  const invalidate = useCallback(() => { version.current++; }, []);
  useEffect(() => {
    mounted.current = true;
    void read();
    return () => { mounted.current = false; invalidate(); };
  }, [read, invalidate]);

  async function settle(tip: AdminTip) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    invalidate();
    setLoading(false);
    setPending(null);
    setError("");
    setNotice("");
    function apply(updated: AdminTip) {
      if (!mounted.current) return;
      setLedger(current => current ? { ...current, tips: current.tips.flatMap(item =>
        item.id === updated.id ? filter === "due" && (updated.settlement || updated.adjustment) ? [] : [updated] : [item]) } : current);
      if (updated.settlement) setNotice("Liquidazione registrata.");
    }
    try { apply(await api.settle(storeId, tip.id, tip.revision)); }
    catch (failure) {
      if (!mounted.current) return;
      const authoritative = await api.read(storeId, tip.id).catch(() => null);
      if (!mounted.current) return;
      if (authoritative) apply(authoritative);
      if (!authoritative?.settlement) setError(failure instanceof Error ? failure.message : "Verifica lo stato della liquidazione prima di riprovare.");
    } finally { locked.current = false; if (mounted.current) setBusy(false); }
  }

  return <section className={styles.panel} aria-labelledby="tips-ledger">
    <div className={styles.header}><h2 id="tips-ledger">Mance</h2>
      <button type="button" disabled={busy || loading} onClick={() => void read()}>Aggiorna</button>
    </div>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {loading && <p role="status">Caricamento delle mance…</p>}
    {ledger && <>
      {!ledger.enabled && <p>Incasso delle mance da attivare per questa sede.</p>}
      <div className={styles.filters}>
        <label>Rider <select value={riderId} disabled={busy} onChange={event => {
          setLedger(null); setPending(null); setNotice(""); setRiderId(event.target.value);
        }}><option value="">Tutti</option>{ledger.riders.map(rider => <option key={rider.id} value={rider.id}>{rider.name}</option>)}</select></label>
        <label>Stato <select value={filter ?? ""} disabled={busy} onChange={event => {
          setLedger(null); setPending(null); setNotice("");
          const value = event.target.value;
          setFilter((Object.keys(labels) as NonNullable<TipLedgerFilters["status"]>[]).find(key => key === value));
        }}><option value="">Tutti</option>{Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      </div>
      {!loading && ledger.tips.length === 0 && <p>Nessuna mancia per i filtri selezionati.</p>}
      <ul className={styles.list}>{ledger.tips.map(tip => <li className={styles.entry} key={tip.id}>
        <div className={styles.header}><strong>{money(tip.amountCents)}</strong><span>{status(tip)}</span></div>
        <p>Ordine {tip.orderId}{tip.paidAt && <> · <time dateTime={tip.paidAt}>{dateTime(tip.paidAt, timeZone)}</time></>}</p>
        <p>Locale {money(tip.storeCents)}{tip.riderName && <> · {tip.riderName} {money(tip.riderCents)}</>}</p>
        {tip.settlement && <p>Liquidazione registrata il <time dateTime={tip.settlement.at}>{dateTime(tip.settlement.at, timeZone)}</time>.</p>}
        {tip.riderCents > 0 && !tip.adjustment && !tip.settlement && (pending === tip.id
          ? <div className={styles.confirm}><p>Confermi di aver già pagato {money(tip.riderCents)} al rider?</p>
            <button type="button" disabled={busy} onClick={() => void settle(tip)}>Conferma liquidazione</button>
            <button type="button" disabled={busy} onClick={() => setPending(null)}>Annulla</button>
          </div>
          : <button type="button" disabled={busy || loading} onClick={() => setPending(tip.id)}>Registra liquidazione</button>)}
      </li>)}</ul>
      {ledger.nextCursor && <button type="button" disabled={busy || loading} onClick={() => void read(ledger.nextCursor ?? undefined)}>Mostra altre mance</button>}
    </>}
  </section>;
}
