import type { AutosaveSnapshot, AutosaveController } from "../autosave";
import { failureMessage } from "./draft";
import styles from "./customer-marketing.module.css";

export function CommercialSaveStatus<T>({ snapshot, controller }: { snapshot: AutosaveSnapshot<T>; controller: AutosaveController<T> }) {
  if (["failed", "conflict", "uncertain"].includes(snapshot.state)) return <div className={styles.error}>
    <p role="alert">{snapshot.state === "uncertain" ? "Esito del salvataggio da verificare. La bozza è conservata." : failureMessage(snapshot.error)}</p>
    {snapshot.state !== "conflict" && <button type="button" className={styles.secondary} onClick={() => controller.retry()}>Riprova salvataggio</button>}
  </div>;
  return <p role="status" className={styles.small}>{snapshot.state === "saving" ? "Salvataggio in corso…"
    : snapshot.hasUnsavedChanges ? "Modifiche da salvare. Completa i campi richiesti."
      : "Nessuna modifica da salvare."}</p>;
}
