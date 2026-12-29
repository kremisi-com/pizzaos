import type { AgentReport, AgentRun } from "@pizzaos/domain";
import type { ReactNode } from "react";
import { useContext, useEffect, useRef, useState } from "react";
import { DelegationAction, DelegationSummary, ExecutionContext, readyNow } from "./delegation";
import styles from "./agents.module.css";

const sections = ["Panoramica", "Attività", "Decisioni", "Obiettivi", "Cronologia"] as const;
type Section = typeof sections[number];
const date = new Intl.DateTimeFormat("it-IT", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Rome" });

type Control = (signal: AbortSignal, expectedId?: string | null) => Promise<{ run: AgentRun | null }>;
const labels = { queued: "In attesa di Codex", running: "Analisi in corso", failed: "Analisi non riuscita", completed: "Analisi completata" };

export function AgentsOverview({ read, onDenied, control, sentry }: { control?: Control; read(signal: AbortSignal): Promise<AgentReport[]>; onDenied(): void; sentry?: ReactNode }) {
  const [historical, setHistorical] = useState<string>();
  const [uncertain, setUncertain] = useState(false);
  const [reports, setReports] = useState<AgentReport[]>();
  const [run, setRun] = useState<AgentRun | null>(null);
  const [sending, setSending] = useState(false);
  const requested = useRef<string | null | undefined>(undefined);
  const launch = useRef<() => void>(() => {});
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let controller: AbortController | undefined;
    let timer: number | undefined;
    let previous: AgentRun | null | undefined;
    function clear() {
      window.clearTimeout(timer);
      previous = undefined;
      setRun(null);
      setSending(false);
      controller?.abort();
      controller = undefined;
      setReports(undefined);
      setFailed(false);
    }
    function reload() {
      clear();
      void refresh();
    }
    async function refresh(expectedId?: string | null) {
      window.clearTimeout(timer);
      controller?.abort();
      if (document.hidden || !document.hasFocus()) return;
      const request = new AbortController();
      controller = request;
      try {
        const current = control ? (await control(request.signal, expectedId)).run : null;
        if (request.signal.aborted) return;
        if (previous === undefined || previous?.id !== current?.id || previous?.status !== current?.status) {
          const result = await read(request.signal);
          if (request.signal.aborted || document.hidden || !document.hasFocus()) return;
          setReports(result);
        }
        if (requested.current !== undefined) {
          const unchanged = requested.current === (current?.id ?? null);
          setUncertain(unchanged);
          if (!unchanged) requested.current = undefined;
        }
        previous = current;
        setRun(current);
        setSending(false);
        if (control) timer = window.setTimeout(() => void refresh(), 15000);
      } catch (error: unknown) {
        if (request.signal.aborted) return;
        if (error && typeof error === "object" && "status" in error && (error.status === 401 || error.status === 403)) {
          onDenied();
          return;
        }
        if (expectedId !== undefined) {
          previous = undefined;
          void refresh();
          return;
        }
        setReports(undefined);
        setFailed(true);
      }
    }
    launch.current = () => {
      if (previous === undefined) return;
      requested.current = previous?.id ?? null;
      setSending(true);
      void refresh(previous?.id ?? null);
    };
    const visibility = () => document.hidden ? clear() : reload();
    reload();
    window.addEventListener("blur", clear);
    window.addEventListener("focus", reload);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.clearTimeout(timer);
      controller?.abort();
      window.removeEventListener("blur", clear);
      window.removeEventListener("focus", reload);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [read, version, onDenied, control]);
  if (failed) return <p role="alert">Rapporti non disponibili. <button onClick={() => {
    setFailed(false); setVersion(value => value + 1);
  }}>Riprova</button></p>;
  if (!reports) return <p role="status">Caricamento rapporti…</p>;
  if (!reports.length) return <p>Nessun rapporto disponibile.</p>;
  return <div className={styles.board}>
    {control && <div className={styles.meta}>
      <span role="status">{sending ? "Invio in corso" : uncertain ? "Avvio non confermato" : run && labels[run.status]}</span>
      <button disabled={sending || run?.status === "queued" || run?.status === "running"}
        onClick={() => launch.current()}>Avvia coordinatore</button>
    </div>}
    <ReportBrowser reports={reports} historical={historical} setHistorical={setHistorical} sentry={sentry} />
  </div>;
}

