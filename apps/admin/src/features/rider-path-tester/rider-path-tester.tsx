"use client";

import { useId, useMemo, useState } from "react";
import { planRiderRoute, validCoordinates, type Coordinates, type RouteStop } from "../rider-path";
import { RoutePlot } from "./route-plot";
import styles from "./rider-path-tester.module.css";

type PointDraft = Record<keyof Coordinates, string>;
type StopState = "ready" | "out_for_delivery" | "issue";

interface StopDraft {
  id: string;
  point: PointDraft;
  state: StopState;
}

const stateLabels: Record<StopState, string> = {
  ready: "Pronta per partire",
  out_for_delivery: "In consegna",
  issue: "Problema segnalato"
};
const km = new Intl.NumberFormat("it-IT", { style: "unit", unit: "kilometer", maximumFractionDigits: 2 });
const coordinateFields = [
  { axis: "latitude", label: "Latitudine", limit: 90 },
  { axis: "longitude", label: "Longitudine", limit: 180 }
] as const;

const example: { position: PointDraft; store: PointDraft; gps: boolean; nextStop: number; stops: StopDraft[] } = {
  position: { latitude: "41.9", longitude: "12.5" },
  store: { latitude: "41.9", longitude: "12.504" },
  gps: true,
  nextStop: 2,
  stops: [
    { id: "A", point: { latitude: "41.9", longitude: "12.499" }, state: "ready" },
    { id: "B", point: { latitude: "41.9", longitude: "12.503" }, state: "ready" }
  ]
};

function coordinates(point: PointDraft): Coordinates | null {
  const value = { latitude: Number(point.latitude), longitude: Number(point.longitude) };
  return point.latitude !== "" && point.longitude !== "" && validCoordinates(value) ? value : null;
}

function stopId(index: number): string {
  const letter = String.fromCharCode(65 + index % 26);
  return index < 26 ? letter : `${letter}${Math.floor(index / 26)}`;
}

function CoordinateFields({ point, disabled = false, onChange }: {
  point: PointDraft;
  disabled?: boolean;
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
    {invalid && <p className={styles.invalid} id={errorId}>Coordinate non valide</p>}
  </>;
}

export function RiderPathTester() {
  const [draft, setDraft] = useState(example);
  const route = useMemo(() => {
    const storeLocation = coordinates(draft.store);
    const stops = draft.stops.map(({ id, point, state }): RouteStop => ({
      orderId: id,
      storeId: "tester",
      status: state === "ready" ? "ready" : "out_for_delivery",
      issue: state === "issue" ? true : null,
      address: coordinates(point),
      storeLocation
    }));
    return planRiderRoute(stops, draft.gps ? coordinates(draft.position) : null);
  }, [draft]);
  const legs = new Map(route.paths.flatMap(path => path.legs.map(leg => [leg.orderId, leg.distanceKm] as const)));

  function updateStop(id: string, change: Partial<Pick<StopDraft, "point" | "state">>) {
    setDraft(current => ({ ...current, stops: current.stops.map(stop => stop.id === id ? { ...stop, ...change } : stop) }));
  }

  function addStop() {
    setDraft(current => ({
      ...current,
      stops: [...current.stops, { id: stopId(current.nextStop), point: { latitude: "", longitude: "" }, state: "ready" }],
      nextStop: current.nextStop + 1
    }));
  }

  return <main className={styles.page}>
    <header className={styles.header}>
      <h1>Tester percorso rider</h1>
      <button type="button" className={styles.secondary} onClick={() => setDraft(example)}>Ripristina esempio</button>
    </header>
    <div className={styles.layout}>
      <div className={styles.editor}>
        <div className={styles.origins}>
          <fieldset className={styles.panel}>
            <legend>Posizione rider</legend>
            <label className={styles.toggle}>
              <input type="checkbox" checked={draft.gps} onChange={event => {
                const gps = event.target.checked;
                setDraft(current => ({ ...current, gps }));
              }} /> GPS disponibile
            </label>
            <CoordinateFields point={draft.position} disabled={!draft.gps}
              onChange={position => setDraft(current => ({ ...current, position }))} />
          </fieldset>
          <fieldset className={styles.panel}>
            <legend>Pizzeria</legend>
            <CoordinateFields point={draft.store} onChange={store => setDraft(current => ({ ...current, store }))} />
          </fieldset>
        </div>
        {draft.stops.map(stop => <fieldset className={styles.panel} key={stop.id}>
          <legend>{stop.id}</legend>
          <CoordinateFields point={stop.point} onChange={point => updateStop(stop.id, { point })} />
          <div className={styles.stopActions}>
            <select aria-label="Stato" value={stop.state} onChange={event => updateStop(stop.id, { state: event.target.value as StopState })}>
              {Object.entries(stateLabels).map(([state, label]) => <option key={state} value={state}>{label}</option>)}
            </select>
            <button type="button" className={styles.secondary}
              onClick={() => setDraft(current => ({ ...current, stops: current.stops.filter(item => item.id !== stop.id) }))}>
              Rimuovi tappa
            </button>
          </div>
        </fieldset>)}
        <button type="button" className={styles.add} onClick={addStop}>Aggiungi tappa</button>
      </div>
      <section className={styles.result} aria-labelledby="rider-path-sequence">
        <div className={styles.resultHeader}>
          <h2 id="rider-path-sequence">Sequenza</h2>
          <dl><dt>Distanza totale</dt><dd>{legs.size > 0 ? km.format(route.totalDistanceKm) : "—"}</dd></dl>
        </div>
        <RoutePlot path={route.paths[0]} />
        <ol className={styles.sequence}>
          {route.deliveries.map(stop => {
            const distance = legs.get(stop.orderId);
            return <li key={stop.orderId}><strong>{stop.orderId}</strong><span>{distance === undefined ? "—" : km.format(distance)}</span></li>;
          })}
        </ol>
      </section>
    </div>
  </main>;
}
