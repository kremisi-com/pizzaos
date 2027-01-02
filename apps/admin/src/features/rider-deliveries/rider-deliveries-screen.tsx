"use client";

import { collectionMethods } from "../collection-methods";

import { DELIVERY_VEHICLES, type DeliveryVehicle, type RiderDelivery, type RiderDeliveryApi, type RiderLoad, type RiderSession, type RiderTrackingApi } from "@pizzaos/domain";
import { useEffect, useId, useMemo, useRef, useState, type ReactElement } from "react";
import { useAdminToast } from "../notifications";
import { planOperationalRiderRoute, validCoordinates } from "../rider-path";
import { RiderAlerts } from "./rider-alerts";
import { useRiderPosition } from "./use-rider-position";
import { useDeliverySharing } from "./use-delivery-sharing";
import styles from "./rider-deliveries.module.css";

export interface RiderDeliveriesScreenProps {
  api: RiderDeliveryApi;
  trackingApi?: RiderTrackingApi;
  loginUrl: string;
  refreshVersion?: number;
  soundVersion?: number;
  onReading?: (active: boolean) => void;
  onSessionChanged?: (session: RiderSession) => void;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : "Operazione non riuscita. Riprova.";
}

const euros = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
const emptyDeliveries: RiderDelivery[] = [];
const vehicles: Record<DeliveryVehicle, string> = { car: "Auto", scooter: "Scooter", bike: "Bici" };

function sessionOwner(session: RiderSession | null): string | null {
  if (!session?.actor || !session.storeIds.length) return null;
  return JSON.stringify([session.actor.id, session.actor.email, [...session.storeIds].sort()]);
}

