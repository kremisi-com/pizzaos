import { automaticCategories, type ExecutionChange, type ExecutionState, type Limits, type Vision } from "@pizzaos/domain";
import styles from "./execution.module.css";

export const agents = { coordinator: "Coordinatore", product: "Prodotto", tech: "Sviluppo", operations: "Operazioni",
  qa: "Qualità", security: "Sicurezza", marketing: "Marketing", business: "Business", payments: "Pagamenti" };
const decision = { auto:"Automatica", approved:"Autorizzata", pending:"Da approvare", rejected:"Rifiutata",
  deferred:"Rinviata", blocked:"Bloccata" };
const risk = { light:"Basso", standard:"Standard", critical:"Critico", uncertain:"Requisiti incerti" };
const numbers = { total:"Avvii al giorno",reviews:"Revisioni al giorno",interventions:"Interventi al giorno",proposals:"Proposte per revisione" };
const labels = { goals:"Obiettivi", priorities:"Priorità", constraints:"Vincoli" };
const when = new Intl.DateTimeFormat("it-IT", { dateStyle:"short", timeStyle:"short", timeZone:"Europe/Rome" });
export type Drafts = {
  vision?: { expected:number; vision:Vision };
  limits?: { expected:number; limits:Limits };
  edit?: { id:string; expected:number; vision:number; title:string; criterion:string };
};
type Props = { stages:Record<string,string>; state:ExecutionState; busy:boolean; send(change:ExecutionChange):void; drafts:Drafts; update(value:Drafts):void };
export function PlanningPanel({ stages, state, busy, send, drafts, update }: Props) {
  const plan = state.planning;
  const vision = drafts.vision ?? { expected:plan.visionRevision, vision:plan.vision };
  const limits = drafts.limits ?? { expected:plan.limitsRevision, limits:plan.limits };
  const config = limits.limits;
  const edit = drafts.edit;
  function setLimits(values:Partial<Limits>) {
    update({ ...drafts,limits:{ ...limits, limits:{ ...config,...values } } });
  }
  return <>
    <p>Revisioni al giorno · {plan.reviewsToday}/{plan.limits.reviews} · Interventi al giorno · {plan.interventionsToday}/{plan.limits.interventions}</p>
    <details>
      <summary>Vision</summary>
      <form className={styles.form} onSubmit={event => {
        event.preventDefault();
        send({ action:"vision",operation:crypto.randomUUID(),...vision });
      }}>
        {(Object.keys(labels) as (keyof Vision)[]).map(k => <label key={k}>{labels[k]}
          <textarea disabled={busy} required rows={k === "constraints" ? 3 : 5} maxLength={1200} value={vision.vision[k]}
            onChange={e => update({ ...drafts,vision:{ ...vision,vision:{ ...vision.vision,[k]:e.target.value } } })} />
        </label>)}
        <Controls busy={busy} dirty={!!drafts.vision} stale={vision.expected !== plan.visionRevision}
          reset={() => update({ ...drafts,vision:undefined })} />
      </form>
      <details><summary>Cronologia</summary>
        {plan.history.map(({ value,at,revision }) => "vision" in value && <div key={revision} className={styles.item}>
          <b>{when.format(new Date(at))}</b>
          {Object.values(value.vision).map((text,index) => <p key={index}>{text}</p>)}
        </div>)}
      </details>
    </details>
    <details>
      <summary>Categorie automatiche · Avvii al giorno</summary>
      <form className={styles.form} onSubmit={event => {
        event.preventDefault();
        send({ action:"limits",operation:crypto.randomUUID(),...limits });
      }}>
        <div className={styles.grid}>
          {(Object.keys(numbers) as (keyof typeof numbers)[]).map(k => <label key={k}>{numbers[k]}
            <input disabled={busy} type="number" min={0} max={26} required value={Number.isNaN(config[k]) ? "" : config[k]}
              onChange={e => setLimits({ [k]:e.target.valueAsNumber })} />
          </label>)}
        </div>
        <div className={styles.row}>{automaticCategories.map(c => <label key={c}>
          <input disabled={busy} type="checkbox" checked={config.categories.includes(c)}
            onChange={e => setLimits({ categories:e.target.checked ? [...config.categories,c] : config.categories.filter(x => x !== c) })} /> {c}
        </label>)}</div>
        <Controls busy={busy} dirty={!!drafts.limits} stale={limits.expected !== plan.limitsRevision}
          reset={() => update({ ...drafts,limits:undefined })} />
      </form>
    </details>
    <details open={plan.proposals.length > 0 || undefined}>
      <summary>Roadmap · Proposte · {plan.proposals.length}</summary>
      {plan.proposals.map(p => {
        const row = state.tasks.find(r => r.task.id === p.id);
        const changed = p.vision !== plan.visionRevision;
        const locked = !row || row.revision > p.revision || p.decision === "rejected";
        const base = { id:p.id,expected:p.revision,vision:plan.visionRevision };
        return <article className={styles.item} key={p.id}>
          <strong>{p.priority} · {p.id} · {p.title}</strong>
          <div className={styles.row}>
            <b>{row?.current && row.current.stage !== "authorized" ? stages[row.current.stage] : decision[p.decision]}</b><span>Agente · {agents[p.agent]}</span>
            <span>Rischio · {risk[p.risk]}</span><span>{p.category}</span>
          </div>
          <p>Obiettivo · {p.goal}<br />Motivo · {p.reason}<br />Verifiche · {p.proof}<br />{p.criterion}</p>
          {changed && !locked && <p>Requisiti modificati</p>}
          {!locked && <div className={styles.row}>
            {!changed && ["pending","deferred"].includes(p.decision) && <button disabled={busy}
              onClick={() => send({ ...base,action:"approve",operation:crypto.randomUUID() })}>Approva</button>}
            {p.decision !== "deferred" && p.decision !== "blocked" && <button disabled={busy}
              onClick={() => send({ ...base,action:"defer",operation:crypto.randomUUID() })}>Rinvia</button>}
            <button disabled={busy} onClick={() => send({ ...base,action:"reject",operation:crypto.randomUUID() })}>Rifiuta</button>
            <button disabled={busy || !!edit || p.decision === "blocked"} onClick={() => update({ ...drafts,edit:{ ...base,title:p.title,criterion:p.criterion } })}>Modifica</button>
          </div>}
          {edit?.id === p.id && <form className={styles.form} onSubmit={event => {
            event.preventDefault();
            send({ ...edit,action:"edit",operation:crypto.randomUUID() });
          }}>
            <label>Attività<input disabled={busy} required maxLength={160} value={edit.title}
              onChange={e => update({ ...drafts,edit:{ ...edit,title:e.target.value } })} /></label>
            <label>Verifiche<textarea disabled={busy} required maxLength={1200} value={edit.criterion}
              onChange={e => update({ ...drafts,edit:{ ...edit,criterion:e.target.value } })} /></label>
            <Controls busy={busy} dirty stale={locked || p.revision !== edit.expected || edit.vision !== plan.visionRevision}
              reset={() => update({ ...drafts,edit:undefined })} />
          </form>}
        </article>;
      })}
      <details><summary>Cronologia</summary>
        {plan.history.map(({ value, at, revision }) => <div key={revision} className={styles.item}>
          <small>{when.format(new Date(at))}</small>
          {"review" in value && <><p>{value.review.id} · {agents[value.review.agent]} · {value.review.title}<br />
            {value.review.goal} · {value.review.reason}</p>
            {value.review.votes.map(v => <p key={v.agent}>{agents[v.agent]} · {v.review ? "Proposta" : "—"} · {v.reason}</p>)}</>}
          {"proposal" in value && <p>{value.proposal.parent} → {value.proposal.id} · {value.proposal.title} · {decision[value.proposal.decision]}</p>}
          {"vision" in value && <p>Vision</p>}
          {"limits" in value && <p>Avvii al giorno · {value.limits.total} · {value.limits.categories.join(", ")}</p>}
        </div>)}
      </details>
    </details>
  </>;
}

function Controls({ busy,stale,dirty,reset }: { busy:boolean; stale:boolean; dirty:boolean; reset():void }) {
  return <div className={styles.row}>
    {stale && <span role="alert">Requisiti modificati</span>}
    <button disabled={busy || stale || !dirty}>Salva</button>
    {dirty && <button disabled={busy} type="button" onClick={reset}>Annulla</button>}
  </div>;
}
