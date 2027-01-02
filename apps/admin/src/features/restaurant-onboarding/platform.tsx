"use client";

import type { AgreementApproval } from "@pizzaos/domain";
import { AgreementProof, AgreementUpdates, type NoticeAction } from "./agreements";
import agreementsLayout from "./agreements.module.css";
import { PrivacyRequests } from "./privacy-queue";
import { SandboxInvite } from "./sandbox-invite";
import { PlatformEnvironment } from "./platform-environment";
import { ExecutionPanel, type ExecutionControl } from "./execution";
import { PcPowerPanel, type PowerControl } from "./pc-power";
import { SentryPanel, type SentryControl } from "./sentry";
import { AgentsOverview } from "./agents";
import { BRAND_ASSETS } from "@pizzaos/brand";
import type { CommercialStore, PlatformAiUsage, RestaurantPlatformOverview, RestaurantSiteVisibility, RestaurantSiteVisibilityChange, RestaurantStoreOverview } from "@pizzaos/domain";
import { BrandLogo, Button } from "@pizzaos/ui";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { SignOutButton } from "../identity/components/sign-in-screen";
import { CommercialControls, type CommercialActions } from "./commercial-controls";
import { DemoTransfer, type TransferActions } from "./demo-transfer";
import { copyDestinations } from "@pizzaos/domain";
import { CopyReceipt, DuplicateStore, type CopyActions } from "./duplicate-store";
import { RestaurantInvoices } from "./restaurant-invoices";
import { ProposalCenter } from "./proposal-center";
import { billingLabels, errorMessage, formatDate, formatMoney, invoiceStatuses, openStripePage, stripeLabels } from "./presentation";
import styles from "./restaurant-onboarding.module.css";
import consoleStyles from "./platform.module.css";

export interface PlatformActions extends CommercialActions, CopyActions, TransferActions {
  inviteStripe(storeId: string, expectedRevision: string): Promise<{ status: "sent" | "uncertain" | "failed" }>;
  proposals?:import("@pizzaos/domain").ProposalApi;
  privacy?: import("@pizzaos/domain").PrivacyQueue;
  execution?: ExecutionControl;
  power?: PowerControl;
  sentry?: SentryControl;
  agentRun?(signal: AbortSignal, expectedId?: string | null): Promise<{ run: import("@pizzaos/domain").AgentRun | null }>;
  agentReports(signal?: AbortSignal): Promise<import("@pizzaos/domain").AgentReport[]>;
  aiUsage(signal?: AbortSignal): Promise<PlatformAiUsage>;
  cashOrders(storeId: string, change: { enabled: boolean; expectedRevision: string }): Promise<NonNullable<RestaurantStoreOverview["cashOrders"]>>;
  siteVisibility(storeId: string, change: RestaurantSiteVisibilityChange): Promise<RestaurantSiteVisibility>;
  platform(from: string, to: string, signal?: AbortSignal): Promise<RestaurantPlatformOverview>;
  renewal(storeId: string, expected: boolean, enabled: boolean): Promise<RestaurantStoreOverview>;
  agreementNotice?: NoticeAction;
  publish(storeId: string, subdomain: string, approval: AgreementApproval): Promise<RestaurantStoreOverview>;
  existingGrowCheckout(storeId: string): Promise<{ url: string }>;
}

export type PlatformSection = "agents" | "dashboard" | "restaurants" | "billing" | "integrations" | "marketing" | "releases";

