import type { IndividualIngredient } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { useRef, useState } from "react";
import styles from "./operational-catalog.module.css";

export function InventoryComponentSelect({ name, value, ingredients, onChange }: {
  name: string; value?: string; ingredients: readonly IndividualIngredient[]; onChange: (id: string | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  function close() { setOpen(false); trigger.current?.focus(); }
  const selected = ingredients.find(item => item.id === value);
  const filtered = ingredients.filter(item => item.name.toLocaleLowerCase("it-IT").includes(filter.trim().toLocaleLowerCase("it-IT")));
  return <div className={styles.ingredientSelect} onKeyDown={event => { if (event.key === "Escape") close(); }}>
    <span className={styles.small}>Elemento di magazzino</span>
    <button ref={trigger} type="button" className={styles.selectTrigger} aria-label={`Elemento di magazzino ${name}`} aria-expanded={open}
      onClick={() => { setOpen(value => !value); setFilter(""); }}>
      <span>{selected?.name ?? (value ? "Elemento da verificare" : "Scegli dal Magazzino")}</span><span aria-hidden="true">⌄</span>
    </button>
    {open && <div className={styles.ingredientOptions}>
      <label><span className={styles.screenReaderOnly}>Cerca elemento di magazzino {name}</span>
        <input type="search" autoFocus placeholder="Cerca nel Magazzino…" value={filter} onChange={event => setFilter(event.target.value)} /></label>
      {filtered.map(item => <Button key={item.id} type="button" aria-pressed={item.id === selected?.id} variant={item.id === selected?.id ? "secondary" : "ghost"}
        onClick={() => { onChange(item.id); close(); }}>{item.name}</Button>)}
      {!filtered.length && <p>{ingredients.length ? "Nessun elemento trovato." : "Aggiungi prima un elemento in Magazzino."}</p>}
      {value && <Button type="button" variant="ghost" onClick={() => { onChange(undefined); close(); }}>Rimuovi associazione</Button>}
      <Button type="button" variant="ghost" onClick={close}>Chiudi selezione</Button>
    </div>}
  </div>;
}
