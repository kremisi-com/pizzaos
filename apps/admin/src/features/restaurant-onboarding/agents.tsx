import type { AgentReport } from "@pizzaos/domain";
import { useEffect, useState } from "react";
import styles from "./agents.module.css";

const sections = ["Panoramica", "Attività", "Decisioni", "Obiettivi", "Cronologia"] as const;
type Section = typeof sections[number];
const date = new Intl.DateTimeFormat("it-IT", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Rome" });

export function AgentsOverview({ read, onDenied }: { read(signal: AbortSignal): Promise<AgentReport[]>; onDenied(): void }) {
  const [reports, setReports] = useState<AgentReport[]>();
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let controller: AbortController | undefined;
    function clear() {
      controller?.abort();
      controller = undefined;
      setReports(undefined);
      setFailed(false);
    }
    function reload() {
      clear();
      if (document.hidden || !document.hasFocus()) return;
      const request = new AbortController();
      controller = request;
      void read(request.signal).then(result => {
        if (!request.signal.aborted && !document.hidden && document.hasFocus()) setReports(result);
      }).catch((error: unknown) => {
        if (request.signal.aborted) return;
        if (error && typeof error === "object" && "status" in error && (error.status === 401 || error.status === 403)) {
          onDenied();
          return;
        }
        setFailed(true);
      });
    }
    const visibility = () => document.hidden ? clear() : reload();
    reload();
    window.addEventListener("blur", clear);
    window.addEventListener("focus", reload);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      controller?.abort();
      window.removeEventListener("blur", clear);
      window.removeEventListener("focus", reload);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [read, version, onDenied]);
  if (failed) return <p role="alert">Rapporti non disponibili. <button onClick={() => {
    setFailed(false); setVersion(value => value + 1);
  }}>Riprova</button></p>;
  if (!reports) return <p role="status">Caricamento rapporti…</p>;
  if (!reports.length) return <p>Nessun rapporto disponibile.</p>;
  return <ReportBrowser reports={reports} />;
}

function ReportBrowser({ reports }: { reports: AgentReport[] }) {
  const [index, setIndex] = useState(0);
  const [section, setSection] = useState<Section>("Panoramica");
  const [owner, setOwner] = useState("");
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");
  const report = reports[index];
  const tasks = [...report.tasks].sort((a, b) => a.priority.localeCompare(b.priority));
  const open = tasks.filter(task => task.status !== "Completata");
  const decisions = tasks.filter(task => task.status === "Da decidere");
  const name = (id: string) => report.agents.find(agent => agent.id === id)?.name;
  const selected = report.agents.find(agent => agent.id === owner);
  function show(next: Section, agent = "") {
    setOwner(agent);
    setStatus("");
    setQuery("");
    setSection(next);
  }
  const filtered = (section === "Decisioni" ? decisions : tasks).filter(task =>
    (!status || (status === "Aperte" ? task.status !== "Completata" : status === task.status))
    && (!owner || task.owner === owner || task.collaborators.some(id => id === owner))
    && [task.id, task.title, task.status, task.priority].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <div className={styles.board}>
    <nav aria-label="Agenti AI" className={styles.tabs}>
      {sections.map(item => <button key={item} aria-pressed={section === item} onClick={() => show(item)}>{item}</button>)}
    </nav>
    <div className={styles.meta}>
      <span>{index ? "Rapporto storico" : "Ultimo rapporto"} · {date.format(new Date(report.capturedAt))} · Roma · {report.revision}</span>
      {index > 0 && <button onClick={() => { setIndex(0); show("Panoramica"); }}>Torna al più recente</button>}
      <span>Solo lettura · Assegnazioni proposte</span>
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
      </div>
      {selected && <section className={styles.detail}><h2>{selected.name}</h2><p>{selected.mission}</p>{selected.assessment}</section>}
      {!filtered.length && <p>Nessuna attività corrispondente.</p>}
      {filtered.map(task => <details className={styles.detail} key={task.id}>
        <summary><b>{task.priority} · {task.id}</b> {task.title}
          <span>{name(task.owner)} · {task.status}</span>
        </summary>
        <p>{task.criterion}</p>
        <p>Dipendenze · {task.dependencies}</p>
        {!!task.collaborators.length && <p>Collaboratori · {task.collaborators.map(name).join(", ")}</p>}
      </details>)}
    </>}
    {section === "Obiettivi" && report.objectives.map(goal => <div className={styles.detail} key={goal}>{goal}</div>)}
    {section === "Cronologia" && reports.map((item, position) => <button key={item.capturedAt} className={styles.card}
      onClick={() => { setIndex(position); show("Panoramica"); }}><strong>{date.format(new Date(item.capturedAt))} · {item.revision}</strong>{item.summary}</button>)}
  </div>;
}