function ReportBrowser({ reports, historical, setHistorical, sentry }: {
  reports: AgentReport[]; historical?: string; setHistorical(value?: string): void; sentry?: ReactNode;
}) {
  const index = Math.max(0, reports.findIndex(item => item.capturedAt === historical));
  const [section, setSection] = useState<Section>("Panoramica");
  const [owner, setOwner] = useState("");
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");
  const [onlyReady, setOnlyReady] = useState(false);
  const execution = useContext(ExecutionContext);
  const latest = index === 0 ? execution : undefined;
  const live = section === "Attività" ? latest : undefined;
  const report = reports[index];
  const priorities = ["P0", "P1", "P2", "P3", "Futuro"];
  const rows = latest?.state.tasks.filter(row => row.delegation);
  const tasks = (rows ? rows.map(row => row.task) : [...report.tasks])
    .sort((a, b) => priorities.indexOf(a.priority) - priorities.indexOf(b.priority));
  const open = tasks.filter(task => task.status !== "Completata");
  const decisions = tasks.filter(task => task.status === "Da decidere");
  const name = (id: string) => report.agents.find(agent => agent.id === id)?.name;
  const selected = report.agents.find(agent => agent.id === owner);
  function show(next: Section, agent = "") {
    setOwner(agent);
    setStatus("");
    setQuery("");
    setOnlyReady(false);
    setSection(next);
  }
  const entries = (section === "Decisioni" ? decisions : tasks).map(task => ({
    task, row: live && rows?.find(row => row.task.id === task.id)
  }));
  const filtered = entries.filter(({ task, row }) =>
    (!onlyReady || (live && row && readyNow(live.state, row))) &&
    (!status || (status === "Aperte" ? task.status !== "Completata" : status === task.status))
    && (!owner || task.owner === owner || task.collaborators.some(id => id === owner))
    && [task.id, task.title, task.status, task.priority].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <div className={styles.board}>
    <nav aria-label="Agenti AI" className={styles.tabs}>
      {sections.map(item => <button key={item} aria-pressed={section === item} onClick={() => show(item)}>{item}</button>)}
    </nav>
    <div className={styles.meta}>
      {!live && <span>{index ? "Rapporto storico" : "Ultimo rapporto"} · {date.format(new Date(report.capturedAt))} · Roma · {report.revision}</span>}
      {index > 0 && <button onClick={() => { setHistorical(undefined); show("Panoramica"); }}>Torna al più recente</button>}
      <span>{live ? "Esecuzione sul pilota" : "Solo lettura · Assegnazioni proposte"}</span>
    </div>
    {section === "Panoramica" && <>
      <section className={styles.lead}>
        <div><small>Coordinatore generale</small><h2>{report.objectives[0]}</h2><p>{report.summary}</p></div>
        <div className={styles.metrics}>
          <button onClick={() => { show("Attività"); setStatus("Aperte"); }}><strong>{open.length}</strong>Aperte</button>
          <button onClick={() => show("Decisioni")}><strong>{decisions.length}</strong>Da decidere</button>
          <button onClick={() => { show("Attività"); setStatus("Completata"); }}><strong>{tasks.length - open.length}</strong>Completate</button>
        </div>
      </section>
      <h2>Squadra</h2>
      <div className={styles.grid}>{report.agents.map(agent => {
        const pending = open.filter(task => task.owner === agent.id);
        const first = pending[0];
        return <button key={agent.id} className={styles.card} onClick={() => show("Attività", agent.id)}>
          <span className={styles.row}><strong>{agent.name}</strong><span aria-hidden="true">↗</span></span>
          <span>{agent.mission}</span>
          <span className={styles.next}>{first ? <><b>{first.priority} · {first.id}</b> {first.title}</> : "Nessuna attività aperta come responsabile"}</span>
          <span>{pending.length} {pending.length === 1 ? "aperta" : "aperte"} · {pending.filter(task => task.status === "In corso").length} in corso</span>
        </button>;
      })}</div>
      {sentry}
    </>}
    {(section === "Attività" || section === "Decisioni") && <>
      <div className={styles.filters}>
        <select aria-label="Agente" value={owner} onChange={event => setOwner(event.target.value)}>
          <option value="">Tutti gli agenti</option>
          {report.agents.map(agent => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
        </select>
        <select aria-label="Stato" value={status} onChange={event => setStatus(event.target.value)}>
          <option value="">Tutti gli stati</option>
          {(section === "Decisioni" ? ["Da decidere"] : ["Aperte", "In corso", "Da avviare", "Completata", "Da decidere", "Condizionale"]).map(item =>
            <option key={item}>{item}</option>)}
        </select>
        <input type="search" aria-label="Cerca attività" placeholder="Cerca ID, attività o stato" value={query} onChange={event => setQuery(event.target.value)} />
        {live && <label><input type="checkbox" checked={onlyReady} onChange={event => setOnlyReady(event.target.checked)} /> Delegabili ora</label>}
      </div>
      {selected && <section className={styles.detail}><h2>{selected.name}</h2><p>{selected.mission}</p>{selected.assessment}
        {selected.reviewedAt && <p><small>{date.format(new Date(selected.reviewedAt))} · {selected.revision}</small></p>}
      </section>}
      {live?.error && <p role="alert">{live.error}</p>}
      {!filtered.length && <p>Nessuna attività corrispondente.</p>}
      {filtered.map(({ task, row }) => <details className={styles.detail} key={task.id}>
        <summary><b>{task.priority} · {task.id}</b> {task.title}
          <span>{name(task.owner)} · {task.status}</span>
          {row && <DelegationSummary row={row} />}
        </summary>
        <p>{task.criterion}</p>
        <p>Dipendenze · {task.dependencies}</p>
        {!!task.collaborators.length && <p>Collaboratori · {task.collaborators.map(name).join(", ")}</p>}
        {row && <DelegationAction row={row} />}
      </details>)}
    </>}
    {section === "Obiettivi" && report.objectives.map(goal => <div className={styles.detail} key={goal}>{goal}</div>)}
    {section === "Cronologia" && reports.map((item, position) => <button key={item.capturedAt} className={styles.card}
      onClick={() => { setHistorical(position ? item.capturedAt : undefined); show("Panoramica"); }}><strong>{date.format(new Date(item.capturedAt))} · {item.revision}</strong>{item.summary}</button>)}
  </div>;
}
