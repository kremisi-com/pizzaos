"use client";

import { compareInventoryExtras, type IndividualIngredient } from "@pizzaos/domain";
import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import { useAdminToastTarget } from "../../notifications";
import styles from "./individual-operations.module.css";

interface Drag {
  id: string;
  pointerId: number;
  origin: number;
  destination: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  active: boolean;
}

export function InventoryExtraOrderDialog({ ingredients, onChange, onClose }: {
  ingredients: IndividualIngredient[];
  onChange: (ingredients: IndividualIngredient[]) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const rows = useRef(new Map<string, HTMLLIElement>());
  const pending = useRef<Drag | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const backdropDown = useRef(false);
  const title = useId();
  useAdminToastTarget(dialog);
  const [announcement, setAnnouncement] = useState("");
  const extras = ingredients.filter(item => item.extra?.enabled).sort(compareInventoryExtras);
  useEffect(() => {
    const opener = document.activeElement;
    const modal = dialog.current;
    modal?.showModal();
    return () => { modal?.close(); if (opener instanceof HTMLElement && opener.isConnected) opener.focus(); };
  }, []);

  // Continue scrolling at the edges even when the pointer stops moving.
  const active = drag?.active ?? false;
  useEffect(() => {
    if (!active) return;
    let frame: number;
    function tick() {
      const current = pending.current;
      const viewport = scroller.current;
      if (current && viewport) {
        const bounds = viewport.getBoundingClientRect();
        const delta = current.y < bounds.top + 48 ? -10 : current.y > bounds.bottom - 48 ? 10 : 0;
        if (delta) {
          viewport.scrollTop += delta;
          preview(current);
        }
      }
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active]);

  function preview(current: Drag) {
    const viewport = scroller.current;
    if (!viewport) return;
    const bounds = viewport.getBoundingClientRect();
    const center = current.y - current.offsetY + current.height / 2;
    // offsetTop is unaffected by the preview transforms on neighboring rows.
    const entries = [...rows.current.values()].sort((left, right) => left.offsetTop - right.offsetTop);
    let destination = current.origin;
    for (let index = 0; index < entries.length; index++) {
      const row = entries[index];
      const midpoint = bounds.top + row.offsetTop - viewport.scrollTop + row.offsetHeight / 2;
      if (index < current.origin && center < midpoint) destination = Math.min(destination, index);
      if (index > current.origin && center > midpoint) destination = Math.max(destination, index);
    }
    const next = { ...current, destination };
    pending.current = next;
    setDrag(next);
  }

  function start(event: PointerEvent<HTMLLIElement>, id: string, origin: number) {
    if (event.button !== 0 || (event.target instanceof Element && event.target.closest("button"))) return;
    const rect = event.currentTarget.getBoundingClientRect();
    pending.current = { id, pointerId: event.pointerId, origin, destination: origin,
      startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY,
      offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top,
      width: rect.width, height: rect.height, active: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function finish(event: PointerEvent<HTMLLIElement>, cancelled = false) {
    const current = pending.current;
    if (!current || current.pointerId !== event.pointerId) return;
    pending.current = null;
    setDrag(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (!cancelled && current.active) move(current.id, current.destination);
  }

  function move(id: string, destination: number) {
    const origin = extras.findIndex(item => item.id === id);
    if (origin < 0 || origin === destination || destination < 0 || destination >= extras.length) return;
    const reordered = [...extras];
    const [item] = reordered.splice(origin, 1);
    reordered.splice(destination, 0, item);
    const positions = new Map(reordered.map((entry, index) => [entry.id, index]));
    onChange(ingredients.map(entry => entry.extra?.enabled
      ? { ...entry, extra: { ...entry.extra, order: positions.get(entry.id) } } : entry));
    setAnnouncement(`${item.name}: posizione ${destination + 1} di ${extras.length}.`);
  }

  function outside(x: number, y: number) {
    const rect = dialog.current?.getBoundingClientRect();
    return rect && (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom);
  }

  return <dialog ref={dialog} className={`${styles.page} ${styles.removalDialog} ${styles.extraOrderDialog}`} aria-labelledby={title}
    onPointerDown={event => { backdropDown.current = event.target === event.currentTarget && Boolean(outside(event.clientX, event.clientY)); }}
    onClick={event => {
      if (event.target === event.currentTarget && backdropDown.current && outside(event.clientX, event.clientY)) onClose();
      backdropDown.current = false;
    }}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className={styles.extraOrderHeader}>
      <h2 id={title}>Imposta ordine extra</h2>
      <button type="button" className={`${styles.secondary} ${styles.extraOrderClose}`} aria-label="Chiudi" onClick={onClose}>×</button>
      <p>Trascina gli ingredienti per scegliere l’ordine degli Extra nel menu cliente. Le modifiche vengono salvate automaticamente.</p>
    </header>
    <div ref={scroller} className={styles.extraOrderScroller}>
    {!extras.length && <p>Nessun ingrediente abilitato come possibile extra.</p>}
    <ol className={styles.extraOrderList} aria-label="Ordine extra">
      {extras.map((item, index) => <li key={item.id} className={styles.extraOrderItem}
        ref={node => { if (node) rows.current.set(item.id, node); else rows.current.delete(item.id); }}
        style={{ opacity: drag?.id === item.id ? 0 : undefined,
          transform: active && drag && index !== drag.origin
            ? `translateY(${index > drag.origin && index <= drag.destination ? -(drag.height + 10)
              : index < drag.origin && index >= drag.destination ? drag.height + 10 : 0}px)` : undefined }}
        onPointerDown={event => start(event, item.id, index)}
        onPointerMove={event => {
          const current = pending.current;
          if (!current || current.pointerId !== event.pointerId) return;
          const next = { ...current, x: event.clientX, y: event.clientY };
          next.active ||= Math.hypot(next.x - next.startX, next.y - next.startY) >= 5;
          if (next.active) { event.preventDefault(); preview(next); }
        }}
        onPointerUp={event => finish(event)} onPointerCancel={event => finish(event, true)}
        onLostPointerCapture={event => finish(event, true)}>
        <span className={styles.extraDragHandle} aria-hidden="true">⠿</span><strong>{item.name}</strong>
        <div className={styles.actions}>
          <button type="button" className={styles.secondary} aria-label={`Sposta su ${item.name}`} disabled={index === 0}
            onClick={() => move(item.id, index - 1)}>↑</button>
          <button type="button" className={styles.secondary} aria-label={`Sposta giù ${item.name}`} disabled={index === extras.length - 1}
            onClick={() => move(item.id, index + 1)}>↓</button>
        </div>
      </li>)}
    </ol>
    </div>
    {drag && <div aria-hidden="true" className={`${styles.extraOrderItem} ${styles.extraOrderOverlay}`}
      style={{ transform: `translate3d(${drag.x - drag.offsetX}px, ${drag.y - drag.offsetY}px, 0)`, width: drag.width, height: drag.height }}>
      <span className={styles.extraDragHandle}>⠿</span><strong>{extras.find(item => item.id === drag.id)?.name}</strong>
    </div>}
    <p className={styles.extraOrderAnnouncement} role="status" aria-live="polite">{announcement}</p>
  </dialog>;
}