const navigation = {
  dashboard: { href: "/piattaforma", label: "Dashboard PizzaOS", icon: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z" },
  restaurants: { href: "/piattaforma/pizzerie", label: "Pizzerie", icon: "M3 9l2-5h14l2 5v3H3z M5 12v8h14v-8 M9 20v-5h6v5" },
  billing: { href: "/piattaforma/canoni", label: "Canoni PizzaOS", icon: "M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6" },
  marketing: { href: "/piattaforma/sito-e-marketing", label: "Sito e marketing", icon: "M3 4h18v16H3z M3 9h18 M9 9v11" },
  agents: { href: "/piattaforma/agenti", label: "Agenti AI", icon: "M9 3h6v5H9z M3 16h6v5H3z M15 16h6v5h-6z M12 8v4 M6 16v-4h12v4" },
  releases: { href: "/piattaforma/ambienti", label: "Ambienti e rilasci", icon: "M3 3h18v6H3z M3 15h18v6H3z M7 6h2 M7 18h2" },
  integrations: { href: "/piattaforma/integrazioni", label: "Integrazioni", icon: "M9 3v6H3v6h6v6h6v-6h6V9h-6V3z" }
} as const;

const romeDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" });
const invoiceDate = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", year: "numeric" });
const stages = ["In attesa del primo pagamento", "In preparazione", "Pronta da pubblicare", "Pubblicata", "Sede esistente"];

function rowKey(row: RestaurantStoreOverview) { return row.registrationId ?? row.storeId ?? ""; }
function restaurantHref(row: RestaurantStoreOverview) {
  return `${navigation.restaurants.href}?${new URLSearchParams({ pizzeria: rowKey(row) })}`;
}

function currentMonth() {
  const to = romeDate.format(new Date());
  return { from: `${to.slice(0, 7)}-01`, to };
}

function publicationLabel(row: RestaurantStoreOverview) {
  if (!row.storeId) return row.billingStatus === "pending" ? stages[0] : stages[1];
  if (row.registrationId === null) return row.subdomain ? stages[3] : stages[4];
  return row.publishedAt || row.publication?.status === "published" ? stages[3] : row.canPublish ? stages[2] : stages[1];
}

const publicationLabels = {
  agreements: "Accordi della pizzeria da confermare.",
  first_payment: "Primo pagamento da confermare.",
  store_not_provisioned: "Creazione della sede in attesa.",
  billing: "Canone da regolarizzare.",
  stripe: "Stripe deve abilitare carte e versamenti.",
  address: "Conferma l’indirizzo nel Profilo della sede.",
  menu: "Pubblica un menu con almeno un prodotto disponibile in una categoria visibile.",
  ordering_domain: "Dominio ordini della piattaforma da configurare."
} as const;

type Change =
  | { kind: "renewal"; expected: boolean; enabled: boolean }
  | { kind: "cash"; enabled: boolean; expectedRevision: string }
  | ({ kind: "site" } & RestaurantSiteVisibilityChange)
  | { kind: "publish"; subdomain: string; approval: AgreementApproval };

type Feedback = { message: string; error: boolean; previousAttempt?: string | null };
type PendingCheck = { key: string; change: Change; message: string; canConfirm: boolean; confirmedRevision?: string };

function matchesChange(row: RestaurantStoreOverview | undefined, change: Change) {
  if (change.kind === "cash") return row?.cashOrders?.enabled === change.enabled
    && row.cashOrders.revision !== change.expectedRevision;
  if (change.kind === "site") return row?.siteVisibility?.hidden === change.hidden
    && row.siteVisibility.revision !== change.expectedRevision;
  return change.kind === "publish" ? Boolean(row?.publishedAt && row.subdomain === change.subdomain
    && row.agreements?.receipt?.id === change.approval.receiptId && row.agreements.receipt.checkedAt)
    : row?.renews === change.enabled;
}

function successMessage(change: Change) {
  if (change.kind === "cash") return ""; // The action switches only after the authoritative reread.
  if (change.kind === "site") return change.hidden ? "Sito oscurato." : "Sito riattivato.";
  return change.kind === "publish" ? "Pizzeria pubblicata."
    : change.enabled ? "Rinnovo automatico riattivato." : "Disdetta programmata a fine periodo.";
}

function usePlatformState(api: PlatformActions, actorId: string) {
  const [transferDrafts] = useState<TransferDrafts>(() => new Map());
  const [view, setView] = useState<RestaurantPlatformOverview | null>(null);
  const [period, setPeriod] = useState(currentMonth);
  const [dates, setDates] = useState(period);
  const [loadedPeriod, setLoadedPeriod] = useState(period);
  const [version, setVersion] = useState(0);
  const [reading, setReading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [readError, setReadError] = useState("");
  const [feedback, setFeedback] = useState<Record<string, Feedback>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const alive = useRef(false);
  const writing = useRef(false);
  const latestRead = useRef<AbortController | null>(null);
  const pendingCheck = useRef<PendingCheck | null>(null);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    latestRead.current = controller;
    setReading(true);
    setReadError("");
    void api.platform(period.from, period.to, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      const check = pendingCheck.current;
      if (check) {
        const updated = result.restaurants.find(row => rowKey(row) === check.key);
        const revision = check.change.kind === "cash" ? updated?.cashOrders?.revision : updated?.siteVisibility?.revision;
        const confirmed = check.canConfirm && matchesChange(updated, check.change)
          && (!check.confirmedRevision || revision === check.confirmedRevision);
        const message = confirmed ? successMessage(check.change) : check.message;
        setFeedback(previous => ({ ...previous, [check.key]: { message, error: !confirmed } }));
        pendingCheck.current = null;
      }
      setView(result);
      setLoadedPeriod(period);
    }).catch(failure => {
      if (!controller.signal.aborted) setReadError(errorMessage(failure));
    }).finally(() => {
      if (!controller.signal.aborted) setReading(false);
    });
    return () => controller.abort();
  }, [api, period, version]);

  function refresh(nextPeriod?: typeof period) {
    latestRead.current?.abort();
    setReading(true);
    setReadError("");
    if (nextPeriod) setPeriod({ ...nextPeriod });
    else setVersion(value => value + 1);
  }

  async function mutate(row: RestaurantStoreOverview, change: Change) {
    const storeId = row.storeId;
    if (!storeId || reading || readError || writing.current || pendingCheck.current) return;
    const key = rowKey(row);
    writing.current = true;
    setBusy(true);
    setFeedback(previous => ({ ...previous, [key]: { message: "", error: false } }));
    try {
      const saved = await (change.kind === "publish" ? api.publish(storeId, change.subdomain, change.approval)
        : change.kind === "cash" ? api.cashOrders(storeId, { enabled: change.enabled, expectedRevision: change.expectedRevision })
        : change.kind === "site" ? api.siteVisibility(storeId, { hidden: change.hidden, expectedRevision: change.expectedRevision })
        : api.renewal(storeId, change.expected, change.enabled));
      if (alive.current) {
        pendingCheck.current = { key, change, message: "Modifica non confermata. Verifica lo stato e riprova.", canConfirm: true,
          confirmedRevision: saved && "revision" in saved ? saved.revision : undefined };
      }
    } catch (failure) {
      if (alive.current) {
        const status = failure instanceof Error && "status" in failure ? failure.status : undefined;
        const rejected = typeof status === "number" && status >= 400 && status < 500;
        pendingCheck.current = { key, change, message: errorMessage(failure), canConfirm: !rejected };
      }
    } finally {
      writing.current = false;
      if (alive.current) {
        refresh();
        setBusy(false);
      }
    }
  }

  async function inviteStripe(row: RestaurantStoreOverview) {
    const invitation = row.connectInvitation;
    if (!row.storeId || !invitation || reading || readError || writing.current || pendingCheck.current) return;
    const key = rowKey(row);
    writing.current = true;
    setBusy(true);
    let message = "Invio da verificare";
    try {
      await api.inviteStripe(row.storeId, invitation.revision);
    } catch (failure) {
      if (failure instanceof Error && "status" in failure && typeof failure.status === "number"
        && failure.status >= 400 && failure.status < 500) message = "Invio non riuscito";
    } finally {
      writing.current = false;
      if (alive.current) {
        // Only a new persisted receipt can confirm this operation. A webhook
        // changes the store revision even if the email never left the browser.
        setFeedback(previous => ({ ...previous, [key]: { message, error: true, previousAttempt: invitation.attemptId } }));
        refresh();
        setBusy(false);
      }
    }
  }

  async function startGrowCheckout(row: RestaurantStoreOverview, isCurrent: () => boolean) {
    const storeId = row.storeId;
    if (!storeId || !row.canStartExistingGrowCheckout || reading || readError || writing.current || pendingCheck.current) return;
    const key = rowKey(row);
    writing.current = true;
    setBusy(true);
    setFeedback(previous => ({ ...previous, [key]: { message: "", error: false } }));
    try {
      const checkout = await api.existingGrowCheckout(storeId);
      if (alive.current && isCurrent()) openStripePage(checkout.url);
    } catch (failure) {
      if (alive.current) setFeedback(previous => ({ ...previous, [key]: { message: errorMessage(failure), error: true } }));
    } finally {
      writing.current = false;
      if (alive.current) {
        refresh();
        setBusy(false);
      }
    }
  }

  const revokeAgentAccess = useCallback(() => {
    setView(current => current && { ...current, canReadAgents: false });
  }, []);
  return { actorId, api, revokeAgentAccess, version, view, loadedPeriod, dates, setDates, reading, busy, readError, feedback, drafts, setDrafts, transferDrafts, refresh, mutate, inviteStripe, startGrowCheckout };
}

