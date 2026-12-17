import type {
  OperationalSetup, PilotAnalyticsApi, PilotAnalyticsOverview, PilotWeeklyForecastDay, StaffingProposalConfirmation
} from "@pizzaos/domain";
import { useEffect, useRef, useState } from "react";
import { sameStoreValue } from "../individual-ordering";
import { useUnsavedChanges } from "../unsaved-changes";
import { servicesForStaffing, staffingScenarios, scenarioTotals } from "./staffing-scenarios";
import styles from "./pilot-analytics.module.css";

const format = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 });
const meals = { lunch: "Pranzo", dinner: "Cena" };
const number = (v: number) => format.format(v);
const summary = (s: ReturnType<typeof scenarioTotals>) => number(s.hours) + " ore · " +
  (s.coverage === null ? "—" : number(s.coverage * 100) + "%");
function serviceKey(day: PilotWeeklyForecastDay) {
  return [day.localDate, day.meal, day.deliveries.expected, day.deliveries.booked];
}
function applied(setup: OperationalSetup, input: StaffingProposalConfirmation) {
  return input.changes.every(change => setup.settings.exceptions?.[change.date]?.meals?.[change.meal]?.riders === change.riders);
}

type Draft = { setup: OperationalSetup; days: PilotWeeklyForecastDay[]; today: string };