export function RiderDeliveriesScreen({ api, trackingApi, loginUrl, refreshVersion = 0, soundVersion = 0, onSessionChanged, onReading }: RiderDeliveriesScreenProps): ReactElement {
  const showToast = useAdminToast();
  const lastNotifiedError = useRef("");
  const [session, setSession] = useState<RiderSession | null>(null);
  const [snapshot, setSnapshot] = useState<{ owner: string; deliveries: RiderDelivery[]; loads: RiderLoad[]; soundVersion: number; manualRefresh: number } | null>(null);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const ownerRef = useRef<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [writing, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [refresh, setRefresh] = useState({ action: 0, manual: 0, timer: 0 });
  const [confirmed, setConfirmed] = useState(0);
  const busy = writing ?? (refresh.action === confirmed || !snapshot ? null : "refresh");
  const actionPending = useRef(false);

  const [vehicle, setVehicle] = useState<DeliveryVehicle>("car");
  const vehicleId = useId();

  const current = snapshot?.owner === sessionOwner(session) ? snapshot : null;
  const deliveries = current?.deliveries ?? emptyDeliveries;
  const sharing = useDeliverySharing(trackingApi, sessionOwner(session), `${refreshVersion}:${refresh.manual}`,
    deliveries.filter(delivery => !delivery.issue).map(delivery => delivery.orderId));
  const routeKey = useMemo(() => {
    if (!current || deliveries.filter(stop => stop.status === "ready" && !stop.issue && validCoordinates(stop.address)).length < 2) return null;
    return JSON.stringify([current.owner, current.manualRefresh, deliveries.map(stop => [
      stop.orderId, stop.storeId, stop.status, Boolean(stop.issue),
      stop.address.latitude, stop.address.longitude,
      stop.storeLocation?.latitude, stop.storeLocation?.longitude, stop.slotStartsAt, stop.slotEndsAt
    ])]);
  }, [current, deliveries]);
  const gps = useRiderPosition(routeKey);
  const position = gps?.position ?? null;
  const route = useMemo(() => planOperationalRiderRoute(deliveries, position, Date.now()), [deliveries, position]);

  useEffect(() => {
    let active = true;

    async function load(): Promise<void> {
      try {
        const currentSession = await api.session();
        if (!active) return;
        setSession(currentSession);
        onSessionChanged?.(currentSession);
        const owner = sessionOwner(currentSession);
        if (ownerRef.current !== owner) {
          ownerRef.current = owner;
          setExcluded(new Set());
        }
        setSnapshot(previous => previous?.owner === owner ? previous : null);
        if (!owner) {
          setError(null);
          setLoaded(true);
          return;
        }
        const [currentDeliveries, loads] = await Promise.all([
          api.deliveries(), Promise.all(currentSession.storeIds.map(storeId => api.load(storeId)))
        ]);
        if (!active) return;
        const ready = new Set(loads.flatMap(load => load.orderIds));
        setExcluded(previous => new Set([...previous].filter(id => ready.has(id))));
        setConfirmed(refresh.action);
        setSnapshot({ owner, loads, soundVersion, deliveries: currentDeliveries, manualRefresh: refresh.manual });
        setError(null);
        setLoaded(true);
      } catch (cause) {
        if (active) {
          setSnapshot(null);
          setError(message(cause));
          if (lastNotifiedError.current !== message(cause)) showToast(message(cause), "error");
          lastNotifiedError.current = message(cause);
          setLoaded(true);
        }
      }
    }

    onReading?.(true);
    void load().finally(() => { if (active) onReading?.(false); });
    return () => {
      active = false;
      onReading?.(false);
    };
  }, [api, refreshVersion, refresh, showToast, onSessionChanged, onReading, soundVersion]);

  const waiting = current?.loads.some(load => load.wait);
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => setRefresh(value => ({ ...value, timer: value.timer + 1 })), 30_000);
    return () => window.clearTimeout(timer);
  }, [waiting, current]);

  async function perform(orderId: string, action: () => Promise<void>): Promise<void> {
    if (actionPending.current || busy !== null) return;
    actionPending.current = true;
    setBusy(orderId);
    setError(null);
    lastNotifiedError.current = "";
    try {
      await action();
    } catch (cause) {
      setError(message(cause));
      showToast(message(cause), "error");
    } finally {
      setRefresh(value => ({ ...value, action: value.action + 1 }));
      actionPending.current = false;
      setBusy(null);
    }
  }

  async function start(load: RiderLoad, orderIds: string[]) {
    await api.startLoad(load.storeId, { orderIds, expectedVersion: load.version, requestId: crypto.randomUUID() });
    if (ownerRef.current === current?.owner) void sharing.change({ orderId: orderIds[0], vehicle }, true);
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1>Le mie consegne</h1>
          <p>Le consegne assegnate a te dal ristorante.</p>
        </div>
        <button className={`${styles.button} ${styles.secondary}`} type="button" disabled={busy !== null}
          onClick={() => { setRefresh(value => ({ ...value, manual: value.manual + 1 })); }}>Aggiorna</button>
      </header>

      {!loaded && <p role="status">Caricamento delle consegne…</p>}
      {loaded && !session?.actor && !error && (
        <section className={styles.card}>
          <h2>Accesso rider</h2>
          <p>Accedi con l&apos;email abilitata dal ristorante.</p>
          <a className={styles.button} href={loginUrl}>Accedi</a>
        </section>
      )}
      {loaded && session?.actor && session.storeIds.length === 0 && (
        <p className={styles.notice}>Il tuo account non è abilitato come rider. Contatta il ristorante.</p>
      )}
      {loaded && session?.actor && session.storeIds.length > 0 && !error && deliveries.length === 0 && (
        <p>Nessuna consegna assegnata in questo momento.</p>
      )}
      {gps && !gps.position && <p className={styles.notice} role="status">Posizione non disponibile. Percorso calcolato dalla sede.</p>}
      {trackingApi && deliveries.some(delivery => !delivery.issue) && (
        <div className={styles.vehicle}>
          <label htmlFor={vehicleId}>Mezzo</label>
          <select id={vehicleId} value={vehicle} disabled={busy !== null || sharing.changing}
            onChange={event => {
              const next = DELIVERY_VEHICLES.find(mode => mode === event.target.value);
              if (next) setVehicle(next);
            }}>
            {DELIVERY_VEHICLES.map(mode => <option key={mode} value={mode}>{vehicles[mode]}</option>)}
          </select>
        </div>
      )}
      {sharing.error && <p role="status">{sharing.error}</p>}

      {current && api.push && <RiderAlerts key={current.owner} api={api.push} loads={current.loads} soundVersion={current.soundVersion} />}
      {current?.loads.map(load => {
        const ready = route.deliveries.filter(item => item.storeId === load.storeId && item.status === "ready" && !item.issue);
        const selected = ready.filter(item => !excluded.has(item.orderId)).map(item => item.orderId);
        const consistent = ready.length === load.orderIds.length && ready.every(item => load.orderIds.includes(item.orderId));
        const change = (action: "available" | "unavailable" | "return") => perform(load.riderId, () =>
          api.availability(load.storeId, { riderId: load.riderId, change: action,
            expectedVersion: load.availabilityVersion, expectedTrip: load.returningFrom }));
        return <section className={styles.card} key={load.riderId}>
          {current.loads.length > 1 && <h2>{load.storeName}</h2>}
          <div className={styles.actions}>
            <span className={styles.status}>{load.unavailable ? "Indisponibile" : load.underway ? "In consegna" : load.returningFrom ? "In rientro" : "Disponibile"}</span>
            <button type="button" className={styles.button} disabled={busy !== null}
              onClick={() => void change(load.unavailable ? "available" : "unavailable")}>{load.unavailable ? "Disponibile" : "Indisponibile"}</button>
            {load.returningFrom && !load.underway && <button className={styles.button} type="button" disabled={busy !== null}
              onClick={() => void change("return")}>Conferma rientro</button>}
          </div>
          {ready.length > 0 && <fieldset className={styles.load} disabled={busy !== null || !consistent || load.unavailable || !!load.returningFrom || load.underway}>
            <legend>Ordini da caricare</legend>
            {ready.map(item => <label className={styles.stop} key={item.orderId}>
              <input type="checkbox" checked={!excluded.has(item.orderId)} onChange={event => {
                const next = new Set(excluded);
                if (event.target.checked) next.delete(item.orderId);
                else next.add(item.orderId);
                setExcluded(next);
              }} />{item.orderId} · {item.address.text}
            </label>)}
            {consistent && !load.unavailable && !load.returningFrom && !load.underway && <p>{load.wait ? "Attendi" : "Puoi partire"}</p>}
            <button className={styles.button} type="button" disabled={!selected.length}
              onClick={() => void perform(load.riderId, () => start(load, selected))}>Avvia consegna</button>
          </fieldset>}
        </section>;
      })}
      <div className={styles.list}>
        {route.deliveries.map(delivery => (
          <article className={styles.card} key={delivery.orderId} aria-labelledby={`delivery-${delivery.orderId}`}>
            <h2 id={`delivery-${delivery.orderId}`}>{delivery.storeName} · {delivery.orderId}</h2>
            <span className={styles.status}>{delivery.status === "ready" ? "Pronta per partire" : "In consegna"}</span>
            <address>{delivery.address.text}</address>
            {(delivery.contact.name || delivery.contact.phone) && <p>{delivery.contact.name}
              {delivery.contact.name && delivery.contact.phone && " · "}
              {delivery.contact.phone && <a href={`tel:${delivery.contact.phone}`}>{delivery.contact.phone}</a>}
            </p>}
            {delivery.notes && <p>{delivery.notes}</p>}
            <ul>{delivery.items.map((item, index) => <li key={`${item.name}-${index}`}>{item.quantity} × {item.name}</li>)}</ul>
            <p className={styles.cash}>{delivery.collectionRevision !== undefined
              ? `Da incassare: ${euros.format(delivery.cashDueCents / 100)}`
              : delivery.cashDueCents > 0
              ? `Contanti da riscuotere: ${euros.format(delivery.cashDueCents / 100)}`
              : "Nessun contante da riscuotere"}</p>

            {delivery.issue ? (
              <div className={styles.notice}>
                <strong>Problema segnalato</strong>
                <p>{delivery.issue.note}</p>
                <span>In attesa dell&apos;intervento del ristorante.</span>
              </div>
            ) : (
              <>
                <div className={styles.actions}>
                  {delivery.status === "out_for_delivery" && ( delivery.collectionRevision !== undefined ? (
                    collectionMethods(delivery.cashOnly).map(method => <button key={method} type="button" className={styles.button}
                      disabled={busy !== null} onClick={() => {
                        const expectedRevision = delivery.collectionRevision;
                        if (expectedRevision !== undefined) void perform(delivery.orderId, () => api.complete(delivery.orderId, { method, expectedRevision }));
                      }}>Completa consegna · {method === "cash" ? "Contanti" : "Pagamento elettronico esterno"}</button>)
                  ) : (
                    <button type="button" className={styles.button} disabled={busy !== null}
                      onClick={() => { void perform(delivery.orderId, () => api.complete(delivery.orderId)); }}>Completa consegna</button>
                  ))}
                </div>
                {trackingApi && sharing.confirmed && delivery.status === "out_for_delivery" && (
                  <div className={styles.actions}>
                    {sharing.confirmed.active?.orderId === delivery.orderId && <>
                      <p role="status">{sharing.publishedOrder !== delivery.orderId ? "Tappa attiva"
                        : sharing.status === "sharing" ? "Posizione condivisa"
                          : sharing.status === "waiting" ? "In attesa della posizione" : "Posizione non disponibile"}</p>
                      <button className={`${styles.button} ${styles.secondary}`} type="button" disabled={busy !== null || sharing.changing}
                        onClick={() => void sharing.change({ orderId: null })}>Interrompi condivisione</button>
                    </>}
                    {(sharing.publishedOrder !== delivery.orderId || sharing.status === "unavailable") && (
                      <button className={`${styles.button} ${styles.secondary}`} type="button" disabled={busy !== null || sharing.changing}
                        onClick={() => void sharing.change({ orderId: delivery.orderId, vehicle })}>
                        {sharing.confirmed.active?.orderId === delivery.orderId ? "Riprendi condivisione" : "Seleziona tappa"}
                      </button>
                    )}
                  </div>
                )}
                {delivery.status === "out_for_delivery" && (
                  <form className={styles.form} onSubmit={event => {
                    event.preventDefault();
                    const note = (notes[delivery.orderId] ?? "").trim();
                    if (!note) { showToast("Descrivi il problema prima di inviare.", "error"); return; }
                    void perform(delivery.orderId, async () => {
                      await api.reportFailure(delivery.orderId, note);
                      setNotes(current => ({ ...current, [delivery.orderId]: "" }));
                    });
                  }}>
                    <label htmlFor={`issue-${delivery.orderId}`}>Descrivi il problema</label>
                    <textarea id={`issue-${delivery.orderId}`} required maxLength={2000} disabled={busy !== null}
                      value={notes[delivery.orderId] ?? ""}
                      onChange={event => { setNotes(current => ({ ...current, [delivery.orderId]: event.target.value })); }} />
                    <button className={`${styles.button} ${styles.secondary}`} type="submit" disabled={busy !== null}>Segnala problema</button>
                  </form>
                )}
              </>
            )}
          </article>
        ))}
      </div>
    </main>
  );
}
