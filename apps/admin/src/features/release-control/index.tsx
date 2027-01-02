"use client";

import { useEffect, useRef, useState } from "react";
import type { ManagedTarget, ReleaseApi, ReleaseEntry, ReleaseReport, ReleaseRequest } from "@pizzaos/domain";
import { productionAvailable } from "../production-available";
import styles from "./releases.module.css";

const targets = ["sandbox", "production"] as const;
const names = { pilot: "Pilot", sandbox: "Sandbox", production: "Produzione" };
const ops = { publish: "Pubblica", restore: "Ripristina", verify: "Verifica" };
const states = {
  review: "Esito incerto · esegui Verifica per sbloccare",
  resolved: "Stato verificato dopo esito incerto",
  pending: "In attesa",
  uncertain: "Invio da verificare",
  running: "In corso",
  success: "Riuscito",
  failed: "Fallito",
  recovered: "Versione precedente ripristinata"
};
const phases: Record<string, string> = {
  pending: "In attesa",
  queued: "In coda",
  in_progress: "In corso",
  completed: "Completata",
  skipped: "Saltata",
  cancelled: "Annullata",
  success: "Completata",
  failure: "Fallita"
};
const stamp = (date: string) =>
  new Date(date).toLocaleString("it-IT", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Rome" });
const link = "https://github.com/kremisi-com/pizzaos/";
function busy(e: ReleaseEntry) {
  return ["pending", "uncertain", "running"].includes(e.status);
}
function Details({ data, target }: { data: ReleaseReport; target: keyof typeof names }) {
  const pilot = target === "pilot";
  const revision = pilot ? data.pilot : data.targets[target].sha;
  const previous = data.entries.find((e) => e.target === target && e.deployments?.api?.sha === revision);
  const deployed = pilot
    ? data.versions.find((v) => v.deployments.api?.sha === revision)?.deployments
    : previous && (!data.observedAt || previous.created > data.observedAt)
      ? previous.deployments
      : data.observed?.[target];
  return (
    <details>
      <summary>Dettagli</summary>
      {deployed &&
        Object.entries(deployed).map(([key, row]) => (
          <p key={key}>
            {
              (
                { api: "API", admin: "Gestionale e rider", client: "Cliente", landing: "Landing" } as Record<
                  string,
                  string
                >
              )[key]
            }{" "}
            · <code>{row.sha.slice(0, 8)}</code>
            <small>{row.id}</small>
          </p>
        ))}
      {!deployed && <p>Componenti da verificare</p>}
      {!pilot && data.observedAt && <small>Monitoraggio del {stamp(data.observedAt)}</small>}
      {target === "sandbox" && (
        <p>
          Accesso dal Pilot {data.targets.sandbox.access ? "verificato" : "da verificare"} · Copie verso Produzione{" "}
          {data.targets.sandbox.downstream?.copy ? "compatibili" : "da verificare"}
        </p>
      )}
    </details>
  );
}
export default function Releases({ api }: { api: ReleaseApi }) {
  const publicProduction = productionAvailable();
  const [data, setData] = useState<ReleaseReport>();
  const [draft, setDraft] = useState<ReleaseRequest>();
  const [failure, setFailure] = useState("");
  const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [sending, setSending] = useState(false);
  const lock = useRef(false);
  const sequence = useRef(0);
  const uncertain = useRef<ReleaseRequest | undefined>(undefined);
  const inFlight = data?.entries.some(busy);
  useEffect(() => {
    const controller = new AbortController();
    const id = ++sequence.current;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const result = await api.read(controller.signal);
        if (id !== sequence.current || controller.signal.aborted) return;
        setData(result);
        setFailure("");
        const pending = uncertain.current;
        if (pending) {
          const record = result.entries.find((e) => e.requestId === pending.requestId);
          if (record) {
            setNotice("Richiesta trovata nella cronologia.");
            setDraft(undefined);
            uncertain.current = undefined;
          } else setNotice("Nessuna ricevuta trovata. Puoi riprovare con la stessa richiesta.");
        }
      } catch (error) {
        if (!controller.signal.aborted && id === sequence.current) {
          if ([401, 403].includes((error as { status?: number }).status ?? 0)) {
            setData(undefined);
            setDraft(undefined);
          }
          setFailure("Stato non aggiornato. Controlla l’accesso e aggiorna i dati.");
        }
      } finally {
        if (!controller.signal.aborted && id === sequence.current) timer = setTimeout(poll, inFlight ? 10000 : 60000);
      }
    };
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [api, refresh, inFlight]);
  function begin(target: ManagedTarget, operation: ReleaseRequest["operation"], sourceRun?: string) {
    const sha = data?.targets[target].sha;
    const run = sourceRun ?? data?.versions.find((v) => v.eligible)?.run;
    if (!run || !sha || lock.current) return;
    setDraft({
      requestId: crypto.randomUUID(),
      expectedSha: sha,
      target,
      sourceRun: run,
      operation,
      confirmProduction: false
    });
    setNotice("");
  }
  async function submit(input: ReleaseRequest) {
    if (lock.current) return;
    lock.current = true;
    setSending(true);
    setNotice("");
    sequence.current++;
    try {
      const receipt = await api.request(input);
      if (receipt.requestId !== input.requestId) throw new Error();
      uncertain.current = undefined;
      setNotice(states[receipt.status] + ". Consulta la cronologia per i dettagli.");
      setDraft(undefined);
    } catch (error) {
      if ([400, 403, 409].includes((error as { status?: number }).status ?? 0)) {
        setNotice("Richiesta rifiutata. Verifica autorizzazioni e versione installata.");
      } else {
        uncertain.current = input;
        setFailure("Risposta non ricevuta. Verifica in corso…");
      }
    } finally {
      lock.current = false;
      setSending(false);
      setRefresh((i) => i + 1);
    }
  }
  const selected = data?.versions.find((v) => v.run === draft?.sourceRun);
  const needsReview = (target: ManagedTarget) =>
    data?.entries.some((e) => e.target === target && e.status === "review");
  const needsConfirmation = draft?.target === "production" && draft.operation !== "verify";
  const disabled = (target: ManagedTarget) =>
    !data?.enabled ||
    !!failure ||
    sending ||
    !data.targets[target].sha ||
    !data.versions.some((v) => v.eligible) ||
    data.entries.some((e) => e.target === target && busy(e));
  return (
    <div className={styles.page}>
      <div className={styles.bar}>
        <span>{data ? "Verifica del " + stamp(data.checked) : "Verifica ambienti…"}</span>
        <button disabled={sending} onClick={() => setRefresh((i) => i + 1)}>
          Aggiorna dati
        </button>
      </div>
      {failure && <p role="alert">{failure}</p>}
      {notice && <p role="status">{notice}</p>}
      {data && (
        <>
          {data.warnings.length > 0 && (
            <aside aria-label="Anomalie">
              {data.warnings.map((x) => (
                <p key={x}>{x}</p>
              ))}
            </aside>
          )}
          <div className={styles.grid}>
            {(["pilot", ...targets] as const).map((target) => {
              const pilot = target === "pilot";
              const sha = pilot ? data.pilot : data.targets[target].sha;
              const current = data.versions.find((v) => (pilot ? v.deployments.api?.sha === sha : v.sha === sha));
              const count = data.versions.filter((v) => v.eligible && (!current || v.version > current.version)).length;
              return (
                <section key={target}>
                  <div className={styles.bar}>
                    <h2>{names[target]}</h2>
                    <small>{pilot ? "Automatico" : "Manuale"}</small>
                  </div>
                  <strong>
                    {current ? "v" + current.version + " · " : ""}
                    {sha?.slice(0, 8) ?? "Versione da verificare"}
                  </strong>
                  <p>
                    {target === "production"
                      ? publicProduction ? "Piattaforma pubblica" : "Solo ricezione privata"
                      : pilot
                        ? "Collaudo interno"
                        : "Ordini di prova"}
                  </p>
                  {!pilot && (
                    <>
                      <p>Copie dal Pilot {data.targets[target].copy ? "compatibili" : "da verificare"}</p>
                      <p>{count ? count + " versioni più recenti" : "Nessun aggiornamento disponibile"}</p>
                    </>
                  )}
                  <Details data={data} target={target} />
                  {!pilot && (
                    <div className={styles.actions}>
                      <button disabled={disabled(target) || !!draft} onClick={() => begin(target, "verify")}>
                        Verifica
                      </button>
                      <button
                        className={styles.primary}
                        disabled={disabled(target) || !!draft || needsReview(target)}
                        onClick={() => begin(target, "publish")}
                      >
                        Aggiorna {names[target]}
                      </button>
                    </div>
                  )}
                </section>
              );
            })}
          </div>
          {draft && selected && (
            <section aria-label="Conferma rilascio">
              <h2>
                {ops[draft.operation]} · {names[draft.target]}
              </h2>
              <p>
                Versione installata alla selezione <code>{draft.expectedSha.slice(0, 8)}</code>
              </p>
              {draft.operation !== "verify" && (
                <>
                  <label>
                    Versione da pubblicare{" "}
                    <select
                      disabled={sending || draft.operation === "restore" || !!uncertain.current}
                      value={draft.sourceRun}
                      onChange={(e) => setDraft({ ...draft, sourceRun: e.target.value, confirmProduction: false })}
                    >
                      {data.versions.map((v) => (
                        <option key={v.run} disabled={!v.eligible} value={v.run}>
                          v{v.version} · {v.sha.slice(0, 8)} · {v.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p>Modifiche della versione selezionata</p>
                  <ul>
                    {data.versions
                      .filter((v) => {
                        const old = data.versions.find((row) => row.sha === draft.expectedSha);
                        return old && old.version < selected.version
                          ? v.version > old.version && v.version <= selected.version
                          : v.run === selected.run;
                      })
                      .map((v) => (
                        <li key={v.run}>
                          <a href={link + "commit/" + v.sha}>{v.title}</a> · {v.components.join(", ")}
                        </li>
                      ))}
                  </ul>
                  <p>
                    Il rilascio verifica lo schema e non ripristina i dati del database. Le copie delle sedi restano
                    indipendenti.
                  </p>
                  {needsConfirmation && (
                    <label>
                      <input
                        type="checkbox"
                        disabled={sending || !!uncertain.current}
                        checked={draft.confirmProduction}
                        onChange={(e) => setDraft({ ...draft, confirmProduction: e.target.checked })}
                      />{" "}
                      Confermo l’aggiornamento della {publicProduction ? "piattaforma pubblica" : "sola API privata"} di
                      Produzione alla versione v{selected.version}.
                    </label>
                  )}
                </>
              )}
              {data.targets[draft.target].sha !== draft.expectedSha && (
                <p role="alert">La versione è cambiata. Annulla e verifica i dati.</p>
              )}
              <div className={styles.actions}>
                <button
                  disabled={sending}
                  onClick={() => {
                    uncertain.current = undefined;
                    setDraft(undefined);
                  }}
                >
                  Annulla
                </button>
                <button
                  className={styles.primary}
                  disabled={
                    disabled(draft.target) ||
                    (draft.operation !== "verify" && needsReview(draft.target)) ||
                    !selected.eligible ||
                    data.targets[draft.target].sha !== draft.expectedSha ||
                    (needsConfirmation && !draft.confirmProduction)
                  }
                  onClick={() => void submit(draft)}
                >
                  {sending ? "Invio…" : ops[draft.operation] + " in " + names[draft.target]}
                </button>
              </div>
            </section>
          )}
          <section>
            <h2>Cronologia dei rilasci</h2>
            {!data.entries.length && <p>Nessun rilascio manuale registrato.</p>}
            {data.entries.map((e) => {
              const v = data.versions.find((row) => row.run === e.sourceRun);
              return (
                <article key={e.requestId}>
                  <div className={styles.bar}>
                    <strong>
                      {names[e.target]} · {ops[e.operation]} {v && e.operation !== "verify" ? "v" + v.version : ""}
                    </strong>
                    <span>{states[e.status]}</span>
                  </div>
                  <small>
                    {stamp(e.created)} · {e.actor}
                  </small>
                  {e.steps?.map((step, i) => (
                    <p key={i}>
                      {step.name} · {phases[step.state] ?? "In attesa"}
                    </p>
                  ))}
                  <div className={styles.actions}>
                    {e.runId && <a href={link + "actions/runs/" + e.runId}>Dettagli GitHub</a>}
                    {v?.eligible && !draft && (e.status === "failed" || e.status === "recovered") && (
                      <button
                        disabled={disabled(e.target) || !!needsReview(e.target)}
                        onClick={() => begin(e.target, e.operation, e.sourceRun)}
                      >
                        Riprova
                      </button>
                    )}
                    {v?.eligible &&
                      !draft &&
                      e.status === "success" &&
                      e.operation !== "verify" &&
                      v.sha !== data.targets[e.target].sha && (
                        <button
                          disabled={disabled(e.target) || !!needsReview(e.target)}
                          onClick={() => begin(e.target, "restore", e.sourceRun)}
                        >
                          Ripristina
                        </button>
                      )}
                  </div>
                </article>
              );
            })}
          </section>
          <section>
            <h2>Versioni Pilot verificate</h2>
            {data.versions.map((v) => (
              <article key={v.run}>
                <a href={link + "actions/runs/" + v.run}>
                  v{v.version} · {v.title}
                </a>
                <small>
                  {stamp(v.date)} · {v.sha.slice(0, 8)} · {v.components.join(", ")} ·{" "}
                  {v.eligible ? "Profilo e schema compatibili" : "Pubblicazione bloccata"}
                </small>
              </article>
            ))}
          </section>
          <section>
            <h2>Monitoraggio</h2>
            {data.incidents.map((item) => (
              <article key={item.date}>
                {stamp(item.date)} · {item.warnings.join(" · ") || "Nessuna anomalia rilevata"}
              </article>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
