import { useState } from "react";
import { catalogStepRules, isCatalogAlternative, productType } from "@pizzaos/domain";
import type { IndividualProduct, MealStep, OrderingMenuSection } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { MenuPriceField } from "./catalog-form-fields";
import styles from "./operational-catalog.module.css";

export function MenuMealFields({ product, products, sections, onChange }: {
  product: IndividualProduct; products: readonly IndividualProduct[]; sections: readonly OrderingMenuSection[]; onChange: (change: Partial<IndividualProduct>) => void;
}) {
  const [queries, setQueries] = useState<Record<string, string>>({});
  const [categories, setCategories] = useState<Record<string, string>>({});
  const [quantityModes, setQuantityModes] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => Object.fromEntries(
    (product.meal?.steps ?? []).map(step => [step.id, productType(product) !== "box" || step.alternatives.length === 0])
  ));
  const isBox = productType(product) === "box";
  const steps = product.meal?.steps ?? [];
  const allowed = products.filter(item => item.id !== product.id && isCatalogAlternative(item));
  function update(next: MealStep[]) { onChange({ meal: { ...product.meal, steps: next } }); }
  function changeStep(id: string, change: Partial<MealStep>) { update(steps.map(step => step.id === id ? { ...step, ...change } : step)); }
  function move(index: number, offset: number) {
    const next = [...steps];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    update(next);
  }
  return <section className={styles.stack} aria-label={isBox ? "Scelte del cliente" : "Fasi del Menu"}>
    {isBox && <h4>Scelte del cliente</h4>}
    {steps.map((step, index) => {
      const rules = catalogStepRules(product, step);
      const quantityMode = quantityModes[step.id] ?? (rules.min === rules.max ? "exact" : "range");
      const query = (queries[step.id] ?? "").trim().toLocaleLowerCase("it");
      const category = sections.find(section => section.id === categories[step.id]);
      const visible = allowed.filter(item => (!category || category.productIds.includes(item.id)) && item.name.toLocaleLowerCase("it").includes(query));
      const isExpanded = expanded[step.id] ?? (!isBox || step.alternatives.length === 0);
      return <details className={`${styles.inner} ${styles.mealStep}`} key={step.id} open={isExpanded}>
        <summary onClick={event => {
          event.preventDefault();
          setExpanded(current => ({ ...current, [step.id]: !isExpanded }));
        }}>{isBox ? <><strong>{step.name || "Nuovo gruppo"}</strong><span className={styles.boxRules}>{rules.min === rules.max ? `${rules.min} scelte` : `Da ${rules.min} a ${rules.max} scelte`} · {rules.allowRepeat ? "Ripetizioni consentite" : "Senza ripetizioni"} · {step.alternatives.length} alternative</span></> : `Fase ${index + 1}`}</summary>
        <div className={styles.stack}>
          <div className={styles.formGrid}>
            <label>{isBox ? "Nome gruppo" : "Nome fase"}<input value={step.name} maxLength={200} required onChange={event => changeStep(step.id, { name: event.target.value })} /></label>
            <label>Categoria<select value={category?.id ?? ""} onChange={event => setCategories(current => ({ ...current, [step.id]: event.target.value }))}>
              <option value="">Scelta libera</option>
              {sections.map(section => <option key={section.id} value={section.id}>{section.name}</option>)}
            </select></label>
          </div>
          {isBox ? <>
            <div className={styles.formGrid}>
              <label>Quantità richieste<select value={quantityMode} onChange={event => setQuantityModes(current => ({ ...current, [step.id]: event.target.value }))}>
                <option value="exact">Quantità esatta</option><option value="range">Intervallo</option>
              </select></label>
              {quantityMode === "exact" ? <label>Quantità esatta<input type="number" min={1} max={100} step={1} required value={rules.min === rules.max ? rules.max : ""} placeholder="Imposta la quantità"
                onChange={event => { const units = Number(event.target.value); changeStep(step.id, { min: units, max: units }); }} /></label> : <>
                <label>Quantità minima<input type="number" min={0} max={rules.max} step={1} required value={rules.min} onChange={event => changeStep(step.id, { min: Number(event.target.value) })} /></label>
                <label>Quantità massima<input type="number" min={Math.max(1, rules.min)} max={100} step={1} required value={rules.max} onChange={event => changeStep(step.id, { max: Number(event.target.value) })} /></label>
              </>}
            </div>
            {quantityMode === "exact" && rules.min !== rules.max && <p className={styles.boxWarning}>Il gruppo conserva l’intervallo precedente. Imposta la quantità esatta per confermare la nuova regola.</p>}
            <label className={styles.check}><input type="checkbox" checked={rules.allowRepeat} onChange={event => changeStep(step.id, { allowRepeat: event.target.checked })} />Consenti più unità della stessa scelta</label>
            {(!Number.isInteger(rules.min) || !Number.isInteger(rules.max) || rules.min < 0 || rules.max < 1 || rules.max > 100 || rules.min > rules.max) && <p className={styles.boxWarning}>Quantità non valide: indica un minimo non superiore al massimo, tra 1 e 100 per il massimo.</p>}
            {!rules.allowRepeat && rules.max > step.alternatives.filter(alternative => allowed.some(item => item.id === alternative.productId)).length && <p className={styles.boxWarning}>Le alternative non bastano per il massimo richiesto senza ripetizioni.</p>}
            <p className={styles.small}>Scegli i prodotti del catalogo. Le variazioni si applicano a ogni unità scelta, oltre al prezzo base della box.</p>
          </> : <p className={styles.small}>Il cliente sceglie un prodotto. Le variazioni si aggiungono al prezzo fisso del Menu.</p>}
          <label>Cerca prodotti<input type="search" value={queries[step.id] ?? ""} onChange={event => setQueries(current => ({ ...current, [step.id]: event.target.value }))} /></label>
          <div className={styles.mealAlternatives}>
            {visible.map(item => {
              const selected = step.alternatives.find(alternative => alternative.productId === item.id);
              return <div key={item.id} className={styles.mealAlternative}>
                <label className={styles.check}><input type="checkbox" checked={Boolean(selected)} onChange={event => changeStep(step.id, {
                  alternatives: event.target.checked ? [...step.alternatives, { productId: item.id, priceCents: 0 }] : step.alternatives.filter(alternative => alternative.productId !== item.id)
                })} />{item.name || "Prodotto senza nome"}</label>
                {selected && <MenuPriceField label={`Variazione ${item.name} in euro`} cents={selected.priceCents} allowNegative onChange={priceCents => changeStep(step.id, {
                  alternatives: step.alternatives.map(alternative => alternative.productId === item.id ? { ...alternative, priceCents } : alternative)
                })} />}
              </div>;
          })}
          {allowed.length > 0 && !visible.length && <p role="status">Nessun prodotto trovato.</p>}
          </div>
          {step.alternatives.filter(alternative => !allowed.some(item => item.id === alternative.productId)).map(alternative => <p key={alternative.productId} role="alert">Prodotto non più disponibile {isBox ? "nel gruppo" : "nella fase"}. <Button type="button" variant="ghost" onClick={() => changeStep(step.id, { alternatives: step.alternatives.filter(item => item.productId !== alternative.productId) })}>Rimuovi riferimento</Button></p>)}
          {!allowed.length && <p>Aggiungi prima una pizza con ricetta, un panino o un prodotto al catalogo.</p>}
          <div className={styles.actions}>
            <Button type="button" variant="ghost" aria-label={`Sposta ${isBox ? "gruppo" : "fase"} ${index + 1} su`} disabled={index === 0} onClick={() => move(index, -1)}>↑</Button>
            <Button type="button" variant="ghost" aria-label={`Sposta ${isBox ? "gruppo" : "fase"} ${index + 1} giù`} disabled={index === steps.length - 1} onClick={() => move(index, 1)}>↓</Button>
            <Button type="button" variant="ghost" onClick={() => update(steps.filter(item => item.id !== step.id))}>{isBox ? "Rimuovi gruppo" : "Rimuovi fase"}</Button>
          </div>
        </div>
      </details>;
    })}
    <Button type="button" variant="secondary" onClick={() => {
      const id = crypto.randomUUID();
      setExpanded(current => ({ ...current, [id]: true }));
      update([...steps, { id, name: "", alternatives: [], ...(isBox ? { min: 1, max: 1, allowRepeat: false } : {}) }]);
    }}>{isBox ? "Aggiungi gruppo di scelte" : "Aggiungi fase"}</Button>
  </section>;
}
