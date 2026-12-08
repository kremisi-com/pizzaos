"use client";

import { useEffect, useId, useReducer, useRef, useState } from "react";
import type { Coordinates } from "../rider-path";
import { parseOrdersCsv } from "./orders-csv";
import { RouteMap, type MapPoint, type MapTarget } from "./route-map";
import {
  coordinates, formatDistance, formatTime, initialSimulation, nextStopId, pointDraft, roundMinutes, scenarioTime,
  simulate, stateLabels, timeInput, timeWindow, validSlotDuration, type PointDraft, type SimulationSlot, type StopDraft, type StopState
} from "./simulation";
import { TimeslotPicker } from "./timeslot-picker";
import type { BenchmarkMethod, TimedBenchmarkRow, TimedRoute } from "./timed-route";
import styles from "./rider-path-tester.module.css";

const coordinateFields = [
  { axis: "latitude", label: "Latitudine", limit: 90 },
  { axis: "longitude", label: "Longitudine", limit: 180 }
] as const;
const parameterFields = [
  { key: "speed", label: "Velocità effettiva (km/h)", min: 0.1 },
  { key: "delivery", label: "Tempo per consegna (min)", min: 0 },
  { key: "pickup", label: "Tempo di ritiro (min)", min: 0 }
] as const;
const benchmarkLabels: Record<BenchmarkMethod, string> = {
  suggested: "Giro suggerito PizzaOS",
  arrival: "Ordine di arrivo",
  nearest: "Tappa più vicina",
  deadline: "Prima scadenza della fascia"
};

function CoordinateFields({ point, disabled = false, selected, onSelect, onChange }: {
  point: PointDraft;
  disabled?: boolean;
  selected: boolean;
  onSelect: () => void;
  onChange: (point: PointDraft) => void;
}) {
  const errorId = useId();
  const invalid = !disabled && !coordinates(point);
  return <>
    <div className={styles.coordinates}>
      {coordinateFields.map(({ axis, label, limit }) => (
        <label key={axis}>{label}
          <input type="number" step="any" min={-limit} max={limit} value={point[axis]} disabled={disabled}
            aria-invalid={invalid || undefined} aria-describedby={invalid ? errorId : undefined}
            onChange={event => onChange({ ...point, [axis]: event.target.value })} />
        </label>
      ))}
    </div>
    {!disabled && <button type="button" className={styles.place} aria-pressed={selected} onClick={onSelect}>
      Posiziona sulla mappa
    </button>}
    {invalid && <p className={styles.invalid} id={errorId}>Coordinate non valide</p>}
  </>;
}

function RouteList({ route, deadlines }: { route: TimedRoute; deadlines: Map<string, number> }) {
  if (!route.legs.length) return <p>Nessuna tappa nel giro.</p>;
  return <ol className={styles.sequence}>
    {route.legs.map(leg => {
      const id = leg.ids[0]!;
      const pickup = leg.kind === "pickup";
      const deadline = deadlines.get(id);
      return <li key={pickup ? "pizzeria" : id}>
        <div className={styles.leg}>
          <strong>{pickup ? "Pizzeria" : id}</strong>
          <span>{formatTime(leg.time)} · {formatDistance(leg.distanceKm)}</span>
        </div>
        <div className={styles.legNotes}>
          {pickup ? <span>Ritiro {leg.ids.join(", ")}</span> : <>
            {leg.waitMinutes > 0.000001 && <span>Attesa {roundMinutes(leg.waitMinutes)} min</span>}
            {leg.lateMinutes > 0
              ? <strong className={styles.invalid}>+{roundMinutes(leg.lateMinutes)} min di ritardo</strong>
              : deadline !== undefined && <span>Margine {Math.max(0, Math.floor(deadline - leg.time))} min</span>}
          </>}
        </div>
      </li>;
    })}
  </ol>;
}

function RouteBenchmark({ rows }: { rows: readonly TimedBenchmarkRow[] }) {
  const suggested = rows[0];
  if (!suggested) return null;
  const count = suggested.route.legs.filter(leg => leg.kind === "delivery").length;
  return <section className={styles.benchmark} aria-labelledby="rider-path-benchmark">
    <h3 id="rider-path-benchmark">Benchmark percorsi</h3>
    <table aria-labelledby="rider-path-benchmark">
      <caption>{count === 1 ? "1 consegna" : `${count} consegne`} del giro suggerito · stessi ritiri, distanze in linea d’aria.</caption>
      <thead><tr>
        <th scope="col">Metodo</th>
        <th scope="col">Distanza</th>
        <th scope="col">Ritardi</th>
      </tr></thead>
      <tbody>{rows.map(({ method, route, lateCount, lateMinutes }) => <tr key={method}>
        <th scope="row">{benchmarkLabels[method]}</th>
        <td>{formatDistance(route.distanceKm)}</td>
        <td>{lateCount} su {count}
          {lateCount > 0 && <small>{roundMinutes(lateMinutes)} min totali</small>}
        </td>
      </tr>)}</tbody>
    </table>
  </section>;
}

