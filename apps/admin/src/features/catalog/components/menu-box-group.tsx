import type { IndividualIngredient, IndividualOption, IndividualProduct, MenuOptionGroup } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { useRef, useState } from "react";
import { MenuOptionForm } from "./menu-option-form";
import { boxGroupIssues, boxGroupRules, boxSupplement } from "./menu-box-summary";
import styles from "./operational-catalog.module.css";

function AddBoxAlternative({ ingredients, onConfirm }: {
  ingredients: readonly IndividualIngredient[];
  onConfirm: (option: IndividualOption) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState("");
  const [choice, setChoice] = useState<IndividualOption>();
  const trigger = useRef<HTMLButtonElement>(null);
  const matches = ingredients.filter(item => item.name.toLocaleLowerCase("it-IT").includes(search.toLocaleLowerCase("it-IT")));
  function close() {
    setAdding(false);
    setSearch("");
    setChoice(undefined);
    trigger.current?.focus();
  }
  return <>
    <button ref={trigger} type="button" className={styles.boxAddButton} aria-expanded={adding}
      onClick={() => setAdding(value => !value)}>Aggiungi dal Magazzino</button>
    {adding && <fieldset className={styles.inner} onKeyDown={event => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
    }}>
      <legend>Nuova alternativa</legend>
      <label>Cerca nel Magazzino<input type="search" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <label>Voce del Magazzino<select value="" onChange={event => {
        const ingredient = ingredients.find(item => item.id === event.target.value);
        if (ingredient) setChoice({ id: "", name: ingredient.name, priceCents: 0, ingredients: { [ingredient.id]: 1 } });
      }}>
        <option value="">Scegli dal Magazzino</option>
        {matches.map(item => <option value={item.id} key={item.id}>{item.name || "Senza nome"}</option>)}
      </select></label>
      {!ingredients.length ? <p>Aggiungi prima gli ingredienti in Magazzino.</p> : !matches.length && <p>Nessuna voce corrisponde alla ricerca.</p>}
      <p className={styles.small}>Verifica nome, composizione e supplemento prima di confermare. Il supplemento parte da zero e non usa il prezzo del Magazzino.</p>
      {choice && <MenuOptionForm option={choice} ingredients={ingredients} baseRecipe={{}} onChange={change => setChoice({ ...choice, ...change })} />}
      <div className={styles.actions}>
        <Button type="button" disabled={!choice?.name.trim() || !Number.isInteger(choice.priceCents) || choice.priceCents < 0 || !Object.keys(choice.ingredients).length}
          onClick={event => {
            if (!choice) return;
            const fields = event.currentTarget.closest("fieldset")?.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input, select, textarea");
            if (fields && !Array.from(fields).every(field => field.reportValidity())) return;
            onConfirm({ ...choice, id: crypto.randomUUID() });
            close();
          }}>Conferma alternativa</Button>
        <Button type="button" variant="ghost" onClick={close}>Annulla</Button>
      </div>
    </fieldset>}
  </>;
}

