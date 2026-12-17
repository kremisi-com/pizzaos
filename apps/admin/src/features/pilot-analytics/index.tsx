"use client";

import type { PilotAnalyticsApi, PilotAnalyticsOverview, PilotAnalyticsPeriod, PilotAnalyticsQuery, PilotAnalyticsReport } from "@pizzaos/domain";
import { type FormEvent, type ReactElement, useEffect, useId, useRef, useState } from "react";
import styles from "./pilot-analytics.module.css";
import { useAdminToast } from "../notifications";
import { AnalyticsMenuTelemetry, type AnalyticsCatalog } from "./menu-telemetry";
import { StaffingProposals } from "./staffing-proposals";
import { WeeklyForecast } from "./weekly-forecast";
import { AnalyticsDot } from "./analytics-dot";
import { AnalyticsPriceProposals, AnalyticsWarehouseData, AnalyticsWarehouseStatus, type AnalyticsStore } from "./warehouse-insights";

export interface PilotAnalyticsPanelProps {
  storeId: string;
  api: PilotAnalyticsApi;
  refreshVersion?: number;
  stores?: readonly AnalyticsStore[];
  catalog?: AnalyticsCatalog | null;
  onPriceApplied?: () => void;
}

/** Render authorized analytics through an injected browser port. */
export function PilotAnalyticsPanel(props: PilotAnalyticsPanelProps): ReactElement {
  return <StoreAnalytics key={props.storeId} {...props} />;
}

const euro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
const emptyStores: readonly AnalyticsStore[] = [];
const backgroundRefreshMs = 60_000;
type AnalyticsScope = PilotAnalyticsOverview["scope"];
type PendingVerification = { kind: "confirm"; proposalId: string } | {
  kind: "draft"; proposalId: string | null; productId: string; proposedPriceCents: number; previousIds: Set<string>;
};