export function RiderPathTester({ slots, calendarMessage }: {
  slots: readonly SimulationSlot[] | null;
  calendarMessage?: string;
}) {
  const [{ scenario, comparison, events, notice }, dispatch] = useReducer(simulate, undefined, initialSimulation);
  const [target, setTarget] = useState<MapTarget | null>(null);
  const [slotEditor, setSlotEditor] = useState<{ kind: "map" | "card"; id: string } | null>(null);
  const [durationDraft, setDurationDraft] = useState<string | null>(null);
  const [mapVersion, setMapVersion] = useState(0);
  const [importFeedback, setImportFeedback] = useState<{ message: string; error?: boolean } | null>(null);
  const csvInput = useRef<HTMLInputElement>(null);
  const importRequest = useRef(0);
  useEffect(() => () => { importRequest.current++; }, []);
  const rider = coordinates(scenario.position);
  const pizzeria = coordinates(scenario.store);
  const origin = scenario.gps ? rider : pizzeria;
  const points: MapPoint[] = [];
  if (scenario.gps && rider) points.push({ target: { kind: "position" }, point: rider, label: "R" });
  if (pizzeria) points.push({ target: { kind: "store" }, point: pizzeria, label: "P" });
  const deadlines = new Map<string, number>();
  const pending = scenario.stops.some(stop => stop.state === "pending");
  for (const stop of scenario.stops) {
    const point = coordinates(stop.point);
    if (point && stop.state !== "completed") points.push({ target: { kind: "stop", id: stop.id }, point, label: stop.id });
    const window = timeWindow(stop, scenario.slotMinutes);
    if (window) deadlines.set(stop.id, window.ends);
  }
  const route = comparison?.suggested;
  const rejected = comparison?.rejected;
  const baseline = comparison?.baseline;
  const editingOnMap = slotEditor?.kind === "map" ? scenario.stops.find(stop => stop.id === slotEditor.id) : undefined;
  const editorPoint = editingOnMap ? coordinates(editingOnMap.point) : null;

  function isSelected(candidate: MapTarget): boolean {
    return target?.kind === candidate.kind && (candidate.kind !== "stop" || (target.kind === "stop" && target.id === candidate.id));
  }

  function selectPoint(candidate: MapTarget) {
    setSlotEditor(null);
    setTarget(isSelected(candidate) ? null : candidate);
  }

  function changePoint(selected: MapTarget, point: PointDraft) {
    if (selected.kind === "stop") dispatch({ type: "stop", id: selected.id, patch: { point } });
    else if (selected.kind === "position") dispatch({ type: "change", patch: { position: point }, message: "Posizione rider aggiornata." });
    else dispatch({ type: "change", patch: { store: point }, message: "Pizzeria aggiornata." });
  }

  function pointFields(kind: MapTarget, point: PointDraft, disabled = false) {
    return <CoordinateFields point={point} disabled={disabled} selected={isSelected(kind)}
      onSelect={() => selectPoint(kind)} onChange={value => changePoint(kind, value)} />;
  }

  function timeslotPicker(stop: StopDraft) {
    return <TimeslotPicker key={`${stop.id}:${scenario.slotMinutes}`} stop={stop} minutes={scenario.slotMinutes} now={scenario.now}
      onSelect={(first, last) => dispatch({ type: "select-slots", id: stop.id, first, last })} />;
  }

  async function importCsv(file: File) {
    const request = ++importRequest.current;
    setImportFeedback(null);
    try {
      const csv = await file.text().catch(() => { throw new Error("Impossibile leggere il file CSV."); });
      if (request !== importRequest.current) return;
      const orders = parseOrdersCsv(csv);
      dispatch({ type: "import-orders", orders });
      setTarget(null);
      setSlotEditor(null);
      setImportFeedback({ message: orders.length === 1 ? "Importato 1 ordine." : `Importati ${orders.length} ordini.` });
    } catch (error) {
      if (request === importRequest.current) {
        setImportFeedback({ message: error instanceof Error ? error.message : "Importazione CSV non riuscita.", error: true });
      }
    }
  }

  return <main className={styles.page}>
    <header className={styles.header}>
      <h1>Tester percorso rider</h1>
      <div className={styles.headerActions}>
        <input ref={csvInput} type="file" accept=".csv,text/csv" hidden aria-label="File CSV ordini"
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void importCsv(file);
          }} />
        <button type="button" className={styles.secondary} onClick={() => csvInput.current?.click()}>Importa CSV</button>
        <button type="button" className={styles.add} disabled={slots === null || Boolean(calendarMessage)}
          onClick={() => { if (slots) dispatch({ type: "add-simulated-order", slots }); }}>
          Aggiungi ordine simulato
        </button>
        <button type="button" className={styles.secondary} onClick={() => {
          importRequest.current++;
          setImportFeedback(null);
          dispatch({ type: "reset" });
          setTarget(null);
          setSlotEditor(null);
          setDurationDraft(null);
          setMapVersion(version => version + 1);
        }}>Ripristina esempio</button>
      </div>
    </header>
    {importFeedback && <p className={importFeedback.error ? styles.invalid : undefined} role={importFeedback.error ? "alert" : "status"}>
      {importFeedback.message}
    </p>}
    {(calendarMessage || notice) && <p className={styles.invalid} role="status">{calendarMessage || notice}</p>}
    <fieldset className={`${styles.panel} ${styles.parameters}`}>
      <legend>Parametri della simulazione</legend>
      <div className={`${styles.coordinates} ${styles.parameterFields}`}>
        <label>Ora simulata
          <input type="time" value={timeInput(scenario.now)} onChange={event => {
            const now = scenarioTime(scenario.now, event.target.value);
            if (now !== null) dispatch({ type: "change", patch: { now }, message: `Ora simulata impostata alle ${formatTime(now)}.` });
          }} />
        </label>
        {parameterFields.map(({ key, label, min }) => <label key={key}>{label}
          <input type="number" min={min} step="any" value={scenario[key]} onChange={event => {
            const value = event.target.value;
            dispatch({ type: "change", patch: { [key]: value }, message: `${label} · ${value || "—"}.` });
          }} />
        </label>)}
        <label>Durata timeslot (min)
          <input type="number" min={1} max={120} step={1} value={durationDraft ?? scenario.slotMinutes}
            aria-invalid={durationDraft !== null && !validSlotDuration(Number(durationDraft)) ? true : undefined}
            onChange={event => setDurationDraft(event.target.value)}
            onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
            onBlur={event => {
              const minutes = event.currentTarget.valueAsNumber;
              if (validSlotDuration(minutes)) dispatch({ type: "resize-slots", minutes });
              setDurationDraft(null);
            }} />
        </label>
      </div>
    </fieldset>
    <div className={styles.layout}>
      <div className={styles.editor}>
        <div className={styles.origins}>
          <fieldset className={styles.panel}>
            <legend>Posizione rider</legend>
            <label className={styles.toggle}>
              <input type="checkbox" checked={scenario.gps} onChange={event => {
                const gps = event.target.checked;
                if (target?.kind === "position") setTarget(null);
                dispatch({ type: "change", patch: { gps }, message: gps ? "GPS disponibile." : "GPS indisponibile. Partenza dalla pizzeria." });
              }} /> GPS disponibile
            </label>
            {pointFields({ kind: "position" }, scenario.position, !scenario.gps)}
          </fieldset>
          <fieldset className={styles.panel}>
            <legend>Pizzeria</legend>
            {pointFields({ kind: "store" }, scenario.store)}
          </fieldset>
        </div>
        {scenario.stops.map(stop => {
          const window = timeWindow(stop, scenario.slotMinutes);
          const showPicker = slotEditor?.kind === "card" && slotEditor.id === stop.id;
          return <fieldset className={styles.panel} key={stop.id}>
            <legend>{stop.id}</legend>
            {stop.receivedAt !== undefined && <p>Ricevuto alle {formatTime(stop.receivedAt)}</p>}
            {pointFields({ kind: "stop", id: stop.id }, stop.point)}
            <div className={styles.slotSummary}>
              <button type="button" className={styles.secondary} aria-expanded={showPicker} onClick={() => {
                setTarget(null);
                setSlotEditor(showPicker ? null : { kind: "card", id: stop.id });
              }}>Timeslot</button>
              <span className={window ? undefined : styles.slotMissing}>
                {window ? `${formatTime(window.starts)}–${formatTime(window.ends)}` : "Seleziona timeslot"}
              </span>
            </div>
            {showPicker && timeslotPicker(stop)}
            <div className={styles.stopActions}>
              <select aria-label="Stato" value={stop.state} onChange={event => {
                const state = event.target.value as StopState;
                if (state === "completed" && slotEditor?.kind === "map" && slotEditor.id === stop.id) setSlotEditor(null);
                dispatch({ type: "stop", id: stop.id, patch: { state } });
              }}>
                {Object.entries(stateLabels).map(([state, label]) => <option key={state} value={state}>{label}</option>)}
              </select>
              <button type="button" className={styles.secondary} onClick={() => {
                if (target?.kind === "stop" && target.id === stop.id) setTarget(null);
                if (slotEditor?.id === stop.id) setSlotEditor(null);
                dispatch({ type: "remove", id: stop.id });
              }}>Rimuovi tappa</button>
            </div>
          </fieldset>;
        })}
        <button type="button" className={styles.add} onClick={() => {
          setSlotEditor(null);
          setTarget({ kind: "stop", id: nextStopId(scenario.nextStop) });
          dispatch({ type: "add" });
        }}>Aggiungi tappa</button>
      </div>
      <div className={styles.preview}>
        <section className={styles.result} aria-labelledby="rider-path-sequence">
          <div className={styles.resultHeader}>
            <h2 id="rider-path-sequence">Sequenza</h2>
            <dl><dt>Distanza totale</dt><dd>{route?.legs.length ? formatDistance(route.distanceKm) : "—"}</dd></dl>
          </div>
          <RouteMap key={mapVersion} points={points} origin={origin} route={route} rejected={rejected} target={target}
            editor={editingOnMap && editorPoint && editingOnMap.state !== "completed"
              ? { id: editingOnMap.id, point: editorPoint, content: timeslotPicker(editingOnMap) } : undefined}
            onEditStop={id => setSlotEditor({ kind: "map", id })}
            onCloseEditor={id => setSlotEditor(current => current?.kind === "map" && current.id === id ? null : current)}
            onPoint={(selected: MapTarget, point: Coordinates) => {
              changePoint(selected, pointDraft(point));
              setTarget(null);
            }} />
          {comparison && comparison.conflicts.length > 0 && <div className={styles.conflict} role="alert">
            <strong>Conflitto di rientro</strong>
            <p>Il ritiro in tempo peggiorerebbe la consegna di ordini già a bordo.</p>
            <ul>{comparison.conflicts.map(item => <li key={item.id}>
              {item.id} · giro attuale {formatTime(item.baselineTime)}, con rientro {formatTime(item.proposedTime)} · fine fascia {formatTime(item.deadline)}
              {" · "}+{roundMinutes(item.proposedTime - Math.max(item.baselineTime, item.deadline))} min
            </li>)}</ul>
          </div>}
          {comparison && <RouteBenchmark rows={comparison.benchmark} />}
          {route ? <RouteList route={route} deadlines={deadlines} />
            : <p className={styles.invalid}>Verifica coordinate e parametri della simulazione.</p>}
          <button type="button" className={styles.add} disabled={!route?.legs.length}
            onClick={() => dispatch({ type: "next" })}>Esegui prossima tappa</button>
        </section>
        {pending && baseline && <section className={styles.result} aria-labelledby="rider-path-current">
          <div className={styles.resultHeader}>
            <h2 id="rider-path-current">Giro attuale</h2>
            <strong>{formatDistance(baseline.distanceKm)}</strong>
          </div>
          <RouteList route={baseline} deadlines={deadlines} />
          {route && route !== baseline && <p>Deviazione {formatDistance(route.distanceKm - baseline.distanceKm)} · {roundMinutes(route.finish - baseline.finish)} min</p>}
          {rejected && <details>
            <summary>Rientro scartato</summary>
            <RouteList route={rejected} deadlines={deadlines} />
          </details>}
        </section>}
        <section className={styles.result} aria-labelledby="rider-path-events">
          <h2 id="rider-path-events">Registro eventi</h2>
          <ol className={styles.events}>
            {[...events].sort((a, b) => a.time - b.time || a.id - b.id).map(event => (
              <li key={event.id}><time>{formatTime(event.time)}</time><span>{event.message}</span></li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  </main>;
}