const PlatformContext = createContext<(ReturnType<typeof usePlatformState> & { sandboxAvailable: boolean }) | null>(null);

export function RestaurantPlatformProvider({ api, children, actorId, sandboxAvailable = false }: { actorId: string; api: PlatformActions; children: ReactNode; sandboxAvailable?: boolean }) {
  const state = usePlatformState(api, actorId);
  return <PlatformContext.Provider value={{ ...state, sandboxAvailable }}>{children}</PlatformContext.Provider>;
}

function usePlatform() {
  const state = useContext(PlatformContext);
  if (!state) throw new Error("Missing RestaurantPlatformProvider.");
  return state;
}

export function PrivateProposals({selected}:{selected:string}){
  const {actorId,api,view,readError,sandboxAvailable}=usePlatform();
  if(readError)return <p role="alert">{readError}</p>;
  if(!view||!api.proposals)return <p role="status">Apro le proposte…</p>;
  return <>
    {view.releaseTarget && <header className={consoleStyles.header}>
      <PlatformEnvironment key={actorId} operational={view.copyDestinations?.includes("sandbox")} target={view.releaseTarget} sandboxAvailable={sandboxAvailable} />
    </header>}
    <ProposalCenter key={actorId} api={api.proposals} view={view} selected={selected}/>
  </>;
}

function PeriodForm() {
  const { dates, setDates, busy, reading, refresh } = usePlatform();
  return <form className={`${styles.filters} ${consoleStyles.period}`} onSubmit={event => {
    event.preventDefault();
    if (!busy && !reading) refresh(dates);
  }}>
    <label>Dal<input type="date" value={dates.from} max={dates.to || undefined} required
      onChange={event => setDates(previous => ({ ...previous, from: event.target.value }))} /></label>
    <label>Al<input type="date" value={dates.to} min={dates.from || undefined} required
      onChange={event => setDates(previous => ({ ...previous, to: event.target.value }))} /></label>
    <Button type="submit" disabled={busy || reading}>Applica periodo</Button>
  </form>;
}

function PlatformIcon({ path }: { path: string }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
    <path d={path} strokeLinejoin="round" strokeLinecap="round" />
  </svg>;
}

