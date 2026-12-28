import type { PowerChange, PowerPlan, PowerState } from "@pizzaos/domain";
import { useEffect, useRef, useState } from "react";
import { useUnsavedChanges } from "../unsaved-changes";
import styles from "./pc-power.module.css";

export type PowerControl = (signal: AbortSignal, change?: PowerChange) => Promise<PowerState>;
const reasons = {
  sync: "Sincronizzazione", day: "Fascia diurna", disabled: "Automazione disattivata", hold: "Acceso stanotte",
  waiting: "In attesa del prossimo controllo", input: "Inattività insufficiente", windows: "Finestre aperte",
  codex: "Codex occupato o non verificabile", work: "Attività in corso", unknown: "Verifica locale non riuscita",
  warning: "Preavviso di ibernazione", cancelled: "Ibernazione annullata", ready: "Ultima verifica prima dell’ibernazione"
};
const numbers = [
  ["idle", "Inattività", 1, 720], ["warning", "Preavviso", 30, 300],
  ["interval", "Intervallo", 5, 120], ["cutoff", "Ultimo controllo prima del risveglio", 15, 240]
] as const;
type Draft = { expected: PowerPlan; patch: Partial<PowerPlan> };
function matches(change: PowerChange, current: PowerState) {
  return "night" in change ? current.night === change.night && current.hold === change.hold :
    Object.entries(change.patch).every(([key, value]) => current.plan[key as keyof PowerPlan] === value);
}

export function PcPowerPanel({ control, onDenied }: { control: PowerControl; onDenied(): void }) {
  const [state, setState] = useState<PowerState>();
  const [draft, setDraft] = useState<Draft>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  useUnsavedChanges(Boolean(draft || busy));
  const send = useRef<(change?: PowerChange) => void>(() => {});
  useEffect(() => {
    let request: AbortController | undefined;
    let timer: number | undefined;
    let pending: PowerChange | undefined;
    let writing = false;
    function hide() {
      window.clearTimeout(timer);
      request?.abort();
      writing = false;
      setState(undefined);
    }
    function reload() { if (!document.hidden && document.hasFocus() && !writing) void refresh(); }
    function visibility() { if (document.hidden) hide(); else reload(); }
    async function refresh(change?: PowerChange) {
      if (writing) return;
      window.clearTimeout(timer);
      request?.abort();
      const controller = new AbortController();
      request = controller;
      if (change) {
        pending = change;
        writing = true;
        setBusy(true);
        setMessage("");
      }
      try {
        const next = await control(controller.signal, change);
        if (controller.signal.aborted) return;
        setState(next);
        setOffline(false);
        if (pending) {
          if (matches(pending, next)) {
            if ("patch" in pending) setDraft(undefined);
            setMessage("Salvataggio confermato.");
          } else setMessage("Modifica non confermata. Controlla i valori prima di riprovare.");
          pending = undefined;
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error && typeof error === "object" && "status" in error && [401, 403].includes(Number(error.status))) {
          setState(undefined);
          setDraft(undefined);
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
      timer = window.setTimeout(reload, 10000);
    }
    send.current = change => void refresh(change);
    reload();
    window.addEventListener("focus", reload);
    window.addEventListener("blur", hide);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      request?.abort();
      window.clearTimeout(timer);
      window.removeEventListener("focus", reload);
      window.removeEventListener("blur", hide);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [control, onDenied]);

  const retry = offline && <p role="alert">Stato non verificato. <button onClick={() => send.current()}>Riprova</button></p>;
  if (!state) return retry || null;
  const { contact, plan, hold } = state;
  const current = { ...plan, ...draft?.patch };
  const stale = offline || !contact || Date.parse(state.now) - Date.parse(contact.observedAt) > 180000;
  const status = stale ? "Contatto non verificato" : contact.revision !== state.revision ? "In attesa del PC" : "Programma ricevuto";
  const conflict = draft && (Object.keys(draft.patch) as (keyof PowerPlan)[]).some(key => draft.expected[key] !== plan[key]);
  function edit<K extends keyof PowerPlan>(key: K, value: PowerPlan[K]) {
    setMessage("");
    setDraft(old => {
      const expected = { ...plan };
      const patch = { ...old?.patch };
      if (old) for (const dirty of Object.keys(old.patch) as (keyof PowerPlan)[]) {
        Object.assign(expected, { [dirty]: old.expected[dirty] });
      }
      if (value === expected[key]) delete patch[key];
      else patch[key] = value;
      return Object.keys(patch).length ? { expected, patch } : undefined;
    });
  }
  return <section aria-label="PC Andrea" className={styles.panel}>
    <div className={styles.row}>
      <h2>PC Andrea</h2>
      <button disabled={busy || offline} onClick={() => send.current({ night: state.night, expected: hold, hold: !hold })}>
        {hold ? "Ripristina programma" : "Mantieni acceso stanotte"}
      </button>
    </div>
    <dl>
      <div><dt>Stato</dt><dd>{status}</dd></div>
      <div><dt>Ultimo contatto</dt><dd>{contact ? new Date(contact.observedAt).toLocaleString("it-IT", { timeZone: "Europe/Rome" }) : "—"}</dd></div>
      <div><dt>Motivo</dt><dd>{contact ? reasons[contact.reason] : "—"}</dd></div>
    </dl>
    <form onSubmit={event => {
      event.preventDefault();
      if (draft && !conflict && !offline && !busy) send.current(draft);
    }}>
      <fieldset disabled={busy || offline}>
        <div className={styles.row}>
          <label><input type="checkbox" checked={current.enabled} onChange={event => edit("enabled", event.target.checked)} /> Automazione attiva</label>
          <small>Tutti i giorni · Ora italiana</small>
        </div>
        <div className={styles.grid}>
          {(["wake", "start"] as const).map(key => <label key={key}>{key === "wake" ? "Risveglio" : "Inizio controlli"}
            <input required type="time" min={key === "wake" ? "03:00" : current.wake} value={current[key]} onChange={event => edit(key, event.target.value)} />
          </label>)}
          {numbers.map(([key, title, min, max]) => <label key={key}>{title} ({key === "warning" ? "s" : "min"})
            <input required type="number" min={min} max={max} value={current[key] || ""}
              onChange={event => edit(key, Number(event.target.value))} />
          </label>)}
        </div>
        <div className={styles.row}>
          <small>Le modifiche arrivano al prossimo contatto. Un PC già ibernato si risveglia all’ora precedente.</small>
          <button type="submit" disabled={!draft || conflict}>Salva</button>
        </div>
      </fieldset>
    </form>
    {conflict && <p role="alert">Programma modificato altrove. La bozza è conservata. <button disabled={busy} onClick={() => {
      setDraft(undefined); setMessage("");
    }}>Ricarica i valori salvati</button></p>}
    {retry || (message && <p role="status">{message}</p>)}
  </section>;
}
