"use client";

import { MENU_ALLERGENS, menuAllergenKey } from "@pizzaos/domain";
import type { InventoryFilters } from "../inventory-filters";
import styles from "./inventory-filter-toolbar.module.css";

export function InventoryFilterToolbar({ filters, onChange, count, total, allergens }: {
  filters: InventoryFilters;
  onChange: (filters: InventoryFilters) => void;
  count: number;
  total: number;
  allergens: string[];
}) {
  const labels = new Map([...MENU_ALLERGENS, ...allergens].map(label => [menuAllergenKey(label), label]));
  const update = (key: keyof InventoryFilters, value: string | boolean) => onChange({ ...filters, [key]: value });
  return <div className={styles.toolbar} role="search" aria-label="Filtri magazzino"
    onKeyDown={event => { if (event.key === "Enter" && event.target instanceof HTMLInputElement && event.target.type === "search") event.preventDefault(); }}>
    <label className={styles.search}>Cerca ingrediente
      <input type="search" placeholder="Cerca ingrediente…" value={filters.query} onChange={event => update("query", event.target.value)} />
    </label>
    <div className={styles.filters}>
      <label>Utilizzo nel menu<select value={filters.usage} onChange={event => update("usage", event.target.value)}>
        <option value="all">Tutti</option><option value="used">Usati nel menu</option><option value="unused">Non usati</option>
      </select></label>
      <label>Allergeni<select value={filters.allergen} onChange={event => update("allergen", event.target.value)}>
        <option value="all">Tutti</option><option value="empty">Allergeni non dichiarati</option>
        <optgroup label="Contiene">{[...labels].map(([key, label]) => <option key={key} value={`contains:${key}`}>Contiene {label}</option>)}</optgroup>
        <optgroup label="Può contenere">{[...labels].map(([key, label]) => <option key={key} value={`may:${key}`}>Può contenere {label}</option>)}</optgroup>
      </select></label>
      <label>Disponibilità<select value={filters.stock} onChange={event => update("stock", event.target.value)}>
        <option value="all">Tutti</option><option value="out">Esauriti</option><option value="available">Disponibili</option><option value="untracked">Scorta non monitorata</option>
      </select></label>
      <label>Possibile extra<select value={filters.extra} onChange={event => update("extra", event.target.value)}>
        <option value="all">Tutti</option><option value="enabled">Abilitati</option><option value="disabled">Disabilitati</option><option value="incomplete">Configurazione incompleta</option>
      </select></label>
      <label className={styles.duplicates}>Possibili duplicati<input type="checkbox" role="switch" checked={filters.duplicates} onChange={event => update("duplicates", event.target.checked)} /></label>
    </div>
    <p role="status">{count} di {total} ingredienti</p>
    {count === 0 && <p>Nessun ingrediente corrisponde ai filtri selezionati.</p>}
  </div>;
}
