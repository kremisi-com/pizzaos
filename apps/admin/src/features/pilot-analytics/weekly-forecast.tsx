import type { PilotAnalyticsOverview, PilotDemandEstimate, PilotWeeklyForecastDay } from "@pizzaos/domain";
import { useState } from "react";
import styles from "./pilot-analytics.module.css";

const format = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 });
const calendar = new Intl.DateTimeFormat("it-IT", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
const source = { native: "PizzaOS", xmenu: "XMenu", mixed: "PizzaOS e XMenu", insufficient: "Storico insufficiente" };
const risk = { low: "Basso", watch: "Da verificare", high: "Elevato", unknown: "Da valutare" };
const method = { mean4: "Media di 4 settimane", previous: "Settimana precedente", median: "Mediana" };
const meals = { lunch: "Pranzo", dinner: "Cena" };
const dateOf = (value: string) => calendar.format(Date.parse(value + "T12:00:00Z"));
const number = (value: number | null) => value === null ? "—" : format.format(value);
function error(expected: number | null, actual: number | null) {
  return expected === null || actual === null ? "—" : number(Math.abs(expected - actual));
}

function ForecastDetail({ day, timeZone }: { day: PilotWeeklyForecastDay; timeZone: string }) {
  const values: [string, PilotDemandEstimate][] = [
    ["Ordini", day.orders], ["Ritiri", day.pickups], ["Consegne", day.deliveries],
    ["Pizze", day.pizzas], ["Posti forno", day.ovenUnits]
  ];
  const issued = new Intl.DateTimeFormat("it-IT", { timeZone, dateStyle: "short", timeStyle: "short" });
  return <>
    <h4>{dateOf(day.localDate)} · {meals[day.meal]}</h4>
    <p className={styles.period}>{source[day.source]} · Stima del {issued.format(Date.parse(day.issuedAt))} · Anticipo di {day.horizonDays} {day.horizonDays === 1 ? "giorno" : "giorni"}</p>
    <div className={styles.tableWrap} role="region" aria-label="Dettaglio della previsione" tabIndex={0}>
      <table className={styles.table} aria-label="Produzione prevista">
        <thead><tr>{["Misura", "Stima", "Già prenotati", "Intervallo storico", "+20%", "+40%", "Campioni", "Metodo", "Errore medio", "Errore settimana precedente", "Verifiche"].map(label =>
          <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{[...values, ...day.departments.map(({ id, name, load }): [string, PilotDemandEstimate] => [name ?? id, load])]
          .map(([label, item], index) => <tr key={index}>
            <td>{label}</td><td>{item.expected === null ? "Storico insufficiente" : number(item.expected)}</td>
            <td>{number(item.booked)}</td>
            <td>{item.lower === null || item.upper === null ? "—" : number(item.lower) + "–" + number(item.upper)}</td>
            <td>{number(item.plus20)}</td><td>{number(item.plus40)}</td><td>{item.samples}</td>
            <td>{item.method ? method[item.method] : "—"}</td>
            <td>{number(item.mae)}</td><td>{number(item.previousMae)}</td><td>{item.evaluated}</td>
          </tr>)}</tbody>
      </table>
    </div>
    <p className={styles.period}>Le stime includono le prenotazioni. Le colonne +20% e +40% simulano picchi di domanda.
      L’errore medio assoluto confronta le stime con i risultati osservati, nella stessa unità della riga.</p>
  </>;
}

export function WeeklyForecast({ warehouse, storeId, timeZone }: {
  warehouse: PilotAnalyticsOverview; storeId: string; timeZone: string;
}) {
  const [detail, setDetail] = useState("");
  if (warehouse.scope !== "store" || !warehouse.storeIds.includes(storeId) || warehouse.status === "unavailable") return null;
  const days = warehouse.weeklyForecast?.filter(row => row.storeId === storeId) ?? [];
  const results = warehouse.forecastResults?.filter(row => row.storeId === storeId) ?? [];
  if (!days.length && !results.length) return null;
  const keyOf = (day: PilotWeeklyForecastDay) => day.localDate + day.meal;
  const current = days.find(day => keyOf(day) === detail) ?? days[0];

  return <section className={styles.dataSection}>
    <h3>Previsioni settimanali</h3>
    {current && <>
      <p className={styles.period}>Seleziona un servizio per vedere le prenotazioni, le stime per reparto e gli errori storici. Il trattino indica un dato non disponibile.</p>
      <div className={styles.tableWrap} role="region" tabIndex={0} aria-label="Servizi dei prossimi sette giorni">
        <table className={styles.table} aria-label="Previsioni settimanali">
          <thead><tr>{["Servizio", "Ordini", "Ritiri", "Consegne", "Pizze", "Posti forno previsti", "Capacità forno", "Rischio di saturazione"].map(label =>
            <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{days.map(day => <tr key={keyOf(day)}>
            <td><button className={styles.service} type="button" aria-pressed={current === day} onClick={() => setDetail(keyOf(day))}>
              {dateOf(day.localDate)} · {meals[day.meal]}
            </button></td>
            <td>{number(day.orders.expected)}</td><td>{number(day.pickups.expected)}</td><td>{number(day.deliveries.expected)}</td>
            <td><strong>{number(day.pizzas.expected)}</strong></td>
            <td>{number(day.ovenUnits.expected)}</td><td>{number(day.capacity)}</td>
            <td><span className={styles.risk} data-risk={day.risk}>{risk[day.risk]}</span></td>
          </tr>)}</tbody>
        </table>
      </div>
      <ForecastDetail day={current} timeZone={timeZone} />
    </>}
    {results.length > 0 && <details className={styles.history}>
      <summary>Confronto con i consuntivi</summary>
      <div className={styles.tableWrap} tabIndex={0} role="region" aria-label="Risultati delle previsioni">
        <table className={styles.table} aria-label="Confronto con i consuntivi">
          <thead><tr>{["Servizio", "Anticipo (giorni)", "Ordini previsti", "Ordini osservati", "Errore assoluto ordini", "Pizze previste", "Pizze osservate", "Errore assoluto pizze"].map(label =>
            <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{results.map(row => <tr key={[row.localDate, row.meal, row.horizonDays].join("/")}>
            <td>{dateOf(row.localDate)} · {meals[row.meal]}</td><td>{row.horizonDays}</td>
            <td>{number(row.expectedOrders)}</td><td>{number(row.actualOrders)}</td><td>{error(row.expectedOrders, row.actualOrders)}</td>
            <td>{number(row.expectedPizzas)}</td><td>{number(row.actualPizzas)}</td><td>{error(row.expectedPizzas, row.actualPizzas)}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </details>}
  </section>;
}