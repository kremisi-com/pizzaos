import { DoseField } from "../../dose-field";
import type { IndividualIngredient, MenuDraft, SandwichBread, SandwichBreadCatalog } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { sandwichUsesOven } from "@pizzaos/domain";
import { InventoryComponentSelect } from "./inventory-component-select";
import styles from "./operational-catalog.module.css";

export const sandwichBreadModes = {
  none: "Nessuna scelta", dedicated: "Tipi di pane dedicati", pizza: "Impasti delle pizze"
} satisfies Record<SandwichBreadCatalog["mode"], string>;

export function SandwichSettingsPanel({ draft, ingredients, onChange, onClose }: {
  draft: MenuDraft; ingredients: readonly IndividualIngredient[];
  onChange: (draft: MenuDraft) => void; onClose: () => void;
}) {
  const catalog = draft.sandwichBreadCatalog ?? { mode: "none", breads: [] };
  const standard = catalog.breads.find(item => item.id === catalog.standardBreadId);
  function update(next: SandwichBreadCatalog) { onChange({ ...draft, sandwichBreadCatalog: next }); }
  function changeBread(id: string, change: Partial<SandwichBread>) {
    update({ ...catalog, breads: catalog.breads.map(item => item.id === id ? { ...item, ...change } : item) });
  }
  return <section className={styles.productEditor} aria-label="Pane e impasti dei panini">
    <div className={styles.header}><div><p className={styles.small}>Configurazione del menu</p><h3>Pane e impasti dei panini</h3></div>
      <Button type="button" variant="ghost" onClick={onClose} aria-label="Chiudi configurazione panini">×</Button></div>
    <label>Scelta del pane per tutti i panini<select value={catalog.mode} onChange={event => {
      const mode = event.target.value;
      if (mode === "none" || mode === "dedicated" || mode === "pizza") update({ ...catalog, mode });
    }}>{Object.entries(sandwichBreadModes).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>
    <label className={styles.check}><input type="checkbox" checked={sandwichUsesOven(catalog)}
      onChange={event => update({ ...catalog, usesOven: event.target.checked })} />
      I panini occupano un posto nel forno</label>
    <p className={styles.small}>La scelta vale per tutti i panini dalla pubblicazione del menu. In automatico prevale il reparto assegnato nelle Regole.</p>
    {catalog.mode === "none" && <p className={styles.small}>Il cliente mantiene il pane previsto nella ricetta di ciascun panino, senza una scelta aggiuntiva.</p>}
    {catalog.mode === "pizza" && <p className={styles.small}>I panini usano gli impasti e lo standard di Impasti e formati. Il consumo segue il formato pizza standard, senza mostrare il formato al cliente.</p>}
    {catalog.mode === "dedicated" && <section className={styles.dimension} aria-label="Tipi di pane dedicati">
      <h4>Tipi di pane dedicati</h4>
      {catalog.breads.map(bread => <div className={styles.componentItem} key={bread.id}>
        <div className={styles.componentRow}>
          <label className={styles.standardChoice}><input type="radio" name="standard-sandwich-bread" aria-label={`${bread.name} standard`}
            checked={bread.id === catalog.standardBreadId} onChange={() => update({ ...catalog, standardBreadId: bread.id })} />
            <span className={styles.screenReaderOnly}>Standard</span></label>
          <label><span className={styles.screenReaderOnly}>Nome pane</span><input value={bread.name} required maxLength={200}
            onChange={event => changeBread(bread.id, { name: event.target.value })} /></label>
          <label><span className={styles.small}>Supplemento €</span><input type="number" step="0.01" inputMode="decimal" required
            value={(bread.priceCents - (standard?.priceCents ?? 0)) / 100} disabled={bread.id === standard?.id}
            onChange={event => {
              const desired = Math.round(Number(event.target.value) * 100) + (standard?.priceCents ?? 0);
              const shift = Math.max(0, -desired);
              update({ ...catalog, breads: catalog.breads.map(item => ({ ...item, priceCents: (item.id === bread.id ? desired : item.priceCents) + shift })) });
            }} /></label>
        </div>
        <label>Descrizione pane<textarea maxLength={1000} value={bread.description}
          onChange={event => changeBread(bread.id, { description: event.target.value })} /></label>
        <InventoryComponentSelect name={bread.name} value={bread.inventoryIngredientId} ingredients={ingredients}
          onChange={inventoryIngredientId => changeBread(bread.id, { inventoryIngredientId: inventoryIngredientId ?? "" })} />
        {bread.inventoryIngredientId && <DoseField label={`Unità di ${bread.name}`} unit={ingredients.find(item => item.id === bread.inventoryIngredientId)?.unit}
          value={bread.dose === undefined ? 1 : bread.dose} onChange={dose => changeBread(bread.id, { dose })} />}
        <label className={styles.check}><input type="checkbox" checked={bread.available}
          onChange={event => changeBread(bread.id, { available: event.target.checked })} />Disponibile</label>
        <Button type="button" variant="ghost" aria-label={`Rimuovi pane ${bread.name}`} onClick={() => update({ ...catalog,
          breads: catalog.breads.filter(item => item.id !== bread.id),
          ...(catalog.standardBreadId === bread.id ? { standardBreadId: undefined } : {})
        })}>Rimuovi pane</Button>
      </div>)}
      <Button type="button" variant="ghost" onClick={() => {
        const bread: SandwichBread = { id: crypto.randomUUID(), name: "Nuovo pane", description: "", priceCents: standard?.priceCents ?? 0,
          available: true, inventoryIngredientId: "" };
        update({ ...catalog, breads: [...catalog.breads, bread], standardBreadId: catalog.standardBreadId || bread.id });
      }}>+ Aggiungi pane</Button>
      <p className={styles.small}>Una unità di Magazzino per il pane selezionato. Il prezzo del panino comprende il pane standard; le alternative applicano la differenza.</p>
    </section>}
    <Button type="button" variant="ghost" onClick={onClose}>Chiudi configurazione</Button>
  </section>;
}
