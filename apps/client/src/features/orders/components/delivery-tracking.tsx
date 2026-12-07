"use client";

import type { CustomerDeliveryTracking, CustomerDeliveryTrackingApi, DeliveryVehicle } from "@pizzaos/domain";
import { useEffect, useRef, useState } from "react";
import { createGoogleDeliveryMap, type GoogleDeliveryMap } from "./google-delivery-map";
import { RIDER_SIMULATION_LABEL } from "../rider-simulation";
import styles from "./delivery-tracking.module.css";

type Point = { latitude: number; longitude: number };
type Position = NonNullable<CustomerDeliveryTracking["position"]>;
type Estimate = { arrival: number; warnings: readonly string[] };
type MapPosition = Point & Pick<Position, "vehicle">;
const validPoint = ({ latitude, longitude }: Point) => Number.isFinite(latitude) && Math.abs(latitude) <= 90
  && Number.isFinite(longitude) && Math.abs(longitude) <= 180;

function DeliveryMap({ position, destination }: { position: MapPosition; destination: Point }) {
  const container = useRef<HTMLDivElement>(null);
  const destinationLat = destination.latitude;
  const destinationLng = destination.longitude;
  const firstPosition = useRef(position);
  const [map, setMap] = useState<GoogleDeliveryMap | null>(null);
  const [mapUnavailable, setMapUnavailable] = useState(false);
  const [estimate, setEstimate] = useState<Estimate | null>();
  const routeRequest = useRef<{ map: GoogleDeliveryMap; sentAt: number; vehicle: DeliveryVehicle; pending: boolean } | null>(null);
  const latestVehicle = useRef(position.vehicle);

  useEffect(() => {
    if (!container.current) return;
    const lifetime = new AbortController();
    let instance: GoogleDeliveryMap | undefined;
    void createGoogleDeliveryMap(container.current, { latitude: destinationLat, longitude: destinationLng }, firstPosition.current, lifetime.signal)
      .then(result => {
        if (lifetime.signal.aborted) { result.dispose(); return; }
        instance = result;
        setMap(result);
      }).catch(() => { if (!lifetime.signal.aborted) setMapUnavailable(true); });
    return () => {
      lifetime.abort();
      routeRequest.current = null;
      instance?.dispose();
    };
  }, [destinationLat, destinationLng]);

  useEffect(() => {
    if (!map) return;
    map.move(position);
    if (latestVehicle.current !== position.vehicle) {
      latestVehicle.current = position.vehicle;
      map.draw();
      setEstimate(undefined);
    }
    const previous = routeRequest.current;
    const sentAt = performance.now();
    if (previous?.map === map && (previous.pending || sentAt - previous.sentAt < 30_000)) return;
    const request = { map, sentAt, vehicle: position.vehicle, pending: true };
    routeRequest.current = request;
    const isCurrent = () => routeRequest.current === request && latestVehicle.current === request.vehicle;
    void map.route(position, position.vehicle).then(route => {
      if (!isCurrent()) return;
      map.draw(route);
      const duration = route?.durationMillis;
      setEstimate(typeof duration === "number" && Number.isFinite(duration) && duration >= 0 ? {
        arrival: Date.now() + duration, warnings: route?.warnings ?? [],
      } : null);
    }).catch(() => {
      if (!isCurrent()) return;
      map.draw();
      setEstimate(null);
    }).finally(() => { request.pending = false; });
  }, [map, position]);

  return <>
    {mapUnavailable && <p role="status">Mappa temporaneamente non disponibile.</p>}
    <div ref={container} className={styles.map} hidden={mapUnavailable} role="region" aria-label="Mappa della consegna" />
    {map && (estimate ? <>
      <p className={styles.estimate}>Arrivo stimato tra {Math.max(1, Math.ceil((estimate.arrival - Date.now()) / 60_000))} min</p>
      {position.vehicle === "bike" && <p>I percorsi in bici sono in beta e possono omettere piste ciclabili o altri passaggi.</p>}
      {estimate.warnings.map((warning, index) => <p key={index}>{warning}</p>)}
    </> : <p>{estimate === undefined ? "Calcolo del percorso…" : "Stima di arrivo non disponibile."}</p>)}
  </>;
}

function SimulatedTrip({ origin, destination }: { origin: Point; destination: Point }) {
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const started = performance.now();
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      const next = Math.min(1, (performance.now() - started) / 120_000);
      setProgress(next);
      if (next === 1) window.clearInterval(timer);
    }, 2_000);
    return () => window.clearInterval(timer);
  }, []);
  const position = {
    latitude: origin.latitude + (destination.latitude - origin.latitude) * progress,
    longitude: origin.longitude + (destination.longitude - origin.longitude) * progress,
    vehicle: "car" as const,
  };
  return <DeliveryMap position={position} destination={destination} />;
}

export function SimulatedDeliveryTracking({ origin, destination }: { origin?: Point; destination: Point }) {
  return <section className={styles.tracking} aria-label="Posizione del rider" data-clarity-mask="true">
    <p>{RIDER_SIMULATION_LABEL}</p>
    {origin && validPoint(origin) && validPoint(destination)
      ? <SimulatedTrip key={`${origin.latitude}:${origin.longitude}:${destination.latitude}:${destination.longitude}`}
        origin={origin} destination={destination} />
      : <p role="status">Posizione del rider al momento non disponibile.</p>}
  </section>;
}

export function DeliveryTracking({ api, orderId, destination, refreshVersion }: {
  api: CustomerDeliveryTrackingApi; orderId: string; destination: Point; refreshVersion: number;
}) {
  const [position, setPosition] = useState<Position | null>(null);
  const visible = useRef(true);
  const expiry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(expiry.current), []);
  useEffect(() => {
    let active = true;
    let pending: AbortController | undefined;
    function clear() {
      clearTimeout(expiry.current);
      setPosition(null);
    }
    function hide() {
      visible.current = false;
      pending?.abort();
      clear();
    }
    function sync() {
      if (document.visibilityState !== "visible") { hide(); return; }
      visible.current = true;
      pending?.abort();
      const request = new AbortController();
      pending = request;
      const sentAt = performance.now();
      const usable = () => active && visible.current && !request.signal.aborted;
      void api.read(orderId, request.signal).then(result => {
        if (!usable()) return;
        const point = result.position;
        const remaining = (point?.remainingMs ?? 0) - (performance.now() - sentAt);
        if (!point || !validPoint(point) || !Number.isFinite(remaining) || remaining <= 0) { clear(); return; }
        clearTimeout(expiry.current);
        setPosition(point);
        expiry.current = setTimeout(clear, remaining);
      }).catch(() => { if (usable()) clear(); });
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("pageshow", sync);
    window.addEventListener("pagehide", hide);
    return () => {
      active = false;
      pending?.abort();
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("pageshow", sync);
      window.removeEventListener("pagehide", hide);
    };
  }, [api, orderId, refreshVersion]);

  return <section className={styles.tracking} aria-label="Posizione del rider" data-clarity-mask="true">
    {position && validPoint(destination)
      ? <DeliveryMap key={`${destination.latitude}:${destination.longitude}`} position={position} destination={destination} />
      : <p role="status">Posizione del rider al momento non disponibile.</p>}
  </section>;
}
