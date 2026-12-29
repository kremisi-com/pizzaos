import type { ExecutionChange, ExecutionState } from "@pizzaos/domain";
import { createContext, useContext } from "react";
import styles from "./execution.module.css";

type Row = ExecutionState["tasks"][number];
type Execution = { state: ExecutionState; busy: boolean; send(change: ExecutionChange): void; error: string };
export const ExecutionContext = createContext<Execution | undefined>(undefined);

export function canAuthorize(row: Row) {
  return row.eligible && !!row.delegation && row.delegation.kind !== "human" && !row.waiting.length &&
    (!row.current || row.current.stage === "revoked" || row.current.stage === "blocked");
}

export function readyNow(state: ExecutionState, row: Row) {
  return canAuthorize(row) && !state.paused && state.planning.interventionOpen &&
    !state.tasks.some(({ current }) => current && ["running", "correction", "verified"].includes(current.stage));
}

const labels = { agent: "Delegabile", human: "Richiede intervento umano", mixed: "Mista" };
const stages = { authorized: "In coda", running: "In esecuzione", correction: "In correzione",
  verified: "Verifiche superate", completed: "Completata", revoked: "Revocata", blocked: "Bloccata" };

function status(row: Row) {
  const { current, delegation, task } = row;
  if (task.status === "Completata") return task.status;
  if (current?.stage === "completed" && delegation?.kind === "mixed") {
    return delegation.preparationOnly ? "Parte dell’agente completata" : "Parte dell’agente completata · Manca la prova umana";
  }
  if (current && !["blocked", "revoked"].includes(current.stage)) return stages[current.stage];
  if (delegation?.kind === "human") return delegation.human;
  if (!row.eligible) return task.status;
  if (row.waiting.length) return "";
  return current?.reason ?? (delegation?.kind === "mixed" ? "Solo la parte dell’agente" : "");
}

export function DelegationSummary({ row }: { row: Row }) {
  if (!row.delegation) return null;
  const detail = status(row);
  return <span className={styles.delegation}>
    <strong data-kind={row.delegation.kind}>{labels[row.delegation.kind]}</strong>
    {detail && <span>{detail}</span>}
    {row.task.status !== "Completata" && row.waiting.length > 0 && <span>In attesa di {row.waiting.join(", ")}</span>}
  </span>;
}

export function DelegationAction({ row }: { row: Row }) {
  const execution = useContext(ExecutionContext);
  const { task, delegation, revision, scope } = row;
  if (!execution || !delegation || delegation.kind === "human") return null;
  const { busy, state, send } = execution;
  return <>
    {delegation.kind === "mixed" && <>
      <p><strong>Parte dell’agente</strong> · {delegation.criterion}</p>
      <p><strong>Intervento umano</strong> · {delegation.human}</p>
    </>}
    {canAuthorize(row) && <>
      <p>{state.paused ? "La coda è in pausa." : "Avvio al prossimo ciclo disponibile."}</p>
      <button className={styles.authorize} disabled={busy} onClick={() => send({
        operation: crypto.randomUUID(), action: "authorize", id: task.id, scope, expected: revision
      })}>{delegation.kind === "mixed" ? "Autorizza solo la parte dell’agente" : "Autorizza"}</button>
    </>}
  </>;
}