function StoreAnalytics({ storeId, api, refreshVersion = 0, stores = emptyStores, catalog, onPriceApplied }: PilotAnalyticsPanelProps): ReactElement {
  const showToast = useAdminToast();
  const id = useId();
  const [period, setPeriod] = useState<PilotAnalyticsPeriod>("today");
  const [fromDate, setFromDate] = useState("");
  const [throughDate, setThroughDate] = useState("");
  const [query, setQuery] = useState<PilotAnalyticsQuery | null>({ storeId, period: "today" });
  const [scope, setScope] = useState<AnalyticsScope>("store");
  const [brandAvailable, setBrandAvailable] = useState(false);
  const [legacyOverview, setLegacyOverview] = useState(false);
  const [report, setReport] = useState<PilotAnalyticsReport | null>(null);
  const [warehouse, setWarehouse] = useState<PilotAnalyticsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [planning, setPlanning] = useState(false);
  const [writing, setWriting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const reconciliation = useRef<PendingVerification | null>(null);
  const writeInFlight = useRef(false);

  useEffect(() => {
    if (!query || writing) return;
    let current = true;
    let reading = false;
    let reportLoaded = false;
    let nextBackgroundReadAt = 0;
    const mayPublish = () => current && !writeInFlight.current;
    setLoading(true);
    setError(false);
    setReport(null);
    setWarehouse(null);

    async function readOperational(activeQuery: PilotAnalyticsQuery) {
      if (reportLoaded) return;
      const result = await api.report(activeQuery);
      if (mayPublish()) {
        reportLoaded = true;
        setReport(result);
      }
    }

    async function read(activeQuery: PilotAnalyticsQuery) {
      if (!api.overview) {
        await readOperational(activeQuery);
        return;
      }

      let result: PilotAnalyticsOverview;
      try {
        result = await api.overview({ ...activeQuery, scope });
      } catch (failure) {
        if (scope !== "store" || !(failure instanceof Error)
          || !("code" in failure) || failure.code !== "analytics_overview_missing") throw failure;
        if (mayPublish()) {
          setLegacyOverview(true);
          setBrandAvailable(false);
          setWarehouse(null);
          await readOperational(activeQuery);
        }
        return;
      }
      if (!mayPublish()) return;
      if (result.scope !== scope || !result.storeIds.includes(storeId)) throw new Error("Ambito statistiche incoerente");
      setLegacyOverview(false);
      setBrandAvailable(result.brandAvailable);
      setWarehouse(result);
      if (result.status !== "unavailable") {
        reportLoaded = false;
        setReport(null);
      }
      const pending = reconciliation.current;
      if (pending && result.status !== "unavailable") {
        const verified = result.proposals.find(proposal => proposal.id === pending.proposalId);
        reconciliation.current = null;
        setVerifying(false);
        if (pending.kind === "draft") {
          const newMatches = result.proposals.filter(proposal => proposal.productId === pending.productId
            && proposal.proposedPriceCents === pending.proposedPriceCents && !pending.previousIds.has(proposal.id));
          if (verified || newMatches.length === 1) showToast("Proposta preparata.", "success");
          else showToast("Preparazione non confermata. Controlla l’elenco delle proposte prima di riprovare.", "info");
        } else if (verified?.status === "applied") {
          showToast("Modifica di prezzo applicata.", "success");
          onPriceApplied?.();
        } else if (verified?.status === "conflict") {
          showToast("Il listino è cambiato. Controlla i prezzi prima di preparare una nuova proposta.", "error");
        } else {
          showToast("Modifica non confermata. Controlla la proposta prima di riprovare.", "info");
        }
      }
      if (result.status === "unavailable" && scope === "store") await readOperational(activeQuery);
    }

    function startRead(activeQuery: PilotAnalyticsQuery, background: boolean) {
      if (reading || writeInFlight.current) return;
      nextBackgroundReadAt = Date.now() + backgroundRefreshMs;
      reading = true;
      void read(activeQuery).then(() => {
        if (mayPublish()) setError(false);
      }).catch(() => {
        if (!mayPublish()) return;
        reportLoaded = false;
        setBrandAvailable(false);
        setReport(null);
        setWarehouse(null);
        setError(true);
        if (!background) showToast("Impossibile caricare le statistiche.", "error");
      }).finally(() => {
        reading = false;
        if (mayPublish() && !background) setLoading(false);
      });
    }

    const activeQuery = query;
    const refreshVisibleReport = () => {
      if (current && !reconciliation.current && document.visibilityState === "visible" && Date.now() >= nextBackgroundReadAt) {
        startRead(activeQuery, true);
      }
    };

    startRead(activeQuery, false);
    const timer = api.overview ? window.setInterval(refreshVisibleReport, backgroundRefreshMs) : undefined;
    if (timer !== undefined) document.addEventListener("visibilitychange", refreshVisibleReport);
    return () => {
      current = false;
      if (timer !== undefined) {
        window.clearInterval(timer);
        document.removeEventListener("visibilitychange", refreshVisibleReport);
      }
    };
  }, [api, onPriceApplied, query, retry, refreshVersion, scope, showToast, storeId, writing]);

  function selectPeriod(value: PilotAnalyticsPeriod) {
    setPeriod(value);
    setError(false);
    setReport(null);
    setWarehouse(null);
    setLoading(value !== "custom");
    setQuery(value === "custom" ? null : { storeId, period: value });
  }

  function applyDates(event: FormEvent) {
    event.preventDefault();
    if (!fromDate || !throughDate) {
      showToast("Seleziona entrambe le date.", "error");
      return;
    }
    if (fromDate > throughDate) {
      showToast("La data iniziale deve precedere o coincidere con quella finale.", "error");
      return;
    }
    if (api.overview && !legacyOverview && Date.parse(throughDate) - Date.parse(fromDate) >= 31 * 86_400_000) {
      showToast("Seleziona un intervallo da uno a 31 giorni.", "error");
      return;
    }
    setQuery({ storeId, period: "custom", fromDate, throughDate });
  }

  function selectScope(value: AnalyticsScope) {
    setScope(value);
    setError(false);
    setReport(null);
    setWarehouse(null);
    setLoading(query !== null);
  }

  async function draftPrice(productId: string, proposedPriceCents: number) {
    if (!api.draftPriceProposal || writeInFlight.current || verifying || scope !== "store" || warehouse?.status !== "current") return;
    writeInFlight.current = true;
    setWriting(true);
    const previousIds = new Set(warehouse.proposals.map(proposal => proposal.id));
    let proposalId: string | null = null;
    try {
      proposalId = (await api.draftPriceProposal(storeId, { productId, proposedPriceCents })).id;
    } catch {
      // The write may have committed; refresh the proposal list before another attempt.
    } finally {
      reconciliation.current = { kind: "draft", proposalId, productId, proposedPriceCents, previousIds };
      setVerifying(true);
      writeInFlight.current = false;
      setWriting(false);
    }
  }

  async function confirmPrice(proposalId: string) {
    if (!api.confirmPriceProposal || writeInFlight.current || verifying || scope !== "store" || warehouse?.status !== "current") return;
    writeInFlight.current = true;
    setWriting(true);
    try {
      await api.confirmPriceProposal(storeId, proposalId);
    } catch {
      // The durable proposal status determines whether the price was applied.
    } finally {
      reconciliation.current = { kind: "confirm", proposalId };
      setVerifying(true);
      writeInFlight.current = false;
      setWriting(false);
    }
  }

  const metrics = warehouse && warehouse.status !== "unavailable" ? warehouse.totals : report;
  const timeZone = stores.find(store => store.id === storeId)?.timeZone ?? report?.range.timeZone ?? "Europe/Rome";
  const controlsDisabled = writing || verifying || planning;
  const insightFilters = query ? { scope, period: query.period,
    ...(query.period === "custom" ? { fromDate: query.fromDate, throughDate: query.throughDate } : {})
  } : null;

  return <section className={styles.panel} aria-labelledby={`${id}-title`}>
    <h2 id={`${id}-title`}>Vendite e ordini</h2>
    <div className={styles.controls}>
      {brandAvailable && <>
        <label htmlFor={`${id}-scope`}>Ambito</label>
        <select id={`${id}-scope`} value={scope} disabled={controlsDisabled}
          onChange={event => selectScope(event.target.value === "brand" ? "brand" : "store")}>
          <option value="store">Sede selezionata</option>
          <option value="brand">Sedi autorizzate dello stesso marchio</option>
        </select>
      </>}
      <label htmlFor={`${id}-period`}>Periodo</label>
      <select id={`${id}-period`} value={period} disabled={controlsDisabled}
        onChange={event => selectPeriod(event.target.value as PilotAnalyticsPeriod)}>
        <option value="today">Oggi</option>
        <option value="last_7_days">Ultimi 7 giorni</option>
        <option value="last_30_days">Ultimi 30 giorni</option>
        <option value="custom">Intervallo personalizzato</option>
      </select>
    </div>
    {period === "custom" && <form className={styles.controls} onSubmit={applyDates} noValidate>
      <label htmlFor={`${id}-from`}>Dal</label>
      <input id={`${id}-from`} type="date" value={fromDate} disabled={controlsDisabled} onChange={(event) => setFromDate(event.target.value)} />
      <label htmlFor={`${id}-through`}>Al</label>
      <input id={`${id}-through`} type="date" value={throughDate} disabled={controlsDisabled} onChange={(event) => setThroughDate(event.target.value)} />
      <button type="submit" disabled={controlsDisabled}>Applica</button>
    </form>}
    {writing ? <p role="status">Salvataggio della proposta…</p>
      : loading && <p role="status">{verifying ? "Verifica dell’esito della proposta…" : "Caricamento statistiche…"}</p>}
    {(error || verifying && !loading) && <div className={styles.controls}>
      {error && <p className={styles.period}>Statistiche non disponibili.</p>}
      <button type="button" onClick={() => setRetry(value => value + 1)}>{verifying ? "Verifica esito" : "Riprova"}</button>
      {scope === "brand" && <button type="button" onClick={() => selectScope("store")}>Torna alla sede</button>}
    </div>}
    {!brandAvailable && !error && !loading && scope === "brand" && <button type="button" onClick={() => selectScope("store")}>Torna alla sede</button>}
    {warehouse && <AnalyticsWarehouseStatus warehouse={warehouse} timeZone={timeZone} />}
    {metrics && <>
      {report && <p className={styles.period}>
        {warehouse?.status === "unavailable" && "Riepilogo operativo · "}
        {report.range.fromDate} — {report.range.throughDate} · {report.range.timeZone}
      </p>}
      <dl className={styles.metrics}>
        <div><dt>Ordini completati</dt><dd>{metrics.completedOrders}</dd></div>
        <div><dt>Vendite</dt><dd>{euro.format(metrics.salesCents / 100)}</dd></div>
        <div><dt>Valore medio ordine</dt><dd>{euro.format(metrics.averageOrderCents / 100)}</dd></div>
        <div><dt>Ordini annullati</dt><dd>{metrics.cancelledOrders}</dd></div>
      </dl>
    </>}
    {report && <>
      <h3>Prodotti più venduti</h3>
      {report.topProducts.length === 0 ? <p>Nessun prodotto venduto nel periodo.</p> :
        <ol className={styles.products}>{report.topProducts.map((product) => <li key={product.productId}>
          <span>{product.name}</span><strong>{product.quantity}</strong>
        </li>)}</ol>}
    </>}
    {warehouse && warehouse.status !== "unavailable" && <WeeklyForecast warehouse={warehouse} storeId={storeId} timeZone={timeZone} />}
    <StaffingProposals api={api} warehouse={warehouse} storeId={storeId} timeZone={timeZone} onActive={setPlanning} />
    {warehouse && warehouse.status !== "unavailable" && <>
      <AnalyticsWarehouseData warehouse={warehouse} stores={stores} />
      <AnalyticsMenuTelemetry warehouse={warehouse} storeId={storeId} catalog={catalog} />
    </>}
    {insightFilters && api.insight && <AnalyticsDot key={JSON.stringify(insightFilters)}
      storeId={storeId} filters={insightFilters} timeZone={timeZone} ask={api.insight}
      dataset={warehouse?.assistantAvailable === true && warehouse.status === "current"
        ? JSON.stringify([[...warehouse.storeIds].sort(), warehouse.fromDate, warehouse.throughDate, warehouse.metricVersion])
        : null} />}
    <AnalyticsPriceProposals
      warehouse={warehouse}
      draftPrice={api.draftPriceProposal ? draftPrice : undefined}
      confirmPrice={api.confirmPriceProposal ? confirmPrice : undefined}
      busy={controlsDisabled}
    />
  </section>;
}
