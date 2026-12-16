import { MealDefaults } from "./meal-defaults";
import { MealWeek, weekdays as days } from "./meal-week";
import { useState } from "react";
import {
  defaultDeliveryPlanning, effectivePlanningDay, staffingFor, mealAt,
  emptyPlanningDay,
  type DeliveryPlanning,
  type OperationalSettings,
  type OperationalSetup,
  type PlanningDay
} from "@pizzaos/domain";
import styles from "./operational-board.module.css";


const fields: [Exclude<keyof DeliveryPlanning, "enabled" | "staffing">, string, number, number][] = [
  ["normal", "Fascia normale (min)", 5, 180],
  ["flexible", "Fascia flessibile (min)", 10, 240],
  ["step", "Intervallo tra proposte (min)", 5, 60],
  ["discount", "Sconto flessibile (%)", 0, 100],
  ["bag", "Capacità borsa (pizze)", 1, 100],
  ["maxStops", "Consegne per giro", 1, 6],
  ["stop", "Sosta per consegna (min)", 1, 60],
  ["age", "Tempo massimo dalla sfornata (min)", 1, 180],
  ["prep", "Preparazione (min)", 0, 120],
  ["pickupLead", "Anticipo ritiro (min)", 0, 180],
  ["margin", "Margine di sicurezza (%)", 0, 90]
];
function time(value: number) {
  return [Math.floor(value / 60), value % 60].map((v) => String(v).padStart(2, "0")).join(":");
}
function minutes(value: string) {
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}

