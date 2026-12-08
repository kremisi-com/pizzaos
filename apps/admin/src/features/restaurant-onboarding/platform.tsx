"use client";

import { BRAND_ASSETS } from "@pizzaos/brand";
import type { RestaurantPlatformOverview, RestaurantStoreOverview } from "@pizzaos/domain";
import { BrandLogo, Button } from "@pizzaos/ui";
import { useEffect, useRef, useState } from "react";
import { SignOutButton } from "../identity/components/sign-in-screen";
import { RestaurantInvoices } from "./store-panels";
import { billingLabels, errorMessage, formatDate, formatMoney, stripeLabels } from "./presentation";
import styles from "./restaurant-onboarding.module.css";

export interface PlatformActions {
  platform(from: string, to: string, signal?: AbortSignal): Promise<RestaurantPlatformOverview>;
  renewal(storeId: string, expected: boolean, enabled: boolean): Promise<RestaurantStoreOverview>;
  publish(storeId: string, subdomain: string): Promise<RestaurantStoreOverview>;
}

function rowKey(row: RestaurantStoreOverview) { return row.registrationId ?? row.storeId ?? ""; }

function currentMonth() {
  const to = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return { from: `${to.slice(0, 7)}-01`, to };
}

function publicationLabel(row: RestaurantStoreOverview) {
  if (!row.storeId) return "In attesa del primo pagamento";
  if (row.registrationId === null) return row.subdomain ? "Pubblicata" : "Sede esistente";
  return row.publishedAt ? "Pubblicata" : row.canPublish ? "Pronta da pubblicare" : "In preparazione";
}

