import type { PrivacyCase, PrivacyQueue } from "@pizzaos/domain";
import { useEffect, useRef, useState } from "react";
import styles from "./platform.module.css";

const reasons = { assistance: "Assistenza richiesta", hold: "Vincolo o contestazione", role: "Ruolo protetto o identità da verificare",
  dependency: "Dati collegati da verificare", renewal: "Disdetta da verificare" };

export function PrivacyRequests({ control }: { control: PrivacyQueue }) {
  const [items,setItems] = useState<PrivacyCase[]>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  async function load(id?: string) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setBusy(true); setError(false);
    try {
      const result = await control(controller.signal, id ? { id, expected:"review" } : undefined);
      if (!controller.signal.aborted) setItems(result);
    } catch {
      if (!controller.signal.aborted) { setItems(undefined); setError(true); }
    } finally { if (!controller.signal.aborted) setBusy(false); }
  }
  return <section className={styles.card}>
    <div className={styles.toolbar}><h2>Richieste privacy</h2>
      <button type="button" disabled={busy} onClick={() => void load()}>{items || error ? "Aggiorna richieste" : "Consulta richieste"}</button>
    </div>
    {error && <p role="alert">Esito non verificato. Aggiorna le richieste prima di procedere.</p>}
    {items?.length === 0 && <p>Nessun caso da verificare.</p>}
    {items?.map(item => <article key={item.id}>
      <strong>{reasons[item.reason]}</strong>
      <p>{item.email} · {item.storeId ?? "Intero account"} · {new Date(item.createdAt).toLocaleDateString("it-IT")}</p>
      {item.kind === "assistance"
        ? <button type="button" disabled={busy} onClick={() => void load(item.id)}>Segna assistenza come conclusa</button>
        : <p>La cancellazione verrà rivalutata automaticamente dopo la risoluzione del vincolo.</p>}
    </article>)}
  </section>;
}
