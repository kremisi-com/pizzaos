"use client";

import type { DeliveryDispatchAction, DeliveryDispatchOptions, DeliveryDispatchOptionsApi, DispatchAssignment } from "@pizzaos/domain";
import { useEffect, useId, useRef, useState } from "react";
import styles from "./delivery-dispatch-dialog.module.css";

type Choice = string | null | undefined;
type State = { options: DeliveryDispatchOptions | null; choice: Choice; message: string; review: boolean };
type Verification = { choice: string | null; message: string };
const assignmentChanged = "L’assegnazione del rider è cambiata. Verifica la scelta e conferma di nuovo.";
const unavailable = "Il servizio non è disponibile. Riprova tra poco.";
const orderChanged = "Questo passaggio non è disponibile per l’ordine.";

function sameAssignment(a: DispatchAssignment | null, b: DispatchAssignment | null) {
  return a?.riderId === b?.riderId && a?.assignedAt === b?.assignedAt;
}

function messageOf(failure: unknown) {
  return failure instanceof Error && "code" in failure ? failure.message : unavailable;
}

export function DeliveryDispatchDialog({ api, orderId, refreshVersion, busy, onDispatch, onClose }: {
  api: DeliveryDispatchOptionsApi;
  orderId: string;
  refreshVersion: number;
  busy: boolean;
  onDispatch(orderId: string, input: DeliveryDispatchAction): Promise<void>;
  onClose(): void;
}) {
  const [state, setState] = useState<State>({ options: null, choice: undefined, message: "", review: false });
  const [loading, setLoading] = useState(true);
  const [readFailed, setReadFailed] = useState(false);
  const [writing, setWriting] = useState(false);
  const [reload, setReload] = useState(0);
  const active = useRef(false);
  const writeInFlight = useRef(false);
  const verification = useRef<Verification | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();

  useEffect(() => {
    const panel = dialog.current;
    const trigger = document.activeElement;
    active.current = true;
    panel?.showModal();
    return () => {
      active.current = false;
      panel?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    if (writeInFlight.current) return;
    const request = new AbortController();
    setLoading(true);
    void api.dispatchOptions(orderId, request.signal).then(options => {
      if (request.signal.aborted) return;
      const completed = verification.current;
      verification.current = null;
      setReadFailed(false);
      if (completed && options.status === "out_for_delivery" && (options.assignment?.riderId ?? null) === completed.choice) {
        onClose();
        return;
      }
      setState(previous => {
        const review = previous.review || Boolean(previous.options && !sameAssignment(previous.options.assignment, options.assignment));
        const validChoice = previous.choice === null || options.riders.some(rider => rider.id === previous.choice);
        return {
          options,
          review,
          choice: previous.options ? validChoice ? previous.choice : undefined : options.suggestedRiderId ?? undefined,
          message: options.status !== "ready" ? orderChanged
            : review ? assignmentChanged : completed?.message ?? "",
        };
      });
    }).catch(failure => {
      if (request.signal.aborted) return;
      setReadFailed(true);
      setState(previous => ({ ...previous, message: messageOf(failure) }));
    }).finally(() => { if (!request.signal.aborted) setLoading(false); });
    return () => request.abort();
  }, [api, onClose, orderId, refreshVersion, reload]);

  const { options, choice, message } = state;
  const assignedRider = options?.riders.find(rider => rider.id === options.assignment?.riderId);
  const valid = choice === null || options?.riders.some(rider => rider.id === choice);
  const blocked = busy || writing || loading || readFailed;

  async function confirm() {
    if (blocked || writeInFlight.current || options?.status !== "ready" || !valid || choice === undefined) return;
    writeInFlight.current = true;
    setWriting(true);
    setState(previous => ({ ...previous, message: "", review: false }));
    let failureMessage = unavailable;
    try {
      await onDispatch(orderId, { action: "dispatch", riderId: choice, expectedAssignment: options.assignment });
    } catch (failure) {
      failureMessage = messageOf(failure);
    } finally {
      writeInFlight.current = false;
    }
    if (!active.current) return;
    verification.current = { choice, message: failureMessage };
    setWriting(false);
    setLoading(true);
    setReload(value => value + 1);
  }

  return <dialog ref={dialog} className={styles.dialog} aria-labelledby={title} aria-busy={loading || writing}
    onCancel={event => { event.preventDefault(); if (!writing) onClose(); }}>
    <h2 id={title}>Avvia consegna</h2>
    {options?.status === "ready" && <fieldset className={styles.choices} disabled={blocked}>
      <legend>Rider</legend>
      {options.riders.map(rider => <label key={rider.id}>
        <input type="radio" name={title} checked={choice === rider.id}
          onChange={() => setState(previous => ({ ...previous, choice: rider.id }))} />{rider.name}
      </label>)}
      <label><input type="radio" name={title} checked={choice === null}
        onChange={() => setState(previous => ({ ...previous, choice: null }))} />Senza rider</label>
    </fieldset>}
    {loading && <p role="status">Caricamento…</p>}
    {message && <p role="alert">{message}</p>}
    {state.review && options?.status === "ready" && <p>{assignedRider
      ? `Rider assegnato: ${assignedRider.name}` : options.assignment ? "Rider assegnato" : "Non assegnato"}</p>}
    <div className={styles.actions}>
      <button type="button" className={styles.secondary} disabled={writing} onClick={onClose}>Annulla</button>
      {readFailed
        ? <button type="button" disabled={loading} onClick={() => { setLoading(true); setReload(value => value + 1); }}>Aggiorna ordini</button>
        : <button type="button" disabled={blocked || options?.status !== "ready" || !valid} onClick={() => void confirm()}>Avvia consegna</button>}
    </div>
  </dialog>;
}