export function BoxGroupForm({ group, product, ingredients, onChange }: {
  group: MenuOptionGroup;
  product: IndividualProduct;
  ingredients: readonly IndividualIngredient[];
  onChange: (change: Partial<IndividualProduct>) => void;
}) {
  const [expanded, setExpanded] = useState(group.optionIds.length === 0);
  const [quantityMode, setQuantityMode] = useState(group.min === group.max ? "exact" : "range");
  const groups = product.groups ?? [];
  const options = new Map(product.options.map(option => [option.id, option]));
  const issues = boxGroupIssues(group, product.options);
  const assigned = new Set(groups.flatMap(item => item.optionIds));
  const previousOptions = product.options.filter(option => !assigned.has(option.id));
  function update(change: Partial<MenuOptionGroup>, nextOptions = product.options) {
    onChange({ groups: groups.map(item => item.id === group.id ? { ...item, ...change } : item), options: nextOptions });
  }
  function removeOption(id: string) {
    const shared = groups.some(item => item.id !== group.id && item.optionIds.includes(id));
    update({ optionIds: group.optionIds.filter(reference => reference !== id) }, shared ? product.options : product.options.filter(option => option.id !== id));
  }
  return <details className={styles.boxGroup} open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary><strong>{group.name || "Nuovo gruppo"}</strong><span className={styles.boxRules}>{boxGroupRules(group, product.options)}</span>
      {issues.length > 0 && <span className={styles.boxWarning}>Configurazione da completare</span>}
    </summary>
    <div className={styles.stack}>
      <label>Nome gruppo<input value={group.name} required maxLength={200} onChange={event => update({ name: event.target.value })} /></label>
      <div className={styles.formGrid}>
        <label>Quantità richieste<select value={quantityMode} onChange={event => setQuantityMode(event.target.value)}>
          <option value="exact">Quantità esatta</option><option value="range">Intervallo</option>
        </select></label>
        {quantityMode === "exact" ? <label>Quantità esatta<input type="number" min={1} max={100} step={1} required value={group.min === group.max ? group.max : ""} placeholder="Imposta la quantità"
          onChange={event => { const units = Number(event.target.value); update({ min: units, max: units }); }} /></label> : <>
          <label>Quantità minima<input type="number" min={0} max={group.max} step={1} required value={group.min} onChange={event => update({ min: Number(event.target.value) })} /></label>
          <label>Quantità massima<input type="number" min={Math.max(1, group.min)} max={100} step={1} required value={group.max} onChange={event => update({ max: Number(event.target.value) })} /></label>
        </>}
      </div>
      {quantityMode === "exact" && group.min !== group.max && <p className={styles.boxWarning}>Il gruppo conserva l’intervallo precedente. Imposta la quantità esatta per confermare la nuova regola.</p>}
      <label className={styles.check}><input type="checkbox" checked={group.allowRepeat ?? false} onChange={event => update({ allowRepeat: event.target.checked })} />Consenti più unità della stessa scelta</label>
      {issues.map(issue => <p key={issue} className={styles.boxWarning}>{issue}</p>)}
      {group.optionIds.map(id => {
        const option = options.get(id);
        if (!option) return <div key={id} className={styles.boxOption}><p>Alternativa mancante da verificare</p>
          <Button type="button" variant="ghost" onClick={() => removeOption(id)}>Rimuovi riferimento mancante</Button></div>;
        return <details key={id} className={styles.boxOption}>
          <summary><strong>{option.name || "Nome scelta da completare"}</strong><span>{boxSupplement(option.priceCents)}</span></summary>
          <MenuOptionForm option={option} ingredients={ingredients} baseRecipe={product.ingredients}
            onChange={change => onChange({ options: product.options.map(item => item.id === id ? { ...item, ...change } : item) })}
            onRemove={() => removeOption(id)} />
        </details>;
      })}
      {previousOptions.length > 0 && <label>Associa una scelta precedente<select value="" onChange={event => {
        if (event.target.value) update({ optionIds: [...group.optionIds, event.target.value] });
      }}>
        <option value="">Scegli tra le alternative non associate</option>
        {previousOptions.map(option => <option key={option.id} value={option.id}>{option.name || "Nome scelta da completare"}</option>)}
      </select></label>}
      <AddBoxAlternative ingredients={ingredients} onConfirm={option => update({ optionIds: [...group.optionIds, option.id] }, [...product.options, option])} />
      <div><Button type="button" variant="ghost" onClick={() => {
        const remaining = groups.filter(item => item.id !== group.id);
        const referenced = new Set(remaining.flatMap(item => item.optionIds));
        onChange({ groups: remaining, options: product.options.filter(option => !group.optionIds.includes(option.id) || referenced.has(option.id)) });
      }}>Rimuovi gruppo</Button></div>
    </div>
  </details>;
}