export function RestaurantPlatformScreen({ api }: { api: PlatformActions }) {
  const [view, setView] = useState<RestaurantPlatformOverview | null>(null);
  const [dates, setDates] = useState(currentMonth);
  const [period, setPeriod] = useState(dates);
  const [query, setQuery] = useState("");
  const [billing, setBilling] = useState("");
  const [connect, setConnect] = useState("");
  const [stage, setStage] = useState("");
  const [selected, setSelected] = useState("");
  const [subdomain, setSubdomain] = useState("");
  const [renewalConfirmation, setRenewalConfirmation] = useState<boolean | null>(null);
  const [version, setVersion] = useState(0);
  const [reading, setReading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [readError, setReadError] = useState("");
  const [writeError, setWriteError] = useState("");
  const [notice, setNotice] = useState("");
  const alive = useRef(false);
  const writing = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setReading(true);
    setReadError("");
    void api.platform(period.from, period.to, controller.signal).then(result => {
      if (!controller.signal.aborted) setView(result);
    }).catch(failure => {
      if (!controller.signal.aborted) setReadError(errorMessage(failure));
    }).finally(() => {
      if (!controller.signal.aborted) setReading(false);
    });
    return () => controller.abort();
  }, [api, period, version]);

  const normalized = query.trim().toLocaleLowerCase("it-IT");
  const rows = view?.restaurants.filter(row =>
    (!normalized || [row.name, row.email, row.subdomain].some(value => value?.toLocaleLowerCase("it-IT").includes(normalized))) &&
    (!billing || row.billingStatus === billing) && (!connect || row.connectStatus === connect) &&
    (!stage || publicationLabel(row) === stage)) ?? [];
  const detail = view?.restaurants.find(row => rowKey(row) === selected);
  const disabled = busy || reading || Boolean(readError);

  function select(row: RestaurantStoreOverview) {
    const key = rowKey(row);
    setSelected(selected === key ? "" : key);
    setSubdomain(row.subdomain ?? "");
    setRenewalConfirmation(null);
    setWriteError("");
    setNotice("");
  }

  async function mutate(operation: "renewal" | "publish") {
    if (!detail?.storeId || disabled || writing.current) return;
    const storeId = detail.storeId;
    const expected = detail.renews;
    const enabled = renewalConfirmation;
    const run = operation === "publish" ? () => api.publish(storeId, subdomain)
      : expected !== null && enabled !== null && expected !== enabled ? () => api.renewal(storeId, expected, enabled) : null;
    if (!run) return;
    writing.current = true;
    setBusy(true);
    setWriteError("");
    setNotice("");
    try {
      const updated = await run();
      if (alive.current) {
        setView(previous => previous && { ...previous, restaurants: previous.restaurants.map(row => rowKey(row) === selected ? updated : row) });
        setNotice(operation === "publish" ? "Pizzeria pubblicata." : updated.renews ? "Rinnovo automatico riattivato." : "Disdetta programmata a fine periodo.");
      }
    } catch (failure) {
      if (alive.current) setWriteError(errorMessage(failure));
    } finally {
      writing.current = false;
      if (alive.current) {
        setRenewalConfirmation(null);
        setReading(true);
        setVersion(value => value + 1);
        setBusy(false);
      }
    }
  }

  return <main className={styles.platform}>
    <header className={styles.platformHeader}>
      <div className={styles.brand}><BrandLogo src={BRAND_ASSETS.logo} width={156} /></div>
      <SignOutButton allowDemo={false} />
    </header>
    <div className={styles.pageTitle}>
      <h1>Dashboard PizzaOS</h1>
      <a href="/operazioni/profilo?nuova=1">Nuova sede</a>
    </div>
    <section className={styles.card}>
      <h2>Canoni PizzaOS</h2>
      <form className={styles.filters} onSubmit={event => {
        event.preventDefault();
        setReading(true);
        setPeriod({ ...dates });
      }}>
        <label>Dal<input type="date" value={dates.from} max={dates.to || undefined} required
          onChange={event => setDates(current => ({ ...current, from: event.target.value }))} /></label>
        <label>Al<input type="date" value={dates.to} min={dates.from || undefined} required
          onChange={event => setDates(current => ({ ...current, to: event.target.value }))} /></label>
        <Button type="submit" disabled={busy || reading}>Applica periodo</Button>
      </form>
      {readError && <p className={styles.error} role="alert">{readError}</p>}
      {reading && <p role="status">Aggiornamento dati…</p>}
      {!reading && <Button variant="secondary" type="button" disabled={busy} onClick={() => { setReading(true); setVersion(value => value + 1); }}>
        {readError ? "Riprova" : "Aggiorna dati"}
      </Button>}
      {view && !readError && <dl className={styles.metrics}>
        <div><dt>Canoni incassati nel periodo</dt><dd>{formatMoney(view.collectedCents)}</dd></div>
        <div><dt>Insoluti</dt><dd>{formatMoney(view.outstandingCents)}</dd></div>
        <div><dt>Rinnovi nei prossimi 30 giorni</dt><dd>{view.upcomingRenewals}</dd></div>
      </dl>}
    </section>
    {view && !readError && <section className={styles.card}>
      <h2>Pizzerie</h2>
      <div className={styles.filters}>
        <label>Cerca<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
        <label>Avanzamento<select value={stage} onChange={event => setStage(event.target.value)}>
          <option value="">Tutti</option>
          {["In attesa del primo pagamento", "In preparazione", "Pronta da pubblicare", "Pubblicata", "Sede esistente"].map(label =>
            <option key={label}>{label}</option>)}
        </select></label>
        <label>Canone<select value={billing} onChange={event => setBilling(event.target.value)}>
          <option value="">Tutti</option>
          {Object.entries(billingLabels).map(([status, label]) => <option key={status} value={status}>{label}</option>)}
        </select></label>
        <label>Stripe ordini<select value={connect} onChange={event => setConnect(event.target.value)}>
          <option value="">Tutti</option>
          {Object.entries(stripeLabels).map(([status, label]) => <option key={status} value={status}>{label}</option>)}
        </select></label>
      </div>
      {!rows.length ? <p>Nessuna pizzeria trovata.</p>
        : <div className={styles.tableWrap}><table className={styles.table}>
          <thead><tr><th>Pizzeria</th><th>Avanzamento</th><th>Canone</th><th>Stripe ordini</th><th>Fine periodo</th></tr></thead>
          <tbody>{rows.map(row => <tr key={rowKey(row)}>
            <th scope="row"><button className={styles.textButton} type="button" aria-expanded={selected === rowKey(row)}
              aria-controls={selected === rowKey(row) ? "restaurant-platform-detail" : undefined}
              disabled={busy} onClick={() => select(row)}>{row.name}</button>{row.email && <small>{row.email}</small>}</th>
            <td>{publicationLabel(row)}</td><td>{row.billingStatus ? billingLabels[row.billingStatus] : "—"}</td>
            <td>{row.connectStatus ? stripeLabels[row.connectStatus] : "—"}</td>
            <td>{row.periodEndsAt ? formatDate(row.periodEndsAt) : "—"}</td>
          </tr>)}</tbody>
        </table></div>}
    </section>}
    {detail && !readError && <section id="restaurant-platform-detail" className={styles.card} aria-label={`Dettaglio ${detail.name}`}>
      <div className={styles.pageTitle}><h2>{detail.name}</h2>
        {detail.storeId && <a className={styles.primaryLink}
          href={`/operazioni?${new URLSearchParams({ sede: detail.storeId })}`}>Entra nella pizzeria</a>}
      </div>
      <p>{publicationLabel(detail)}</p>
      {detail.subdomain && <p>Sottodominio ordini: <strong>{detail.subdomain}</strong></p>}
      {detail.billingStatus && <p>Canone: <strong>{billingLabels[detail.billingStatus]}</strong></p>}
      {detail.connectStatus && <p>Stripe ordini: <strong>{stripeLabels[detail.connectStatus]}</strong></p>}
      {detail.graceEndsAt && <p>Fine tolleranza: {formatDate(detail.graceEndsAt)}</p>}
      {notice && <p role="status">{notice}</p>}
      {writeError && <p className={styles.error} role="alert">{writeError}</p>}
      {detail.renews !== null && detail.billingStatus !== "ended" && detail.billingStatus !== "pending" && (
        renewalConfirmation === null
          ? <Button type="button" variant="secondary" disabled={disabled}
              onClick={() => setRenewalConfirmation(!detail.renews)}>{detail.renews ? "Programma disdetta" : "Riattiva rinnovo"}</Button>
          : <div className={styles.confirmation}>
            <p>{renewalConfirmation ? "Riattivare il rinnovo automatico?" : "Disattivare il rinnovo alla fine del periodo corrente?"}</p>
            <Button type="button" disabled={disabled} onClick={() => void mutate("renewal")}>Conferma</Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => setRenewalConfirmation(null)}>Annulla</Button>
          </div>
      )}
      {detail.canPublish && !detail.publishedAt && <form className={styles.filters} onSubmit={event => { event.preventDefault(); void mutate("publish"); }}>
        <label>Sottodominio ordini<input value={subdomain} onChange={event => setSubdomain(event.target.value.toLowerCase())}
          autoCapitalize="none" spellCheck={false} maxLength={63} pattern="[a-z0-9](?:[a-z0-9\-]{0,61}[a-z0-9])?" required disabled={disabled} /></label>
        <Button type="submit" disabled={disabled}>Pubblica pizzeria</Button>
      </form>}
      {detail.registrationId && <RestaurantInvoices invoices={detail.invoices} />}
    </section>}
  </main>;
}