function Metrics({ view, dashboard }: { view: RestaurantPlatformOverview; dashboard: boolean }) {
  const metrics = [
    { label: "Canoni incassati nel periodo", value: formatMoney(view.collectedCents),
      icon: "M20 6c0 2-3.6 3.5-8 3.5S4 8 4 6s3.6-3.5 8-3.5S20 4 20 6z M4 6v6c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5V6 M4 12v6c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5v-6" },
    { label: "Insoluti", value: formatMoney(view.outstandingCents), icon: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7v6 M12 17h.01" },
    { label: "Rinnovi nei prossimi 30 giorni", value: view.upcomingRenewals, icon: "M4 5h16v16H4z M8 3v4 M16 3v4 M4 10h16" }
  ];
  return <dl className={consoleStyles.metrics}>
    {metrics.map(({ label, value, icon }) => <div key={label}>
      <dt>{dashboard && <span className={consoleStyles.metricIcon}><PlatformIcon path={icon} /></span>}{label}</dt>
      <dd>{value}</dd>
    </div>)}
  </dl>;
}

const count = new Intl.NumberFormat("it-IT");
const usageMonth = new Intl.DateTimeFormat("it-IT", { month: "long", year: "numeric", timeZone: "UTC" });

function AiUsageCard() {
  const { api, version } = usePlatform();
  const [usage, setUsage] = useState<PlatformAiUsage>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    void api.aiUsage(controller.signal).then(result => {
      if (!controller.signal.aborted) setUsage(result);
    }).catch(failure => {
      if (!controller.signal.aborted) setError(errorMessage(failure));
    });
    return () => controller.abort();
  }, [api, version]);
  return <section className={consoleStyles.card} aria-labelledby="platform-ai-title">
    <div className={consoleStyles.toolbar}>
      <h2 id="platform-ai-title">Consumo AI</h2>
      <a className={styles.textButton} href="https://platform.openai.com/account/billing" target="_blank" rel="noreferrer">Apri fatturazione OpenAI</a>
    </div>
    {error ? <p className={styles.error} role="alert">{error}</p> : usage ? <>
      <p>{usageMonth.format(new Date(`${usage.month}-01T00:00:00Z`))} · Rilevazione dal {invoiceDate.format(new Date(usage.trackingSince))}</p>
      <dl className={consoleStyles.metrics}>
        <div><dt>Token rilevati</dt><dd>{count.format(usage.totalTokens)}</dd></div>
        <div><dt>Token in ingresso</dt><dd>{count.format(usage.inputTokens)}</dd></div>
        <div><dt>Token in uscita</dt><dd>{count.format(usage.outputTokens)}</dd></div>
      </dl>
      <p>Richieste senza conteggio disponibile: {count.format(usage.unmeasuredRequests)}</p>
    </> : <p role="status">Caricamento consumo AI…</p>}
  </section>;
}

type Demo = Extract<CommercialStore, { environment: "sandbox" }>;
type Environment = RestaurantPlatformOverview["environment"];

function EnvironmentBadge({ environment }: { environment: Environment }) {
  return environment === "sandbox" ? <span className={consoleStyles.sandbox}>Sandbox</span>
    : environment === "production" ? <span className={consoleStyles.published}>Produzione</span> : null;
}

function RestaurantsTable({ rows, selected, environment, demos = [], demo }: {
  rows: RestaurantStoreOverview[]; selected?: string; environment?: Environment; demos?: Demo[]; demo?: string;
}) {
  if (!rows.length && !demos.length) return <p>Nessuna pizzeria trovata.</p>;
  return <div className={styles.tableWrap}><table className={`${styles.table} ${consoleStyles.table}`}>
    <thead><tr><th>Pizzeria</th>{environment && <th>Ambiente</th>}<th>Avanzamento</th><th>Canone</th><th>Stripe ordini</th><th>Fine periodo</th></tr></thead>
    <tbody>{rows.map(row => {
      const current = rowKey(row) === selected;
      const stage = publicationLabel(row);
      return <tr key={rowKey(row)} className={current ? consoleStyles.selected : undefined}>
        <th scope="row">
          <Link id={`platform-restaurant-${rowKey(row)}`} className={styles.textButton} href={restaurantHref(row)}
            aria-current={current ? "true" : undefined}>{row.name}</Link>
          {row.email && <small>{row.email}</small>}
          {row.agreements?.reviewRequired && <strong>Accordi da valutare</strong>}
          {row.siteVisibility?.hidden && <small>Sito oscurato</small>}
        </th>
        {environment && <td><EnvironmentBadge environment={environment} /></td>}
        <td><span className={stage === stages[3] ? consoleStyles.published : undefined}>{stage}</span></td>
        <td>{row.billingStatus ? billingLabels[row.billingStatus] : "—"}</td>
        <td>{row.connectStatus ? stripeLabels[row.connectStatus] : "—"}</td>
        <td>{row.periodEndsAt ? formatDate(row.periodEndsAt) : "—"}</td>
      </tr>;
    })}
    {demos.map(row => <tr key={"demo:" + row.id} className={row.id === demo ? consoleStyles.selected : undefined}>
      <th scope="row"><Link className={styles.textButton} id={`platform-demo-${row.id}`}
        aria-current={row.id === demo ? "true" : undefined}
        href={navigation.restaurants.href + "?" + new URLSearchParams({ demo: row.id })}>{row.name}</Link></th>
      <td><EnvironmentBadge environment="sandbox" /></td>
      <td>{row.linked ? "Già registrata" : "Demo"}</td><td>—</td><td>—</td><td>—</td>
    </tr>)}</tbody>
  </table></div>;
}

type TransferDrafts = Map<string, import("@pizzaos/domain").StoreCopyOptions>;

function DemoDetail({ row, drafts }: { row: Demo; drafts: TransferDrafts }) {
  const { actorId, api, refresh, busy, reading, readError } = usePlatform();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  return <section className={`${consoleStyles.card} ${consoleStyles.detail}`} aria-labelledby="platform-demo-title">
    <div className={styles.pageTitle}>
      <h2 id="platform-demo-title" tabIndex={-1} ref={heading}>{row.name}</h2>
      <Link aria-label="Chiudi dettaglio" className={consoleStyles.close} href={navigation.restaurants.href}>×</Link>
    </div>
    <p><EnvironmentBadge environment="sandbox" /> {row.linked ? "Già registrata" : "Demo"}</p>
    <DemoTransfer id={row.id} linked={row.linked} api={api} actorId={actorId} drafts={drafts}
      disabled={Boolean(busy || reading || readError)} refresh={refresh} />
  </section>;
}

