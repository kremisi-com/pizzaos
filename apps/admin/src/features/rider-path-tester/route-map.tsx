"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { LayerGroup, LeafletMouseEvent, Map as LeafletMap } from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Coordinates } from "../rider-path";
import { bustoCenter } from "./simulation";
import type { TimedRoute } from "./timed-route";
import styles from "./rider-path-tester.module.css";

export type MapTarget = { kind: "position" | "store" } | { kind: "stop"; id: string };
export interface MapPoint { target: MapTarget; point: Coordinates; label: string }

interface Layers { leaflet: typeof import("leaflet"); map: LeafletMap; group: LayerGroup }
const tiles = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

function latLng(point: Coordinates): [number, number] {
  return [point.latitude, point.longitude];
}

export function RouteMap({ points, origin, route, rejected, target, editor, onPoint, onEditStop, onCloseEditor }: {
  points: MapPoint[];
  origin: Coordinates | null;
  route?: TimedRoute;
  rejected?: TimedRoute | null;
  target: MapTarget | null;
  editor?: { id: string; point: Coordinates; content: ReactNode };
  onPoint: (target: MapTarget, point: Coordinates) => void;
  onEditStop: (id: string) => void;
  onCloseEditor: (id: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const editorId = editor?.id;
  const editorLatitude = editor?.point.latitude;
  const editorLongitude = editor?.point.longitude;
  const interaction = useRef({ target, onPoint, onEditStop, onCloseEditor, editorId });
  const [layers, setLayers] = useState<Layers | null>(null);
  const [popup, setPopup] = useState<{ id: string; host: HTMLElement } | null>(null);

  useEffect(() => {
    interaction.current = { target, onPoint, onEditStop, onCloseEditor, editorId };
  }, [target, onPoint, onEditStop, onCloseEditor, editorId]);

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
        const { target: selected, onPoint: place, editorId: opened, onCloseEditor: close } = interaction.current;
        if (selected) place(selected, { latitude: event.latlng.lat, longitude: event.latlng.lng });
        else if (opened) close(opened);
      });
      const resize = new ResizeObserver(() => instance.invalidateSize({ pan: false, debounceMoveend: true }));
      resize.observe(container.current);
      dispose = () => {
        resize.disconnect();
        instance.remove();
      };
      setLayers({ leaflet, map: instance, group });
    });
    return () => { active = false; dispose?.(); };
  }, []);

  useEffect(() => {
    if (!layers || editorId === undefined || editorLatitude === undefined || editorLongitude === undefined) return;
    const host = document.createElement("div");
    host.tabIndex = -1;
    const { leaflet, map } = layers;
    leaflet.DomEvent.disableScrollPropagation(host);
    const panel = leaflet.popup({ maxWidth: 250, minWidth: 200, offset: [0, -12], closeOnClick: false })
      .setLatLng([editorLatitude, editorLongitude]).setContent(host).openOn(map);
    panel.getElement()?.querySelector(".leaflet-popup-close-button")?.setAttribute("aria-label", "Chiudi timeslot");
    const close = () => interaction.current.onCloseEditor(editorId);
    panel.on("remove", close);
    const resize = new ResizeObserver(() => panel.update());
    resize.observe(host);
    setPopup({ id: editorId, host });
    const focus = window.requestAnimationFrame(() => { host.focus({ preventScroll: true }); });
    return () => {
      window.cancelAnimationFrame(focus);
      resize.disconnect();
      panel.off("remove", close);
      panel.remove();
      setPopup(current => current?.host === host ? null : current);
    };
  }, [layers, editorId, editorLatitude, editorLongitude]);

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
      const marker = leaflet.marker(latLng(point.point), { icon, draggable: true,
        title: point.label, alt: point.label }).addTo(group);
      marker.on("click", (event: LeafletMouseEvent) => {
        const { target: selected, onPoint: place, onEditStop: edit } = interaction.current;
        if (selected) place(selected, { latitude: event.latlng.lat, longitude: event.latlng.lng });
        else if (point.target.kind === "stop") edit(point.target.id);
      });
      marker.on("dragend", () => {
        const moved = marker.getLatLng();
        interaction.current.onPoint(point.target, { latitude: moved.lat, longitude: moved.lng });
      });
    }
  }, [layers, points, origin, route, rejected]);

  return <div className={`${styles.plot}${target ? ` ${styles.placing}` : ""}`}
    role="region" aria-label="Mappa di Busto Arsizio">
    <div ref={container} className={styles.mapSurface} />
    {editor && popup?.id === editor.id && createPortal(editor.content, popup.host)}
  </div>;
}
