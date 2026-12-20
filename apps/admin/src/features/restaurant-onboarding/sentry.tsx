import { sentryDecision, sentryModes, type SentryChange, type SentryObservation, type SentryState } from "@pizzaos/domain";
import { useEffect, useRef, useState } from "react";
import styles from "./agents.module.css";

export type SentryControl = (signal: AbortSignal, change?: SentryChange) => Promise<SentryState>;
const github = "https://github.com/kremisi-com/pizzaos/";
const when = (at: string) => new Date(at).toLocaleString("it-IT", { timeZone: "Europe/Rome" });
const result = (value: boolean | null) => value === null ? "—" : value ? "Sì" : "No";

function Evidence({ item }: { item: SentryObservation }) {
  return <>
    <p>Gravità · {item.severity ?? "—"} · Frequenza · {item.eventsInTwoHours ?? "—"} / 2 h {item.observedAt && when(item.observedAt)}</p>
    <p>Diagnosi · {item.diagnosis}</p>
    <p>PR {item.prs.map(pr => <a key={pr} href={github + "pull/" + pr}> #{pr} </a>)} {item.head && <code>{item.head}</code>}</p>
    <p>Test · {item.tests ?? "—"} · CI · {item.ci ?? "—"} {item.run && <a href={github + "actions/runs/" + item.run}>#{item.run}</a>}</p>
    <p>Release · {item.release ?? "—"}</p>
    <p>Verifiche post-rilascio · Percorso riuscito {result(item.pathSucceeded)} · 30 min senza regressioni {result(item.clean30m)}</p>
    {!!item.blocks.length && <strong>Blocchi ed escalation · {item.blocks.join(", ")}</strong>}
  </>;
}

export function SentryPanel({ control, onDenied }: { control: SentryControl; onDenied(): void }) {
  const [state, setState] = useState<SentryState>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<SentryChange>();
  const send = useRef<(change?: SentryChange) => void>(() => {});
  useEffect(() => {
    let controller: AbortController | undefined;
    let timer: number | undefined;
    function clear() {
      controller?.abort();
      window.clearTimeout(timer);
      setState(undefined);
    }
    async function refresh(change?: SentryChange) {
      controller?.abort();
      window.clearTimeout(timer);
      if (document.hidden || !document.hasFocus()) return;
      const request = new AbortController();
      controller = request;
      if (change) { setBusy(true); setPending(change); }
      try {
        const next = await control(request.signal, change);
        if (request.signal.aborted) return;
        setState(next);
        setPending(intent => {
          if (!intent) return;
          if ("mode" in intent) return next.mode === intent.mode ? undefined : intent;
          return next.history.some(({ value }) => "approved" in value && value.expected === intent.expected
            && value.observationRevision === intent.observationRevision) ? undefined : intent;
        });
        setBusy(false);
        setFailed(false);
        timer = window.setTimeout(reload, 15000);
      } catch (error) {
        if (request.signal.aborted) return;
        if (error && typeof error === "object" && "status" in error && [401, 403].includes(Number(error.status))) {
          clear(); onDenied(); return;
        }
        if (change) { reload(); return; }
        setState(undefined);
        setFailed(true);
        setBusy(false);
      }
    }
    function reload() { void refresh(); }
    function visibility() { if (document.hidden) clear(); else reload(); }
    send.current = change => void refresh(change);
    reload();
    window.addEventListener("blur", clear);
    window.addEventListener("focus", reload);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      controller?.abort();
      window.clearTimeout(timer);
      window.removeEventListener("blur", clear);
      window.removeEventListener("focus", reload);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [control, onDenied]);

  if (!state) return failed ? <p role="alert">Sentry non disponibile. <button onClick={() => send.current()}>Riprova</button></p> : null;
  const seen = new Set<string>();
  return <section className={styles.board} aria-label="Sentry">
    <div className={styles.row}><h2>Sentry</h2>
      <div className={styles.tabs} role="group" aria-label="Autonomia">Autonomia
        {Object.entries(sentryModes).map(([key, label]) => <button key={key} aria-pressed={key === state.mode}
          disabled={busy || key === state.mode} onClick={() => send.current({ expected: state.revision, mode: key as SentryState["mode"] })}>{label}</button>)}
      </div>
    </div>
    {busy ? <p role="status">Invio in corso</p> : pending && <p role="alert">Modifica non confermata · {"mode" in pending ? sentryModes[pending.mode] : pending.approved.head}</p>}
    <div className={styles.grid}>{state.history.map(({ value, revision }) => {
      if (!("issue" in value) || seen.has(value.issue)) return null;
      seen.add(value.issue);
      const pr = value.prs.at(-1);
      const head = value.head;
      const decision = pr && head ? sentryDecision(state, { pr, head }) : undefined;
      return <article className={styles.card} key={value.issue}>
        <div className={styles.row}><strong>{value.issue}</strong><b>{value.stage}</b></div>
        <Evidence item={value} />
        {state.mode === "assisted" && pr && head && decision?.revision === revision
          && (decision.allowed ? <strong>Approvata</strong> : <button disabled={busy}
            onClick={() => send.current({ expected: state.revision, approved: { pr, head }, observationRevision: revision })}>Approva merge e rilascio</button>)}
      </article>;
    })}</div>
    <details className={styles.detail}><summary>Cronologia · Sentry</summary>
      {state.history.map(({ at, revision, value }) => <div key={revision}>
        <strong>{when(at)}</strong> · {"mode" in value ? sentryModes[value.mode] : "approved" in value ?
          <>Approvata PR #{value.approved.pr} · {value.approved.head}</> :
          <>{value.issue} · {value.stage}<Evidence item={value} /></>}
      </div>)}
    </details>
  </section>;
}
