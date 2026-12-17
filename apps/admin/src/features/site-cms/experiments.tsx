import type { SiteExperiment, SiteMetric, SiteSection } from "@pizzaos/domain";
import { CreativeFields, hasLegacyGraphics, Text, Toggle, update, type EditorProps } from "./fields";
import styles from "./site.module.css";

function variant(section: SiteSection, id: string, weight: number) {
  const { title, subtitle, image, cta, href, original } = section;
  return { id, weight, title, subtitle, image, cta, href, original };
}
function start(section: SiteSection): SiteExperiment {
  return { id: crypto.randomUUID(), name: "", section: section.id, winner: null, active: false,
    variants: [variant(section, "A", 50), variant(section, "B", 50)] };
}

export function Experiments({ draft: { experiments, sections }, edit, upload, metrics }: EditorProps & { metrics: SiteMetric[] }) {
  const archive = metrics.filter(m => !experiments.some(e => e.id === m.experiment && e.variants.some(v => v.id === m.variant)));
  return <>
    <div className={styles.row}>
      <h2>Test A/B</h2>
      <button onClick={() => edit({ experiments: [start(sections[0]), ...experiments] })}>Nuovo test</button>
    </div>
    <p>Salva e pubblica per applicare le modifiche. Per cambiare ipotesi duplica il test, così i risultati rimangono separati.</p>
    {experiments.map((experiment, index) => {
      const { variants, winner, active } = experiment;
      const section = sections.find(s => s.id === experiment.section)!;
      const set = (patch: Partial<SiteExperiment>) => edit({ experiments: update(experiments, index, patch) });
      const total = variants.reduce((sum, v) => sum + v.weight, 0);
      return <details key={experiment.id}>
        <summary>{experiment.name || "Nuovo test"} · {experiment.archived ? "Archiviato" : winner ? "Vincitore " + winner : active ? "Attivo" : "In pausa"}</summary>
        <div className={styles.stack}>
          <div className={styles.grid}>
            <Text label="Nome del test" value={experiment.name} set={name => set({ name })} />
            <label>Sezione<select value={section.id} onChange={event => {
              const next = sections.find(s => s.id === event.target.value);
              if (next && window.confirm("Sostituire le varianti con i contenuti della nuova sezione?")) {
                set({ section: next.id, variants: variants.map(v => variant(next, v.id, v.weight)), winner: null, active: false });
              }
            }}>
              {sections.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select></label>
          </div>
          <div className={styles.row}>
            <Toggle label="Test attivo" value={active} set={active => set({ active, archived: false, winner: null })} />
            <label>Vincitore<select value={winner ?? ""} onChange={e => set({ winner: e.target.value || null, active: false, archived: false })}>
              <option value="">Nessuno</option>
              {variants.map(v => <option key={v.id}>{v.id}</option>)}
            </select></label>
            <button onClick={() => edit({ experiments: [...experiments, { ...experiment, archived: false, name: "", id: crypto.randomUUID(), active: false, winner: null }] })}>Duplica test</button>
          </div>
          <button onClick={() => set({ active: false, archived: !experiment.archived })}>{experiment.archived ? "Recupera dall’archivio" : "Archivia test"}</button>
          <Metrics rows={metrics.filter(m => m.experiment === experiment.id && variants.some(v => v.id === m.variant))} />
          <p>Un campo di testo vuoto usa il contenuto della sezione.</p>
          <p>Traffico assegnato {total}% {total !== 100 && "· La somma deve essere 100%."}</p>
          {variants.map((v, i) => <details key={v.id}>
            <summary>{v.id} · {v.weight}% · {v.title}</summary>
            <div className={styles.stack}>
              <label>Traffico (%)<input type="number" min="0" max="100" value={v.weight} onChange={e => set({ variants: update(variants, i, { weight: Number(e.target.value) }) })} /></label>
              <CreativeFields value={v} upload={upload} original={hasLegacyGraphics(section.id)}
                set={patch => set({ variants: update(variants, i, patch) })} />
              {variants.length > 2 && <button onClick={() => set({ winner: winner === v.id ? null : winner, variants: variants.filter(item => item !== v) })}>Rimuovi variante</button>}
            </div>
          </details>)}
          <button disabled={variants.length >= 20} onClick={() => {
            const id = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].find(id => !variants.some(v => v.id === id));
            if (id) set({ variants: [...variants, variant(section, id, 0)] });
          }}>Aggiungi variante</button>
        </div>
      </details>;
    })}
    {archive.length > 0 && <><h3>Risultati storici</h3><Metrics rows={archive} archive /></>}
  </>;
}

const percent = (ratio: number) => ratio.toLocaleString("it-IT", { style: "percent", maximumFractionDigits: 2 });
function conversion({ views, leads }: SiteMetric) {
  if (!views || leads > views) return "—";
  return percent(leads / views);
}

// Wilson score interval for a proportion. Event counts cannot establish independent users.
export function interval({ views, leads }: Pick<SiteMetric, "views" | "leads">) {
  if (!views || leads > views) return "—";
  const z = 1.96;
  const p = leads / views;
  const denominator = 1 + z ** 2 / views;
  const center = p + z ** 2 / (2 * views);
  const margin = z * Math.sqrt((p * (1 - p) + z ** 2 / (4 * views)) / views);
  return percent(Math.max(0, (center - margin) / denominator)) + " – " + percent(Math.min(1, (center + margin) / denominator));
}
function Metrics({ rows, archive }: {rows: SiteMetric[]; archive?: boolean}) {
  if (!rows.length) return <p>Nessun dato raccolto per questo test.</p>;
  return <div className={styles.table}>
    <table><caption>Risultati cumulativi · I clic non sono richieste di contatto.</caption>
      <thead><tr>{archive && <th>Test</th>}<th>Variante</th><th>Visite</th><th>Clic</th><th>Contatti</th><th>Contatti / visite</th><th>Wilson al 95%</th><th>Prove</th><th>Abbonamenti</th><th>Ricavi</th></tr></thead>
      <tbody>{rows.map(m => <tr key={m.experiment + ":" + m.variant}>{archive && <td>{m.experiment}</td>}
        <th>{m.variant}</th><td>{m.views}</td><td>{m.clicks}</td><td>{m.leads}</td><td>{conversion(m)}</td><td>{interval(m)}</td>
        <td>{m.signups}</td><td>{m.subscriptions}</td><td>{(m.revenueCents / 100).toLocaleString("it-IT", { style: "currency", currency: "EUR" })}</td>
      </tr>)}</tbody>
    </table>
    <p>Le visite possono ripetersi per la stessa persona. L’intervallo presuppone visite indipendenti e al massimo un contatto per visita. È indicativo e non determina un vincitore. Confronta periodi di osservazione equivalenti.</p>
  </div>;
}
