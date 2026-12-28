import type { ExecutionChange, ExecutionRecord, ExecutionState } from "@pizzaos/domain";
import { useEffect, useRef, useState } from "react";
import { agents, PlanningPanel, type Drafts } from "./planning";
import styles from "./execution.module.css";

export type ExecutionControl = (signal: AbortSignal, change?: ExecutionChange) => Promise<ExecutionState>;
const stages = { authorized: "Autorizzata", running: "In corso", correction: "In correzione",
  verified: "Verifiche superate", completed: "Completata", revoked: "Revocata", blocked: "Bloccata" };

const github = "https://github.com/kremisi-com/pizzaos/";
const when = new Intl.DateTimeFormat("it-IT", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Rome" });

function Evidence({ value }: { value: ExecutionRecord }) {
  return <div className={styles.row}>
    <span>Stato · <strong>{stages[value.stage]}</strong></span>
    {value.agent && <span>Agente · {agents[value.agent]}</span>}
    {value.reason && <span>{value.reason}</span>}
    {value.stage === "correction" && <span>{value.corrections}/2</span>}
    {value.pr && <a href={github + "pull/" + value.pr}>PR #{value.pr}</a>}
    {value.head && <a href={github + "commit/" + value.head}>{value.head.slice(0, 8)}</a>}
    {value.ci && <a href={github + "actions/runs/" + value.ci}>Verifiche</a>}
    {value.run && <a href={github + "actions/runs/" + value.run}>Pilota</a>}
  </div>;
}

export function ExecutionPanel({ control, onDenied }: { control: ExecutionControl; onDenied(): void }) {
  const [drafts, update] = useState<Drafts>({});
  const [state, setState] = useState<ExecutionState>();
  const [query, setQuery] = useState("");
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const send = useRef<(change: ExecutionChange) => void>(() => {});
  useEffect(() => {
    let request: AbortController | undefined;
    let pending: ExecutionChange | undefined;
    let writing = false;
    function hide() {
      request?.abort();
      writing = false;
      setState(undefined);
    }
    function reload() {
      if (document.hidden || !document.hasFocus()) hide();
      else if (!writing) void refresh();
    }
    async function refresh(change?: ExecutionChange) {
      if (writing) return;
      request?.abort();
      const controller = new AbortController();
      request = controller;
      if (change) {
        writing = true;
        pending = change;
        setBusy(true);
        setError("");
      }
      try {
        const next = await control(controller.signal, change);
        if (controller.signal.aborted) return;
        setState(next);
        setOffline(false);
        if (pending) {
          const sent = pending;
          const event = next.history.find(e => e.operation === sent.operation);
          const plan = next.planning;
          const receipt = plan.history.find(e => e.operation === sent.operation);
          const confirmed = receipt ? receipt.revision === (sent.action === "vision" ? plan.visionRevision
            : sent.action === "limits" ? plan.limitsRevision
            : "id" in sent && "vision" in sent && sent.vision === plan.visionRevision
              && next.tasks.some(t => t.task.id === sent.id && t.revision === receipt.revision)
              ? plan.proposals.find(p => p.id === sent.id)?.revision : undefined)
            : event && ("scope" in sent
              ? next.tasks.some(t => t.task.id === sent.id && t.scope === sent.scope && t.revision === event.revision)
              : next.policy === event.revision);
          if (confirmed && (sent.action === "vision" || sent.action === "limits" || sent.action === "edit"))
            update(previous => ({ ...previous,[sent.action]:undefined }));
          setError(confirmed ? "" : "Modifica non confermata. Controlla lo stato prima di riprovare.");
          pending = undefined;
        }
      } catch (reason) {
        if (controller.signal.aborted) return;
        if (reason && typeof reason === "object" && "status" in reason && [401, 403].includes(Number(reason.status))) {
          hide();
          update({});
          onDenied();
          return;
        }
        if (change) {
          writing = false;
          await refresh();
          return;
        }
        setState(undefined);
        setOffline(true);
      }
      writing = false;
      setBusy(false);
    }
    send.current = change => void refresh(change);
    reload();
    const timer = window.setInterval(reload, 30000);
    window.addEventListener("focus", reload);
    window.addEventListener("blur", hide);
    document.addEventListener("visibilitychange", reload);
    return () => {
      request?.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", reload);
      window.removeEventListener("blur", hide);
      document.removeEventListener("visibilitychange", reload);
    };
  }, [control, onDenied]);
  if (!state) return offline ? <p role="alert">Esecuzione autonoma non disponibile.</p> : null;
  const rows = state.tasks.filter(r => r.current || r.eligible);
  return <section className={styles.panel} aria-label="Esecuzione autonoma">
    <div className={styles.row}>
      <h2>Esecuzione autonoma</h2>
      <strong>Avvii oggi · {state.today}/{state.planning.limits.total}</strong>
      <button disabled={busy} onClick={() => send.current({ operation: crypto.randomUUID(),
        expected: state.policy, action: state.paused ? "resume" : "pause" })}>{state.paused ? "Riprendi" : "Pausa"}</button>
    </div>
    <p>{state.paused ? "In pausa" : "Attiva"} · 08:00–21:00 · Roma · Un’attività alla volta · Controllo ogni 30 minuti</p>
    {!rows.some(r => r.current && ["authorized", "running", "correction", "verified"].includes(r.current.stage)) &&
      <p>Nessuna attività in coda.</p>}
    {error && <p role="alert">{error}</p>}
    <PlanningPanel state={state} busy={busy} drafts={drafts} update={update} stages={stages} send={send.current} />
    {rows.map(({ task, scope, revision, current, waiting }) => {
      const authorized = current && ["authorized", "running", "verified", "correction"].includes(current.stage);
      if (!current) return null;
      return <div key={task.id} className={styles.item}>
        <b>{task.id} · {task.title}</b><Evidence value={current} />
        {authorized && waiting.length > 0 && <span>In attesa · {waiting.join(", ")}</span>}
        {authorized && <button disabled={busy} onClick={() => send.current({ operation: crypto.randomUUID(),
          expected: revision, action: "revoke", id: task.id, scope })}>Revoca</button>}
      </div>;
    })}
    <details>
      <summary>Autorizza</summary>
      <p>Solo pilota. Sono escluse attività critiche, pagamenti, credenziali, invii reali, nuovi costi e modifiche ai permessi.</p>
      <input type="search" aria-label="Cerca attività da autorizzare" placeholder="Cerca ID, attività o stato"
        value={query} onChange={event => setQuery(event.target.value)} />
      {rows.filter(r => !/^T0\d{9,}$/.test(r.task.id) && r.eligible && (!r.current || ["revoked", "blocked"].includes(r.current.stage))
        && [r.task.id, r.task.title, r.task.status].join(" ").toLowerCase().includes(query.trim().toLowerCase()))
        .map(({ task, revision, scope, waiting }) => <details className={styles.item} key={task.id + scope + revision}>
          <summary>{task.priority} · {task.id} · {task.title}</summary>
          <p>{task.criterion}</p>
          <p>Agente · {[task.owner, ...task.collaborators].map(id => agents[id]).join(", ")}</p>
          <p>Dipendenze · {task.dependencies}</p>
          {!!waiting.length && <p>In attesa · {waiting.join(", ")}</p>}
          <button disabled={busy} onClick={() => send.current({ operation: crypto.randomUUID(),
            expected: revision, action: "authorize", id: task.id, scope })}>Autorizza</button>
        </details>)}
    </details>
    <details>
      <summary>Cronologia · {state.history.length}</summary>
      {state.history.map(({ at, revision, value }) => <div key={revision} className={styles.item}>
        <small>{when.format(new Date(at))} · {"id" in value ? value.id : value.paused ? "Pausa" : "Riprendi"}</small>
        {"id" in value && <Evidence value={value} />}
      </div>)}
    </details>
  </section>;
}