function RestaurantDetail({ detail, environment, source, connected }: { connected?: RestaurantPlatformOverview["copyDestinations"]; source?: import("@pizzaos/domain").ReleaseTarget; detail: RestaurantStoreOverview; environment: Environment }) {
  const { actorId, api, refresh, busy, reading, readError, feedback, drafts, setDrafts, mutate, inviteStripe, startGrowCheckout } = usePlatform();
  const heading = useRef<HTMLHeadingElement>(null);
  const displayed = useRef(false);
  const [confirmation, setConfirmation] = useState<Extract<Change, { kind: "renewal" }> | null>(null);
  const [cashConfirmation, setCashConfirmation] = useState<Extract<Change, { kind: "cash" }> | null>(null);
  const [siteConfirmation, setSiteConfirmation] = useState<string | null>(null);
  const key = rowKey(detail);
  const subdomain = drafts[key] ?? detail.subdomain ?? "";
  const invitation = detail.connectInvitation;
  const previous = feedback[key];
  const result = previous?.previousAttempt === undefined || (
    previous.previousAttempt === invitation?.attemptId && !reading && !busy && !readError
  ) ? previous : undefined;
  const disabled = busy || reading || Boolean(readError);
  const cash = detail.cashOrders;
  const cashAction = (enable: boolean) => enable ? "Abilita ordini in contanti" : "Disabilita ordini in contanti";
  const canEnable = Boolean(detail.subdomain && !detail.siteVisibility?.hidden);
  const changed = confirmation !== null && confirmation.expected !== detail.renews;

  useEffect(() => {
    displayed.current = true;
    heading.current?.focus();
    return () => { displayed.current = false; };
  }, []);

  return <section className={`${consoleStyles.card} ${consoleStyles.detail}`} aria-labelledby="platform-restaurant-title">
    <div className={styles.pageTitle}>
      <h2 id="platform-restaurant-title" tabIndex={-1} ref={heading}>{detail.name}</h2>
      <Link aria-label="Chiudi dettaglio" className={consoleStyles.close} href={navigation.restaurants.href}>×</Link>
    </div>
    <p><span className={publicationLabel(detail) === stages[3] ? consoleStyles.published : undefined}>
      {publicationLabel(detail)}
    </span>{detail.publication?.status === "pilot" && detail.subdomain && <small className={consoleStyles.pilot}>{stages[4]}</small>}</p>
    <dl className={consoleStyles.facts}>
      {environment && <div><dt>Ambiente</dt><dd><EnvironmentBadge environment={environment} /></dd></div>}
      {detail.subdomain && <div><dt>Sottodominio ordini</dt><dd>{detail.subdomain}</dd></div>}
      <div><dt>Canone</dt><dd>{detail.billingStatus ? billingLabels[detail.billingStatus] : "—"}</dd></div>
      <div><dt>Stripe ordini</dt><dd>{detail.connectStatus ? stripeLabels[detail.connectStatus] : "—"}</dd></div>
      {detail.graceEndsAt && <div><dt>Fine tolleranza</dt><dd>{formatDate(detail.graceEndsAt)}</dd></div>}
    </dl>
    {detail.agreements && detail.storeId && <div className={agreementsLayout.content}>
      <h3>Accordi della pizzeria</h3>
      {detail.agreements.reviewRequired && <p role="alert">Accettazione mancante alla decorrenza. Valuta manualmente la situazione della sede.</p>}
      {detail.agreements.missedDeadlines?.map(item => <p key={item.version}>
        Versione {item.version} · Scadenza {new Date(item.effectiveAt).toLocaleString("it-IT")} · {item.acceptedAt
          ? "Accettazione tardiva del " + new Date(item.acceptedAt).toLocaleString("it-IT") : "Nessuna accettazione"}
      </p>)}
      {detail.agreements.effectiveAt && <p>Decorrenza prevista il {new Date(detail.agreements.effectiveAt).toLocaleString("it-IT")}.</p>}
      {detail.agreements.version && <small>Versione {detail.agreements.version}</small>}
      {detail.agreements.receipt && <AgreementProof receipt={detail.agreements.receipt} />}
      <Link className={styles.textButton} href={`/operazioni/accordi?${new URLSearchParams({ sede: detail.storeId })}`}>Consulta documenti e conferme</Link>
    </div>}
    {detail.publication?.status === "blocked" && <ul aria-label="Requisiti di pubblicazione" className={consoleStyles.blockers}>
      {detail.publication.blockers.map(blocker => <li key={blocker}>{publicationLabels[blocker]}</li>)}
    </ul>}
    {result?.message && <p className={result.error ? styles.error : undefined} role={result.error ? "alert" : "status"}>{result.message}</p>}
    {invitation && detail.connectStatus && ["not_connected", "action_required", "restricted"].includes(detail.connectStatus) && <>
      {invitation.status && result?.previousAttempt === undefined && !busy && !reading && !readError && <p role="status">
        {invitation.status === "sent" ? "Invito inviato" : invitation.status === "failed" ? "Invio non riuscito" : "Invio da verificare"}
      </p>}
      <Button type="button" variant="secondary" disabled={disabled || invitation.status === "uncertain"}
        onClick={() => void inviteStripe(detail)}>
        Invita a configurare Stripe
      </Button>
    </>}
    {cash && (cashConfirmation === null
      ? <Button type="button" variant="secondary" disabled={disabled || (!cash.enabled && !canEnable)}
          onClick={() => setCashConfirmation({ kind: "cash", enabled: !cash.enabled, expectedRevision: cash.revision })}>
          {cashAction(!cash.enabled)}
        </Button>
      : <div className={styles.confirmation}>
          <p>{cash.revision === cashConfirmation.expectedRevision
            ? <>{cashAction(cashConfirmation.enabled)} · {detail.name}</>
            : "La configurazione è cambiata. Ricarica la sede e ripeti la modifica."}</p>
          <Button type="button" disabled={disabled || cash.revision !== cashConfirmation.expectedRevision
            || (cashConfirmation.enabled && !canEnable)} onClick={() => {
            void mutate(detail, cashConfirmation);
            setCashConfirmation(null);
          }}>Conferma</Button>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => setCashConfirmation(null)}>Annulla</Button>
        </div>)}
    {detail.siteVisibility && (siteConfirmation === null
      ? <Button type="button" variant="secondary" disabled={disabled} onClick={() => {
        const visibility = detail.siteVisibility;
        if (!visibility) return;
        if (visibility.hidden) void mutate(detail, { kind: "site", hidden: false, expectedRevision: visibility.revision });
        else setSiteConfirmation(visibility.revision);
      }}>{detail.siteVisibility.hidden ? "Riattiva sito" : "Oscura sito"}</Button>
      : <div className={styles.confirmation}>
        <p>{detail.siteVisibility.revision === siteConfirmation
          ? "Oscurare il sito di questa sede? I clienti possono seguire gli ordini già avviati."
          : "La visibilità del sito è cambiata. Verifica lo stato prima di confermare."}</p>
        <Button type="button" disabled={disabled || detail.siteVisibility.revision !== siteConfirmation} onClick={() => {
          void mutate(detail, { kind: "site", hidden: true, expectedRevision: siteConfirmation });
          setSiteConfirmation(null);
        }}>Conferma</Button>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => setSiteConfirmation(null)}>Annulla</Button>
      </div>)}
    {detail.canStartExistingGrowCheckout && <Button type="button" disabled={disabled}
      onClick={() => void startGrowCheckout(detail, () => displayed.current)}>Vai al pagamento</Button>}
    {detail.commercial && <CommercialControls key={key + detail.commercial.revision} overview={detail}
      api={api} disabled={disabled} superadmin refresh={refresh} />}
    {(!detail.commercial || detail.commercial.method === "stripe") && detail.renews !== null && detail.billingStatus !== "ended" && detail.billingStatus !== "pending" && (
      confirmation === null
        ? <Button type="button" variant="secondary" disabled={disabled}
            onClick={() => setConfirmation({ kind: "renewal", expected: detail.renews === true, enabled: detail.renews === false })}>
            {detail.renews ? "Programma disdetta" : "Riattiva rinnovo"}
          </Button>
        : <div className={styles.confirmation}>
          <p>{changed ? "Il rinnovo è cambiato. Verifica lo stato prima di confermare."
            : confirmation.enabled ? "Riattivare il rinnovo automatico?" : "Disattivare il rinnovo alla fine del periodo corrente?"}</p>
          <Button type="button" disabled={disabled || changed} onClick={() => {
            void mutate(detail, confirmation);
            setConfirmation(null);
          }}>Conferma</Button>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => setConfirmation(null)}>Annulla</Button>
        </div>
    )}
    {detail.canPublish && !detail.publishedAt && detail.agreements?.receipt &&
      <form className={styles.filters} key={detail.agreements.receipt.id} onSubmit={event => {
      event.preventDefault();
      const receiptId = detail.agreements?.receipt?.id;
      if (!receiptId || !new FormData(event.currentTarget).has("register")) return;
      void mutate(detail, { kind: "publish", subdomain, approval: { receiptId, checkedRegister: true } });
    }}>
      <div><label className={agreementsLayout.check}><input name="register" type="checkbox" required disabled={disabled} />
        Ho verificato sulla visura che {detail.agreements.receipt.fullName} può rappresentare la pizzeria.
      </label></div>
      <label>Sottodominio ordini<input value={subdomain} onChange={event => {
        const value = event.target.value.toLowerCase();
        setDrafts(previous => ({ ...previous, [key]: value }));
      }} autoCapitalize="none" spellCheck={false} maxLength={63} pattern="[a-z0-9](?:[a-z0-9\-]{0,61}[a-z0-9])?"
        required disabled={disabled} /></label>
      <Button type="submit" disabled={disabled}>Pubblica pizzeria</Button>
    </form>}
    {detail.storeId && <DuplicateStore actorId={actorId} key={JSON.stringify([actorId, detail.storeId])} storeId={detail.storeId} api={api} disabled={disabled} refresh={refresh} />}
    {source && detail.storeId && copyDestinations(source).map(destination =>
      <DuplicateStore key={JSON.stringify([actorId, detail.storeId, source, destination])}
        actorId={actorId} storeId={detail.storeId ?? ""} api={api} disabled={disabled}
        source={source} destination={destination} connected={connected?.includes(destination) ?? false} refresh={refresh} />)}
    {detail.registrationId && <RestaurantInvoices invoices={detail.invoices} />}
    {detail.storeId && <Link className={styles.primaryLink}
      href={`/operazioni?${new URLSearchParams({ sede: detail.storeId })}`}>Entra nella pizzeria</Link>}
  </section>;
}

