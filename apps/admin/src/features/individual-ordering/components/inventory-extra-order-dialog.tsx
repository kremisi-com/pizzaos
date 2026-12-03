"use client";

import { compareInventoryExtras, type IndividualIngredient } from "@pizzaos/domain";
import { useEffect, useId, useRef, useState } from "react";
import styles from "./individual-operations.module.css";

export function InventoryExtraOrderDialog({ ingredients, onChange, onClose }: {
  ingredients: IndividualIngredient[];
  onChange: (ingredients: IndividualIngredient[]) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const dragged = useRef<string | null>(null);
  const title = useId();
  const [announcement, setAnnouncement] = useState("");
  const extras = ingredients.filter(item => item.extra?.enabled).sort(compareInventoryExtras);
  useEffect(() => {
    const opener = document.activeElement;
    const modal = dialog.current;
    modal?.showModal();
    return () => { modal?.close(); if (opener instanceof HTMLElement && opener.isConnected) opener.focus(); };
  }, []);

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

  return <dialog ref={dialog} className={`${styles.page} ${styles.removalDialog}`} aria-labelledby={title}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <h2 id={title}>Imposta ordine extra</h2>
    <p>Trascina gli ingredienti per scegliere l’ordine degli Extra nel menu cliente. Le modifiche vengono salvate automaticamente.</p>
    {!extras.length && <p>Nessun ingrediente abilitato come possibile extra.</p>}
    <ol className={styles.extraOrderList} aria-label="Ordine extra">
      {extras.map((item, index) => <li key={item.id} draggable className={styles.extraOrderItem}
        onDragStart={event => { dragged.current = item.id; event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", item.id); }}
        onDragEnd={() => { dragged.current = null; }}
        onDragOver={event => { if (dragged.current) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; } }}
        onDrop={event => { event.preventDefault(); if (dragged.current) move(dragged.current, index); dragged.current = null; }}>
        <span className={styles.extraDragHandle} aria-hidden="true">⠿</span><strong>{item.name}</strong>
        <div className={styles.actions}>
          <button type="button" className={styles.secondary} aria-label={`Sposta su ${item.name}`} disabled={index === 0}
            onClick={() => move(item.id, index - 1)}>↑</button>
          <button type="button" className={styles.secondary} aria-label={`Sposta giù ${item.name}`} disabled={index === extras.length - 1}
            onClick={() => move(item.id, index + 1)}>↓</button>
        </div>
      </li>)}
    </ol>
    <p role="status" aria-live="polite">{announcement}</p>
    <button type="button" className={styles.secondary} onClick={onClose}>Chiudi</button>
  </dialog>;
}