export function StaffingProposals({ api, warehouse, storeId, timeZone, onActive }: {
  api: PilotAnalyticsApi; warehouse: PilotAnalyticsOverview | null; storeId: string; timeZone: string;
  onActive(active: boolean): void;
}) {
  const [draft, setDraft] = useState<Draft>();
  const [minutes, setMinutes] = useState("");
  const [custom, setCustom] = useState<string[]>();
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState<StaffingProposalConfirmation>();
  const [message, setMessage] = useState("");
  const [conflict, setConflict] = useState(false);
  const busy = useRef(false);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  useUnsavedChanges(!!(draft && (minutes || pending || uncertain)));
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone }).format(new Date());
  const days = warehouse?.scope === "store" && warehouse.storeIds.includes(storeId) && warehouse.status === "current"
    ? warehouse.weeklyForecast?.filter(day => day.storeId === storeId) ?? [] : [];
  if (!api.staffingSetup || !api.confirmStaffing || (!days.length && !draft && !pending)) return null;
  const stale = draft && (draft.today !== today || !sameStoreValue(draft.days.map(serviceKey), days.map(serviceKey)));
  const services = draft ? servicesForStaffing(draft.days, draft.setup, draft.today) : [];
  const validMinutes = Number.isSafeInteger(Number(minutes)) && Number(minutes) > 0 && Number(minutes) <= 1440;
  const rows = validMinutes ? staffingScenarios(services, Number(minutes)) : [];
  const inputs = custom ?? rows.map(row => String(row.extra));
  const invalid = inputs.some(value => !/^\d+$/.test(value) || Number(value) > 40);
  const changes = rows.flatMap((row, i) => row.current === Number(inputs[i]) ? [] :
    [{ date: row.date, meal: row.meal, riders: Number(inputs[i]) }]);
  const canWrite = !!(draft?.setup.canConfirmStaffing && !stale && !conflict && !pending && !invalid && changes.length);

  function close() {
    setDraft(undefined); setConfirm(false); setCustom(undefined); setConflict(false);
    setMinutes(""); setUncertain(undefined); onActive(false);
  }
  async function load() {
    if (busy.current || !api.staffingSetup) return;
    busy.current = true; setPending(true); onActive(true); setMessage("");
    try {
      const setup = await api.staffingSetup(storeId);
      if (active.current) setDraft({ setup, days, today });
    } catch {
      if (active.current) { setMessage("Impossibile caricare i turni."); onActive(false); }
    } finally {
      busy.current = false;
      if (active.current) setPending(false);
    }
  }
  async function save() {
    if (!api.staffingSetup || !api.confirmStaffing || busy.current || !draft?.setup.orderSchedule ||
        (!uncertain && !(canWrite && confirm))) return;
    const input: StaffingProposalConfirmation = uncertain ?? {
      expected: { settings: draft.setup.settings, orderSchedule: draft.setup.orderSchedule }, changes, confirmed: true
    };
    busy.current = true; setPending(true); setMessage("");
    try {
      let latest: OperationalSetup;
      if (uncertain) latest = await api.staffingSetup(storeId);
      else {
        try {
          latest = await api.confirmStaffing(storeId, input);
        } catch {
          if (!active.current) return;
          setUncertain(input);
          latest = await api.staffingSetup(storeId);
        }
      }
      if (!active.current) return;
      if (applied(latest, input)) {
        close();
        setMessage("Turni confermati.");
      } else {
        const changed = !sameStoreValue(latest.settings, input.expected.settings) ||
          !sameStoreValue(latest.orderSchedule, input.expected.orderSchedule) || !latest.canConfirmStaffing;
        setUncertain(undefined); setConfirm(false); setConflict(changed);
        setMessage(changed ? "Le regole sono cambiate. Chiudi la proposta e verifica i turni." : "Modifica non confermata. Verifica prima di riprovare.");
      }
    } catch {
      if (active.current) { setUncertain(input); setMessage("Esito da verificare. Rileggi i turni prima di riprovare."); }
    } finally {
      busy.current = false;
      if (active.current) setPending(false);
    }
  }

  return <section className={styles.dataSection}>
    <h3>Suggerimenti per i turni</h3>
    {message && <p role="status">{message}</p>}
    {!draft ? <button type="button" disabled={pending} onClick={() => void load()}>Confronta turni</button> : <>
      {stale && <p role="alert">Le previsioni sono cambiate. Chiudi la proposta e verifica i nuovi dati.</p>}
      <p className={styles.period}>Sono inclusi i servizi di consegna con stima disponibile, senza fasce personalizzate o turni nominativi sovrapposti.</p>
      {!services.length ? <p>Nessun servizio disponibile per il confronto.</p> : <>
        <label className={styles.controls}>Minuti medi per consegna, incluso il rientro
          <input type="number" min={1} max={1440} required disabled={pending || !!uncertain} value={minutes}
            onChange={event => { setMinutes(event.target.value); setCustom(undefined); setConfirm(false); setMessage(""); }} />
        </label>
        {rows.length > 0 && <>
          <div className={styles.metrics}>
            <div>Turni attuali<strong>{summary(scenarioTotals(rows, rows.map(row => row.current)))}</strong></div>
            <div>Stesse ore<strong>{summary(scenarioTotals(rows, rows.map(row => row.equalHours)))}</strong></div>
            <div>Con rinforzi<strong>{summary(scenarioTotals(rows, rows.map(row => row.extra)))}</strong></div>
            <div>Proposta<strong>{invalid ? "—" : summary(scenarioTotals(rows, inputs.map(Number)))}</strong></div>
          </div>
          <p>La percentuale indica la quota di minuti richiesti coperta dai rider. È una simulazione per servizio e non garantisce puntualità nelle singole fasce.</p>
          <div className={styles.controls}>
            <button type="button" disabled={pending || !!uncertain} onClick={() => { setCustom(rows.map(row => String(row.equalHours))); setConfirm(false); }}>Usa le stesse ore</button>
            <button type="button" disabled={pending || !!uncertain} onClick={() => { setCustom(undefined); setConfirm(false); }}>Usa i rinforzi</button>
          </div>
          <div className={styles.tableWrap} role="region" aria-label="Servizi di consegna" tabIndex={0}>
            <table className={styles.table} aria-label="Confronto turni">
              <thead><tr>{["Servizio", "Consegne previste", "Già prenotate", "Minuti richiesti", "Ore per rider", "Rider attuali", "Stesse ore", "Con rinforzi", "Proposta"].map(label =>
                <th scope="col" key={label}>{label}</th>)}</tr></thead>
              <tbody>{rows.map((row, i) => {
                const service = row.date.split("-").reverse().join("/") + " · " + meals[row.meal];
                return <tr key={service}>
                  <td>{service}</td><td>{number(row.expected)}</td><td>{row.booked}</td><td>{row.demand}</td>
                  <td>{number(row.minutes / 60)}</td><td>{row.current}</td><td>{row.equalHours}</td><td>{row.extra}</td>
                  <td><input aria-label={"Rider " + service} type="number" min={0} max={40} required value={inputs[i]}
                    disabled={pending || !!uncertain} onChange={event => {
                      setCustom(inputs.map((n, j) => i === j ? event.target.value : n)); setConfirm(false);
                    }} /></td>
                </tr>;
              })}</tbody>
            </table>
          </div>
          {draft.setup.canConfirmStaffing && !uncertain && <div className={styles.controls}>
            {confirm && <p>Applica le modifiche ai rider di {changes.length} servizi? I turni nominativi e i pizzaioli restano invariati.</p>}
            {confirm && <button type="button" disabled={pending} onClick={() => setConfirm(false)}>Annulla</button>}
            <button type="button" key={String(confirm)} disabled={!canWrite} onClick={() => confirm ? void save() : setConfirm(true)}>
              {confirm ? "Conferma turni" : "Verifica proposta"}
            </button>
          </div>}
        </>}
      </>}
      {uncertain && <button type="button" disabled={pending} onClick={() => void save()}>Verifica esito</button>}
      <button type="button" disabled={pending || !!uncertain} onClick={() => { close(); setMessage(""); }}>Chiudi</button>
    </>}
  </section>;
}