function Restaurants({ view, selected, demo }: { view: RestaurantPlatformOverview; selected: string; demo?: string }) {
  const { actorId, transferDrafts, api, refresh } = usePlatform();
  const [environment, filterEnvironment] = useState("");
  const demos = view.environment === "production"
    ? view.commercialStores?.filter((row): row is Demo => row.environment === "sandbox") ?? [] : [];
  const [query, setQuery] = useState("");
  const [billing, setBilling] = useState("");
  const [connect, setConnect] = useState("");
  const [stage, setStage] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const selection = selected ? "restaurant-" + selected : demo ? "demo-" + demo : "";
  const previousSelection = useRef(selection);
  const normalized = query.trim().toLocaleLowerCase("it-IT");
  const rows = view.restaurants.filter(row =>
    (!environment || view.environment === environment) &&
    (!normalized || [row.name, row.email, row.subdomain].some(value => value?.toLocaleLowerCase("it-IT").includes(normalized))) &&
    (!billing || row.billingStatus === billing) && (!connect || row.connectStatus === connect) &&
    (!stage || publicationLabel(row) === stage));
  const detail = selected ? view.restaurants.find(row => rowKey(row) === selected) : undefined;
  const demoDetail = !selected && demo ? demos.find(row => row.id === demo) : undefined;
  const visibleDemos = demos.filter(row => (!environment || environment === "sandbox") && !billing && !connect
    && (!stage || stage === (row.linked ? "Già registrata" : "Demo"))
    && row.name.toLocaleLowerCase("it-IT").includes(normalized));

  useEffect(() => {
    if (!selection && previousSelection.current) {
      const link = document.getElementById(`platform-${previousSelection.current}`);
      (link ?? search.current)?.focus();
    }
    previousSelection.current = selection;
  }, [selection]);

  return <div className={detail || demoDetail ? consoleStyles.split : undefined}>
    <section className={consoleStyles.card} aria-label="Pizzerie">
      <CopyReceipt key={actorId} api={api} target={view.releaseTarget} />
      {api.agreementNotice && <AgreementUpdates action={api.agreementNotice} refresh={refresh} />}
      <div className={`${styles.filters} ${consoleStyles.filterGrid}`}>
        <label>Cerca<input ref={search} type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
        {view.environment === "production" && <label>Ambiente<select value={environment} onChange={event => filterEnvironment(event.target.value)}>
          <option value="">Tutti</option><option value="sandbox">Sandbox</option><option value="production">Produzione</option>
        </select></label>}
        <label>Avanzamento<select value={stage} onChange={event => setStage(event.target.value)}>
          <option value="">Tutti</option>{(view.environment === "production" ? [...stages, "Demo", "Già registrata"] : stages).map(label => <option key={label}>{label}</option>)}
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
      <RestaurantsTable rows={rows} selected={selected} environment={view.environment} demos={visibleDemos} demo={demo} />
    </section>
    {detail && <RestaurantDetail connected={view.copyDestinations} source={view.releaseTarget} key={rowKey(detail)} detail={detail} environment={view.environment} />}
    {demoDetail && <DemoDetail key={JSON.stringify([actorId, demoDetail.id])} row={demoDetail} drafts={transferDrafts} />}
    {selection && !detail && !demoDetail && <p role="status">Nessuna pizzeria trovata.</p>}
  </div>;
}

