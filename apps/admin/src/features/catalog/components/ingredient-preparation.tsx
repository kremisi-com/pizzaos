import type { IngredientPreparation } from "@pizzaos/domain";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import styles from "./ingredient-preparation.module.css";

export const preparationChoices = [
  ["in_cooking", "In cottura"], ["post_cooking", "Post cottura"], ["separate", "A parte"]
] as const;

export function IngredientPreparationChip({ name, value, onChange, onRemove, removeLabel }: {
  name: string; value: IngredientPreparation; onChange: (value: IngredientPreparation) => void;
  onRemove: () => void; removeLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLSpanElement>(null);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  function close() { setOpen(false); trigger.current?.focus(); }
  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const bounds = root.current?.getBoundingClientRect();
      const popup = menu.current;
      if (!bounds || !popup) return;
      const left = Math.max(8, Math.min(bounds.left, window.innerWidth - popup.offsetWidth - 8));
      const below = bounds.bottom + 4;
      const top = below + popup.offsetHeight <= window.innerHeight - 8 ? below : Math.max(8, bounds.top - popup.offsetHeight - 4);
      setPosition({ left, top });
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    function outside(event: MouseEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [open]);
  return <span ref={root} className={styles.chip} onContextMenu={event => {
    event.preventDefault(); setOpen(true);
  }} onKeyDown={event => {
    if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); close(); }
    if (event.key === "Tab") setOpen(false);
  }}>
    <button ref={trigger} type="button" className={styles.trigger} aria-label={`Preparazione di ${name}`} aria-haspopup="menu" aria-expanded={open}
      title={preparationChoices.find(([id]) => id === value)?.[1]} onClick={() => setOpen(current => !current)}
      onKeyDown={event => {
        if (["ArrowDown", "ArrowUp"].includes(event.key)) { event.preventDefault(); setOpen(true); }
      }}>
      <span>{name}</span>
      <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none">
        <path d="m3 4.5 3 3 3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
    <button type="button" className={styles.remove} aria-label={removeLabel} onClick={onRemove}>×</button>
    {open && <span ref={menu} role="menu" aria-label={`Preparazione di ${name}`} className={styles.menu} style={position} onKeyDown={event => {
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('button[role="menuitemradio"]') ?? []);
      const index = items.findIndex(item => item === document.activeElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
        : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    }}>
      {preparationChoices.map(([id, label]) => <button key={id} type="button" role="menuitemradio" aria-checked={value === id}
        onKeyDown={event => {
          if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onChange(id); close(); }
        }}
        onClick={() => { onChange(id); close(); }}><span aria-hidden="true">{value === id ? "✓" : ""}</span>{label}</button>)}
    </span>}
  </span>;
}
