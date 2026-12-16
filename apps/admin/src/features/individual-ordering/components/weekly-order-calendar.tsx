"use client";
import { Fragment, useState } from "react";
import {
  emptyServiceDay,
  serviceHours,
  type OvenChange,
  type ServiceDay,
  type ServiceCalendar,
  type WeeklyOrderSchedule,
} from "@pizzaos/domain";
import styles from "./weekly-order-calendar.module.css";

const days = ["Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato", "Domenica"];
const channels = [
  ["kitchen", "Cucina"],
  ["pickup", "Ritiro"],
  ["delivery", "Consegna"],
] as const;
function time(minute: number) {
  return minute < 0 ? "" : [Math.floor(minute / 60), minute % 60].map((n) => String(n).padStart(2, "0")).join(":");
}
function minutes(value: string) {
  return value ? Number(value.slice(0, 2)) * 60 + Number(value.slice(-2)) : -1;
}
function blank(): ServiceCalendar {
  return {
    week: days.map(emptyServiceDay),
    exceptions: {},
    ovens: [],
    interval: 0,
    deliveryLead: 0,
    reserve: 0,
    age: 0,
  };
}
export function WeeklyOrderCalendar({
  schedule,
  onChange,
  timeZone,
  protectedDates,
}: {
  schedule: WeeklyOrderSchedule;
  onChange: (schedule: WeeklyOrderSchedule) => void;
  timeZone: string;
  protectedDates: string[];
}) {
  const [date, setDate] = useState("");
  const cal = schedule.services ?? blank();
  function change(patch: Partial<ServiceCalendar>) {
    const services = { ...cal, ...patch };
    if (patch.ovens) {
      const ids = new Set(patch.ovens.map((o) => o.id));
      const prune = (day: ServiceDay) =>
        day.changes
          ? { ...day, changes: day.changes.map((c) => ({ ...c, ovens: c.ovens.filter((o) => ids.has(o.id)) })) }
          : day;
      services.week = services.week.map(prune);
      services.exceptions = Object.fromEntries(Object.entries(services.exceptions).map(([k, v]) => [k, prune(v)]));
    }
    onChange({
      revision: schedule.revision,
      services,
      days: services.week.map((day, i) => ({ weekday: i + 1, windows: serviceHours(day) })),
    });
  }
  function row(title: string, day: ServiceDay, update: (d: ServiceDay) => void, actions?: React.ReactNode) {
    const changes = day.changes ?? [];
    function setChanges(rows: OvenChange[]) {
      update({ ...day, changes: rows });
    }
    return (
      <Fragment key={title}>
        <tr>
          <th scope="row">
            {title}
            {actions}
            {!!cal.ovens.length && (
              <button type="button" onClick={() => setChanges([...changes, { from: -1, until: -1, ovens: [] }])}>
                Aggiungi eccezione forno
              </button>
            )}
          </th>
          {channels.map(([key, label]) => {
            const ranges = day[key];
            return (
              <td key={key} data-service={label}>
                {!ranges.length && <small>Chiuso</small>}
                {ranges.map((range, i) => {
                  const name = title + " " + label + " " + (i + 1);
                  const invalid =
                    range.from >= 0 &&
                    range.until >= 0 &&
                    (range.from >= range.until ||
                      ranges.some((other, j) => i !== j && range.from < other.until && other.from < range.until));
                  return (
                    <div key={i}>
                      <div className={styles.range}>
                        {(["from", "until"] as const).map((field) => (
                          <input
                            key={field}
                            aria-label={name + (field === "from" ? " dalle" : " alle")}
                            type="time"
                            required
                            value={time(range[field] === 1440 ? 0 : range[field])}
                            aria-invalid={invalid}
                            ref={(input) => {
                              input?.setCustomValidity(invalid ? "Verifica la durata e le sovrapposizioni." : "");
                            }}
                            onChange={(event) => {
                              const v = minutes(event.target.value);
                              update({
                                ...day,
                                [key]: ranges.map((r, j) =>
                                  i === j ? { ...r, [field]: field === "until" && v === 0 ? 1440 : v } : r,
                                ),
                              });
                            }}
                          />
                        ))}
                        <button
                          type="button"
                          aria-label={"Rimuovi " + name}
                          onClick={() => update({ ...day, [key]: ranges.filter((_, j) => i !== j) })}
                        >
                          ×
                        </button>
                      </div>
                      {invalid && <small role="alert">Verifica durata e sovrapposizioni.</small>}
                    </div>
                  );
                })}
                <button
                  type="button"
                  aria-label={"Aggiungi orario " + label + " " + title}
                  onClick={() => update({ ...day, [key]: [...ranges, { from: -1, until: -1 }] })}
                >
                  + Orario
                </button>
              </td>
            );
          })}
        </tr>
        {changes.map((entry, i) => {
          const edit = (patch: Partial<OvenChange>) =>
            setChanges(changes.map((v, j) => (j === i ? { ...v, ...patch } : v)));
          const invalid =
            entry.from >= 0 &&
            entry.until >= 0 &&
            (entry.until <= entry.from ||
              changes.some((other, j) => i !== j && entry.from < other.until && other.from < entry.until));
          return (
            <tr key={i}>
              <td colSpan={4}>
                <div className={styles.fields}>
                  <strong>{title} · Capacità della cucina</strong>
                  {(["from", "until"] as const).map((field) => (
                    <label key={field}>
                      {field === "from" ? "Dalle" : "Alle"}
                      <input
                        type="time"
                        required
                        value={time(entry[field] === 1440 ? 0 : entry[field])}
                        ref={(input) => {
                          input?.setCustomValidity(invalid ? "Verifica la durata e le sovrapposizioni." : "");
                        }}
                        onChange={(event) => {
                          const v = minutes(event.target.value);
                          edit({ [field]: field === "until" && v === 0 ? 1440 : v });
                        }}
                      />
                    </label>
                  ))}
                  <label>
                    Riserva per ordini esterni (%)
                    <input
                      type="number"
                      min={0}
                      max={100}
                      placeholder={String(cal.reserve)}
                      value={entry.reserve ?? ""}
                      onChange={(event) =>
                        edit({ reserve: event.target.value === "" ? undefined : Number(event.target.value) })
                      }
                    />
                  </label>
                  <button type="button" onClick={() => setChanges(changes.filter((_, j) => i !== j))}>
                    Rimuovi eccezione forno
                  </button>
                </div>
                {invalid && <small role="alert">Verifica durata e sovrapposizioni.</small>}
                {cal.ovens.map((oven, n) => {
                  const local = entry.ovens.find((o) => o.id === oven.id);
                  const others = entry.ovens.filter((o) => o.id !== oven.id);
                  return (
                    <div key={oven.id} className={styles.fields}>
                      <label>
                        <input
                          type="checkbox"
                          checked={!!local}
                          onChange={(e) =>
                            edit({ ovens: e.target.checked ? [...others, { ...oven, active: true }] : others })
                          }
                        />{" "}
                        Modifica forno {n + 1}
                      </label>
                      {local && (
                        <>
                          <label>
                            <input
                              type="checkbox"
                              checked={local.active}
                              onChange={(e) => edit({ ovens: [...others, { ...local, active: e.target.checked }] })}
                            />{" "}
                            Disponibile
                          </label>
                          {(["size", "cycle"] as const).map((field) => (
                            <label key={field}>
                              {field === "size" ? "Pizze per infornata" : "Durata infornata (min)"}
                              <input
                                type="number"
                                required
                                min={1}
                                max={field === "size" ? 1000 : 240}
                                value={local[field] || ""}
                                onChange={(e) =>
                                  edit({ ovens: [...others, { ...local, [field]: Number(e.target.value) }] })
                                }
                              />
                            </label>
                          ))}
                        </>
                      )}
                    </div>
                  );
                })}
              </td>
            </tr>
          );
        })}
      </Fragment>
    );
  }
  return (
    <div className={styles.calendar}>
      <p>Fuso orario {timeZone}. La cucina può aprire prima del servizio. Per terminare a mezzanotte indica 00:00.</p>
      {!schedule.services && <p>Completa orari e forni per ricevere nuovi ordini.</p>}
      {!!protectedDates.length && <p>Gli ordini già confermati mantengono gli orari concordati.</p>}
      <div className={styles.scroll}>
        <table>
          <thead>
            <tr>
              <th>Giorno</th>
              {channels.map(([key, label]) => (
                <th key={key}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cal.week.map((day, i) =>
              row(
                days[i]!,
                day,
                (next) => change({ week: cal.week.map((d, j) => (i === j ? next : d)) }),
                <button type="button" onClick={() => change({ week: days.map(() => structuredClone(day)) })}>
                  Applica a tutta la settimana
                </button>,
              ),
            )}
            {Object.entries(cal.exceptions)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([key, day]) =>
                row(
                  key,
                  day,
                  (next) => change({ exceptions: { ...cal.exceptions, [key]: next } }),
                  <button
                    type="button"
                    onClick={() => {
                      const exceptions = { ...cal.exceptions };
                      delete exceptions[key];
                      change({ exceptions });
                    }}
                  >
                    Rimuovi eccezione
                  </button>,
                ),
              )}
          </tbody>
        </table>
      </div>
      <div className={styles.fields}>
        <label>
          Eccezione per data
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <button
          type="button"
          disabled={!date || !!cal.exceptions[date]}
          onClick={() =>
            change({
              exceptions: {
                ...cal.exceptions,
                [date]: structuredClone(cal.week[(new Date(date + "T12:00Z").getUTCDay() + 6) % 7]!),
              },
            })
          }
        >
          Aggiungi eccezione
        </button>
      </div>
      <h3>Capacità della cucina</h3>
      <p>
        Ogni pizza occupa un posto. Per i panini vale la scelta pubblicata nel menu. Ritiro e consegna condividono i
        forni.
      </p>
      <div className={styles.fields}>
        {(
          [
            ["interval", "Durata fascia manuale (min)", 5, 180],
            ["deliveryLead", "Anticipo consegna (min)", 0, 180],
            ["reserve", "Riserva per ordini esterni (%)", 0, 100],
            ["age", "Tempo massimo dalla sfornata (min)", 1, 180],
          ] as const
        ).map(([key, label, min, max]) => (
          <label key={key}>
            {label}
            <input
              type="number"
              min={min}
              max={max}
              required={!!schedule.services}
              value={cal[key] || (min ? "" : 0)}
              onChange={(e) => change({ [key]: Number(e.target.value) })}
            />
          </label>
        ))}
      </div>
      {cal.ovens.map((oven, i) => (
        <div className={styles.fields} key={oven.id}>
          <b>Forno {i + 1}</b>
          {(["size", "cycle"] as const).map((field) => (
            <label key={field}>
              {field === "size" ? "Pizze per infornata" : "Durata infornata (min)"}
              <input
                type="number"
                min={1}
                required
                max={field === "size" ? 1000 : 240}
                value={oven[field] || ""}
                onChange={(e) =>
                  change({
                    ovens: cal.ovens.map((o) => (o.id === oven.id ? { ...o, [field]: Number(e.target.value) } : o)),
                  })
                }
              />
            </label>
          ))}
          <button type="button" onClick={() => change({ ovens: cal.ovens.filter((o) => o.id !== oven.id) })}>
            Rimuovi forno
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => change({ ovens: [...cal.ovens, { id: crypto.randomUUID(), size: 0, cycle: 0 }] })}
      >
        + Aggiungi forno
      </button>
    </div>
  );
}