export function PlanningFields({
  draft,
  setup,
  edit
}: {
  draft: OperationalSettings;
  setup: OperationalSetup;
  edit<K extends keyof OperationalSettings>(key: K, value: OperationalSettings[K]): void;
}) {
  const [weekday, setWeekday] = useState(0);
  const [date, setDate] = useState("");
  const week = draft.week ?? Array.from({ length: 7 }, emptyPlanningDay);
  const exceptions = draft.exceptions ?? {};
  const index = date ? (new Date(date + "T12:00Z").getUTCDay() + 6) % 7 : weekday;
  const day = effectivePlanningDay(week[index] ?? emptyPlanningDay(), exceptions[date]);
  const planning = draft.planning ?? defaultDeliveryPlanning();
  const observations=setup.demand?.filter(row=>row.weekday===index+1)??[];
  function update(patch: Partial<PlanningDay>) {
    const next = { ...day, ...patch };
    if (date) {
      delete next.inheritWeek;
      if (exceptions[date]?.meals) next.meals = exceptions[date].meals;
      else delete next.meals;
      edit("exceptions", { ...exceptions, [date]: next });
    }
    else
      edit(
        "week",
        week.map((v, i) => (i === index ? next : v))
      );
  }
  return (
    <section className={styles.panel} id="pianificazione">
      <h3>Fasce orarie e capacità</h3>
      <label>
        <input
          type="checkbox"
          checked={planning.enabled}
          onChange={(event) => edit("planning", { ...planning, enabled: event.target.checked })}
        />{" "}
        Pianificazione di cucina e consegne
      </label>
      <p>
        Con la pianificazione attiva, il calendario definisce le aperture. La disponibilità dipende da reparti, turni e
        carrello. Con zero rider previsti resta solo il ritiro.
      </p>
      {setup.orderSchedule && <MealDefaults planning={planning} schedule={setup.orderSchedule}
        change={value => edit("planning",value)} week={week} changeWeek={value => edit("week",value)} />}
      <div className={styles.mappingGrid}>
        {fields.map(([key, label, min, max]) => (
          <label key={key} className={styles.field}>
            {label}
            <input
              type="number"
              min={min}
              max={max}
              required
              value={planning[key] ?? 5}
              onChange={(event) => edit("planning", { ...planning, [key]: Number(event.target.value) })}
            />
          </label>
        ))}
      </div>
      <h3>Turni e singola data</h3>
      <div className={styles.mappingGrid}>
        <label className={styles.field}>
          Settimana tipo
          <select
            value={index}
            onChange={(event) => {
              setDate("");
              setWeekday(Number(event.target.value));
            }}
          >
            {days.map((name, i) => (
              <option key={name} value={i}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          Solo per la data
          <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        </label>
      </div>
      {date && planning.staffing && setup.orderSchedule && <MealWeek schedule={setup.orderSchedule}
        defaults={planning.staffing} split={planning.staffing.split} week={week} exception={exceptions[date]}
        date={date} update={(_,next) => {
          const values = { ...exceptions, [date]:next };
          if (next.inheritWeek && !next.meals) delete values[date];
          edit("exceptions",values);
        }} />}
      <h4>Suggerimenti per i turni</h4>
      {!observations.length && <p>Non ci sono ancora dati per questo giorno della settimana.</p>}
      {observations.length>0&&<p>Ultime otto settimane, solo sessioni concluse da almeno 24 ore. La previsione usa la mediana delle giornate con richieste, con almeno quattro osservazioni. I turni restano da confermare.</p>}
      {observations.map(row=>{
        const defaults = planning.staffing;
        const counts = defaults && Array.from({length:60},(_,offset) => {
          const at = row.hour*60 + offset;
          return staffingFor(defaults,day,mealAt(at,defaults.split),at);
        });
        const covered=counts ? counts.every(v => v.riders > 0) : day.shifts.some(s=>s.from<=row.hour*60&&s.until>=(row.hour+1)*60);
        return <p key={row.service+row.hour}>
          <strong>{row.service==="delivery"?"Consegna":"Ritiro"} dalle {row.hour}:00</strong>
          {" · "}{row.requests} richieste, {row.excluded} prime scelte escluse, {row.offers} alternative disponibili, {row.alternatives} alternative scelte, {row.requests-row.converted-row.failed-row.pending} senza invio, {row.failed} pagamenti non riusciti, {row.pending} in attesa.
          {row.expected!==null && <> Richieste previste nell’ora circa {row.expected}.
            {row.service==="delivery"&&!covered&&" Verifica la copertura dei rider."}
            {(counts ? counts.some(v => !v.cooks) : !day.cooks)&&" Verifica la presenza in cucina."}</>}
        </p>;
      })}
      {date && (
        <p>
          Modifiche valide solo per il {date.split("-").reverse().join("/")}.{" "}
          <button type="button" className={styles.button} onClick={() => setDate("")}>
            Torna alla settimana
          </button>
        </p>
      )}
      {Object.keys(exceptions)
        .sort()
        .map((key) => (
          <button type="button" className={styles.button} key={key} onClick={() => setDate(key)}>
            {key.split("-").reverse().join("/")}
          </button>
        ))}
      {exceptions[date] && (
        <button
          type="button"
          className={styles.button}
          onClick={() => {
            const next = { ...exceptions };
            delete next[date];
            edit("exceptions", next);
          }}
        >
          Ripristina settimana tipo
        </button>
      )}
      <div className={styles.mappingGrid}>
        {!planning.staffing && <label className={styles.field}>
          Pizzaioli
          <input
            type="number"
            min={0}
            max={40}
            required
            value={day.cooks}
            onChange={(e) => update({ cooks: Number(e.target.value) })}
          />
        </label>}
        <label className={styles.field}>
          Ritardo cucina (min)
          <input
            type="number"
            min={0}
            max={240}
            required
            value={day.delay}
            onChange={(e) => update({ delay: Number(e.target.value) })}
          />
        </label>
      </div>
      {draft.departments.map((d) => (
        <label key={d.id}>
          <input
            type="checkbox"
            checked={day.unavailable.includes(d.id)}
            onChange={(e) =>
              update({
                unavailable: e.target.checked ? [...day.unavailable, d.id] : day.unavailable.filter((id) => id !== d.id)
              })
            }
          />{" "}
          {d.name} non disponibile
        </label>
      ))}
      {day.shifts.map((shift, i) => {
        const change = (patch: Partial<typeof shift>) =>
          update({ shifts: day.shifts.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
        return (
          <div key={i} className={styles.mappingGrid}>
            <label className={styles.field}>
              Rider
              <select required value={shift.riderId} onChange={(e) => change({ riderId: e.target.value })}>
                <option value="">Seleziona rider</option>
                {setup.riders
                  .filter((r) => draft.riders.some((s) => s.riderId === r.id))
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className={styles.field}>
              Inizio turno
              <input
                type="time"
                required
                value={time(shift.from)}
                onChange={(e) => change({ from: minutes(e.target.value) })}
              />
            </label>
            <label className={styles.field}>
              Fine turno
              <input
                type="time"
                required
                value={time(shift.until % 1440)}
                onChange={(e) => change({ until: minutes(e.target.value) || 1440 })}
              />
            </label>
            <button
              type="button"
              className={styles.button}
              onClick={() => update({ shifts: day.shifts.filter((_, k) => k !== i) })}
            >
              Rimuovi turno
            </button>
          </div>
        );
      })}
      <button
        className={styles.button}
        type="button"
        disabled={!draft.riders.length}
        onClick={() => update({ shifts: [...day.shifts, { riderId: "", from: 1080, until: 1320 }] })}
      >
        Aggiungi turno
      </button>
      {day.external.map((item, i) => (
        <div className={styles.mappingGrid} key={i}>
          <label className={styles.field}>
            Orario ordine esterno
            <input
              type="time"
              required
              value={time(item.at)}
              onChange={(e) =>
                update({ external: day.external.map((v, k) => (k === i ? { ...v, at: minutes(e.target.value) } : v)) })
              }
            />
          </label>
          <label className={styles.field}>
            Pizze
            <input
              type="number"
              required
              min={1}
              max={500}
              value={item.quantity}
              onChange={(e) =>
                update({
                  external: day.external.map((v, k) => (k === i ? { ...v, quantity: Number(e.target.value) } : v))
                })
              }
            />
          </label>
          <button
            type="button"
            className={styles.button}
            onClick={() => update({ external: day.external.filter((_, k) => k !== i) })}
          >
            Rimuovi ordine esterno
          </button>
        </div>
      ))}
      <button
        type="button"
        className={styles.button}
        onClick={() => update({ external: [...day.external, { at: 1140, quantity: 1 }] })}
      >
        Aggiungi ordine esterno
      </button>
    </section>
  );
}