function PlatformInvoices({ view }: { view: RestaurantPlatformOverview }) {
  const { loadedPeriod } = usePlatform();
  const invoices = view.restaurants.flatMap(row => row.invoices.flatMap(invoice => {
    if (!invoice.issuedAt || invoice.status === "draft") return [];
    const day = romeDate.format(new Date(invoice.issuedAt));
    return loadedPeriod.from <= day && day <= loadedPeriod.to ? [{ row, invoice, issuedAt: invoice.issuedAt }] : [];
  })).sort((left, right) => right.issuedAt.localeCompare(left.issuedAt) || left.invoice.id.localeCompare(right.invoice.id));

  return <section className={consoleStyles.card} aria-labelledby="platform-invoices-title">
    <h2 id="platform-invoices-title">Fatture</h2>
    <p className={consoleStyles.hint}>Le fatture seguono la data di emissione. Gli incassi seguono la data di pagamento.</p>
    <div className={styles.tableWrap}><table className={`${styles.table} ${consoleStyles.table}`}>
      <thead><tr><th>Pizzeria</th><th>Fattura</th><th>Stato</th><th>Totale</th><th>Data</th></tr></thead>
      <tbody>{invoices.length ? invoices.map(({ row, invoice, issuedAt }) => <tr key={invoice.id}>
        <th scope="row"><Link className={styles.textButton} href={restaurantHref(row)}>{row.name}</Link></th>
        <td>{invoice.url?.startsWith("https://")
          ? <a href={invoice.url} target="_blank" rel="noreferrer" aria-label={`Apri fattura ${invoice.number ?? ""}`.trim()}>{invoice.number ?? "Apri fattura"}</a>
          : invoice.number ?? "—"}</td>
        <td>{invoiceStatuses[invoice.status] ?? "Stato non disponibile"}</td>
        <td>{formatMoney(invoice.totalCents)}</td><td>{invoiceDate.format(new Date(issuedAt))}</td>
      </tr>) : <tr><td className={consoleStyles.empty} colSpan={5}>Nessuna fattura</td></tr>}</tbody>
    </table></div>
  </section>;
}

