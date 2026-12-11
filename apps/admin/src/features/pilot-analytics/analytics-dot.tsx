import type { PilotAnalyticsInsight, PilotAnalyticsInsightQuery } from "@pizzaos/domain";
import { useId, useRef, useState, type FormEvent } from "react";
import styles from "./pilot-analytics.module.css";

const questions: Record<PilotAnalyticsInsightQuery["kind"], string> = {
  sales: "Come stanno andando vendite e ordini?",
  products: "Quali prodotti stanno vendendo di più?",
  workload: "Quali fasce richiedono più attenzione?",
};

export function AnalyticsDot({ storeId, filters, timeZone, dataset, ask }: {
  storeId: string;
  filters: Omit<PilotAnalyticsInsightQuery, "kind">;
  timeZone: string;
  dataset: string | null;
  ask: (storeId: string, query: PilotAnalyticsInsightQuery) => Promise<PilotAnalyticsInsight>;
}) {
  const id = useId();
  const [kind, setKind] = useState<PilotAnalyticsInsightQuery["kind"]>("sales");
  const [attempt, setAttempt] = useState<{ dataset: string; state: "pending" | "failed"; answer?: undefined }
    | { dataset: string; state: "answered"; answer: PilotAnalyticsInsight } | null>(null);
  const pending = useRef<{ dataset: string } | null>(null);
  const active = attempt?.dataset === dataset ? attempt : null;
  const busy = active?.state === "pending";
  const failed = active?.state === "failed";
  const answer = active?.answer;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!dataset || pending.current?.dataset === dataset) return;
    const run = { dataset };
    pending.current = run;
    setAttempt({ dataset, state: "pending" });
    try {
      const result = await ask(storeId, { ...filters, kind });
      if (pending.current === run) setAttempt({ dataset, state: "answered", answer: result });
    } catch {
      if (pending.current === run) setAttempt({ dataset, state: "failed" });
    } finally {
      if (pending.current === run) pending.current = null;
    }
  }

  if (!dataset) return null;
  const observed = answer ? new Intl.DateTimeFormat("it-IT", {
    timeZone, dateStyle: "short", timeStyle: "short"
  }).format(new Date(answer.updatedAt)) : null;
  return <section className={styles.dataSection} aria-labelledby={`${id}-heading`}>
    <h3 id={`${id}-heading`}>Dot</h3>
    <form className={styles.controls} onSubmit={submit}>
      <label htmlFor={`${id}-question`}>Domanda</label>
      <select id={`${id}-question`} value={kind} disabled={busy} onChange={event => {
        setKind(event.target.value as PilotAnalyticsInsightQuery["kind"]);
        pending.current = null;
        setAttempt(null);
      }}>
        {Object.entries(questions).map(([value, question]) => <option key={value} value={value}>{question}</option>)}
      </select>
      <button type="submit" disabled={busy}>Analizza</button>
    </form>
    {busy && <p role="status">Analisi in corso…</p>}
    {failed && <p role="alert">Dot non è riuscito a completare l’analisi. Riprova.</p>}
    {answer && <div className={styles.dotAnswer} aria-live="polite">
      <p>{answer.text}</p>
      <p className={styles.period}>Dati al {observed} · Versione {answer.metricVersion}</p>
    </div>}
  </section>;
}
