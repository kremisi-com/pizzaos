"use client";

import { useEffect, useRef, useState } from "react";
import type { LayerGroup, LeafletMouseEvent } from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Coordinates } from "../rider-path";
import { bustoCenter } from "./simulation";
import type { TimedRoute } from "./timed-route";
import styles from "./rider-path-tester.module.css";

export type MapTarget = { kind: "position" | "store" } | { kind: "stop"; id: string };
export interface MapPoint { target: MapTarget; point: Coordinates; label: string }

interface Layers { leaflet: typeof import("leaflet"); group: LayerGroup }
const tiles = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

function latLng(point: Coordinates): [number, number] {
  return [point.latitude, point.longitude];
}

export function RouteMap({ points, origin, route, rejected, target, onPoint }: {
  points: MapPoint[];
  origin: Coordinates | null;
  route?: TimedRoute;
  rejected?: TimedRoute | null;
  target: MapTarget | null;
  onPoint: (target: MapTarget, point: Coordinates) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const interaction = useRef({ target, onPoint });
  const [layers, setLayers] = useState<Layers | null>(null);

  useEffect(() => { interaction.current = { target, onPoint }; }, [target, onPoint]);

  useEffect(() => {
    let active = true;
    let dispose: (() => void) | undefined;
    void import("leaflet").then(leaflet => {
      if (!active || !container.current) return;
      const instance = leaflet.map(container.current, { zoomControl: false, scrollWheelZoom: false })
        .setView(latLng(bustoCenter), 14);
      instance.attributionControl.setPrefix(false);
      leaflet.control.zoom({ zoomInTitle: "Ingrandisci", zoomOutTitle: "Riduci" }).addTo(instance);
      leaflet.tileLayer(tiles, { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(instance);
      const group = leaflet.layerGroup().addTo(instance);
      instance.on("click", (event: LeafletMouseEvent) => {
        const { target: selected, onPoint: place } = interaction.current;
        if (selected) place(selected, { latitude: event.latlng.lat, longitude: event.latlng.lng });
      });
      dispose = () => instance.remove();
      setLayers({ leaflet, group });
    });
    return () => { active = false; dispose?.(); };
  }, []);

  useEffect(() => {
    if (!layers) return;
    const { leaflet, group } = layers;
    group.clearLayers();
    if (origin && rejected?.legs.length) {
      leaflet.polyline([latLng(origin), ...rejected.legs.map(leg => latLng(leg.point))],
        { color: "#b32827", opacity: 0.7, weight: 3, dashArray: "5 7", interactive: false }).addTo(group);
    }
    if (origin && route?.legs.length) {
      leaflet.polyline([latLng(origin), ...route.legs.map(leg => latLng(leg.point))],
        { color: "#a83b1c", weight: 4, interactive: false }).addTo(group);
    }
    for (const point of points) {
      const markerText = document.createElement("span");
      markerText.className = point.target.kind === "stop" ? styles.customerMarker! : styles.originMarker!;
      markerText.textContent = point.label;
      const icon = leaflet.divIcon({ html: markerText, className: styles.marker!, iconSize: [27, 27], iconAnchor: [13, 13] });
      const marker = leaflet.marker(latLng(point.point), { icon, draggable: true, bubblingMouseEvents: true,
        title: point.label, alt: point.label }).addTo(group);
      marker.on("dragend", () => {
        const moved = marker.getLatLng();
        interaction.current.onPoint(point.target, { latitude: moved.lat, longitude: moved.lng });
      });
    }
  }, [layers, points, origin, route, rejected]);

  return <div ref={container} className={`${styles.plot}${target ? ` ${styles.placing}` : ""}`}
    role="region" aria-label="Mappa di Busto Arsizio" />;
}