function RefreshButton() {
  const { busy, reading, readError, refresh } = usePlatform();
  return <Button variant="secondary" type="button" disabled={busy || reading} onClick={() => refresh()}>
    {readError ? "Riprova" : "Aggiorna dati"}
  </Button>;
}

export function RestaurantPlatformScreen({ section, selected = "", demo, integrations, marketing, releases }: { section: PlatformSection; selected?: string; demo?: string; integrations?: ReactNode; marketing?: ReactNode; releases?: ReactNode }) {
  const independent = section === "releases" || section === "agents" || section === "integrations" || section === "marketing";
  const { view, reading, readError, api, actorId, revokeAgentAccess, sandboxAvailable } = usePlatform();
  const agentBoard = <>
    {view?.sentryPilot && api.power && <PcPowerPanel control={api.power} onDenied={revokeAgentAccess} />}
    <AgentsOverview read={api.agentReports} control={api.agentRun} onDenied={revokeAgentAccess}
      sentry={view?.sentryPilot && api.sentry ? <SentryPanel control={api.sentry} onDenied={revokeAgentAccess} /> : undefined} />
  </>;
  return <div className={consoleStyles.shell}>
    <aside className={consoleStyles.sidebar}>
      <BrandLogo src={BRAND_ASSETS.logo} width={156} />
      <nav aria-label="Piattaforma">
        {Object.entries(navigation).filter(([key]) => key !== "releases" || (view?.releaseTarget === "pilot" && !readError)).filter(([key]) => key !== "agents" || (view?.canReadAgents && !readError)).map(([key, item]) => <Link key={key} href={item.href} aria-current={key === section ? "page" : undefined}>
          <PlatformIcon path={item.icon} />{item.label}
        </Link>)}
      </nav>
      <SignOutButton allowDemo={false} />
    </aside>
    <main className={consoleStyles.content}>
      <header className={consoleStyles.header}>
        <h1>{navigation[section].label}</h1>
        <div className={styles.actions}>
          {section !== "dashboard" && !independent && <RefreshButton />}
          {section !== "billing" && !independent && <Link className={styles.primaryLink} href="/operazioni/profilo?nuova=1">Nuova sede</Link>}
        </div>
        {view?.releaseTarget && !readError && <PlatformEnvironment key={actorId} operational={view.copyDestinations?.includes("sandbox")} target={view.releaseTarget} sandboxAvailable={sandboxAvailable} />}
      </header>
      {section === "dashboard" && view?.releaseTarget === "sandbox" && !readError && <SandboxInvite key={actorId} />}
      {section === "releases" && (reading && !view ? <p role="status">Verifica accesso…</p> :
        !readError && view?.releaseTarget === "pilot" ? <div key={actorId}>{releases}</div> : <p role="alert">{readError || "Accesso riservato al Pilot."}</p>)}
      {section === "integrations" && integrations}
      {section === "marketing" && marketing}
      {section === "agents" && (readError ? <p role="alert">{readError}</p> :
        reading ? <p role="status">Verifica accesso…</p> :
        view?.canReadAgents ? <div key={actorId}>
          {view.sentryPilot && api.execution ?
            <ExecutionPanel control={api.execution} onDenied={revokeAgentAccess}>{agentBoard}</ExecutionPanel> : agentBoard}</div> :
        <p role="alert">Accesso riservato.</p>)}
      {!independent && readError && <p className={styles.error} role="alert">{readError}</p>}
      {!independent && reading && <p role="status" className={view && !readError ? consoleStyles.visuallyHidden : undefined}>Aggiornamento dati…</p>}
      {section !== "restaurants" && !independent && <section className={consoleStyles.card} aria-label="Canoni PizzaOS">
        <div className={consoleStyles.toolbar}>
          {section === "dashboard" && <h2>Canoni PizzaOS</h2>}
          <div className={consoleStyles.periodActions}>
            <PeriodForm />
            {section === "dashboard" && <RefreshButton />}
          </div>
        </div>
        {view && !readError && <Metrics view={view} dashboard={section === "dashboard"} />}
      </section>}
      {section === "dashboard" && view && view.releaseTarget !== "sandbox" && <AiUsageCard />}
      {view && view.releaseTarget !== "sandbox" && !readError && section === "dashboard" && api.privacy && <PrivacyRequests control={api.privacy} />}
      {view && !readError && section === "dashboard" && <section className={consoleStyles.card}>
        <div className={consoleStyles.toolbar}><h2>Pizzerie</h2><Link href={navigation.restaurants.href}>Pizzerie →</Link></div>
        <RestaurantsTable rows={view.restaurants.slice(0, 5)} />
      </section>}
      {view && !readError && section==="restaurants" && api.proposals && <div className={consoleStyles.card}>
        <a className={styles.primaryLink} href={"/piattaforma/proposte"+(selected?"?pizzeria="+encodeURIComponent(selected):"")}>Gestisci proposte</a>
      </div>}
      {view && !readError && section === "restaurants" && <Restaurants view={view} selected={selected} demo={demo} />}
      {view && !readError && section === "billing" && <PlatformInvoices view={view} />}
    </main>
  </div>;
}
