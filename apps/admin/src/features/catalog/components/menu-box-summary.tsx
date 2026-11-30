import { catalogStepRules, isCatalogAlternative } from "@pizzaos/domain";
import type { IndividualIngredient, IndividualProduct, MenuOptionGroup } from "@pizzaos/domain";
import styles from "./operational-catalog.module.css";

const money = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });

export function boxSupplement(cents: number) {
  return Number.isFinite(cents) ? cents === 0 ? "Inclusa nel prezzo" : `${cents > 0 ? "+" : ""}${money.format(cents / 100)} per unità` : "Prezzo da verificare";
}

export function boxGroupRules(group: MenuOptionGroup, options: IndividualProduct["options"]) {
  const quantity = group.min === group.max ? `${group.min} ${group.min === 1 ? "scelta obbligatoria" : "scelte obbligatorie"}`
    : group.min === 0 ? `Fino a ${group.max} scelte facoltative` : `Da ${group.min} a ${group.max} scelte`;
  const supplement = options.some(option => group.optionIds.includes(option.id) && option.priceCents !== 0);
  return `${quantity} · ${group.allowRepeat ? "Ripetizioni consentite" : "Senza ripetizioni"} · ${group.optionIds.length} ${group.optionIds.length === 1 ? "alternativa" : "alternative"} · ${supplement ? "Con supplementi" : "Senza supplementi"}`;
}

export function boxGroupIssues(group: MenuOptionGroup, options: IndividualProduct["options"]) {
  const issues: string[] = [];
  if (!group.name.trim()) issues.push("Nome del gruppo da completare.");
  if (!Number.isInteger(group.min) || !Number.isInteger(group.max) || group.min < 0 || group.max < 1 || group.max > 100 || group.min > group.max) {
    issues.push("Quantità non valide: indica un minimo non superiore al massimo, tra 1 e 100 per il massimo.");
  }
  const available = options.filter(option => group.optionIds.includes(option.id));
  if (!group.optionIds.length) issues.push("Aggiungi almeno un'alternativa.");
  if (available.length !== group.optionIds.length) issues.push("Alternative mancanti: verifica i riferimenti del gruppo.");
  if (!group.allowRepeat && group.max > available.length) issues.push("Le alternative non bastano per il massimo richiesto senza ripetizioni.");
  return issues;
}

export function BoxSummary({ product, ingredients, products = [] }: {
  product: IndividualProduct;
  ingredients: readonly IndividualIngredient[];
  products?: readonly IndividualProduct[];
}) {
  const names = new Map(ingredients.map(item => [item.id, item.name]));
  const options = new Map(product.options.map(option => [option.id, option]));
  const assigned = new Set(product.groups?.flatMap(group => group.optionIds));
  const previousOptions = product.options.filter(option => !assigned.has(option.id));
  function recipeSummary(recipe: IndividualProduct["ingredients"]) {
    return Object.entries(recipe).map(([id, units]) =>
      `${units === null ? "Quantità da verificare" : units} × ${names.get(id) || "Voce del Magazzino da verificare"}`).join(", ");
  }
  if (product.meal) {
    const catalog = new Map(products.map(item => [item.id, item]));
    const productName = (id: string) => {
      const item = catalog.get(id);
      return item && item.id !== product.id && isCatalogAlternative(item) ? item.name || "Prodotto senza nome" : "Prodotto non disponibile da verificare";
    };
    return <section className={styles.boxSummary} aria-label="Riepilogo box">
      <h4>Riepilogo box</h4>
      <p className={styles.small}>Configurazione della bozza locale. Il cliente vedrà le modifiche dopo la pubblicazione del menu.</p>
      <p><strong>Prezzo base: {Number.isFinite(product.priceCents) ? money.format(product.priceCents / 100) : "Da verificare"}</strong></p>
      <p>Sempre incluso: {(product.meal.included ?? []).map(item => `1 × ${productName(item.productId)}`).join(", ") || "Nessun contenuto fisso"}</p>
      {!product.meal.steps.length && !product.meal.included?.length && <p className={styles.boxWarning}>Aggiungi almeno un prodotto incluso o un gruppo di scelte.</p>}
      {product.meal.steps.map(step => {
        const rules = catalogStepRules(product, step);
        const resolved = step.alternatives.filter(alternative => {
          const child = catalog.get(alternative.productId);
          return child && child.id !== product.id && isCatalogAlternative(child);
        });
        return <div key={step.id} className={styles.stack}>
          <strong>{step.name || "Gruppo da completare"}</strong>
          <p>{rules.min === rules.max ? `${rules.min} scelte obbligatorie` : rules.min === 0 ? `Da 0 a ${rules.max} scelte facoltative` : `Da ${rules.min} a ${rules.max} scelte`} · {rules.allowRepeat ? "Ripetizioni consentite" : "Senza ripetizioni"} · {step.alternatives.length} alternative · {step.alternatives.some(item => item.priceCents !== 0) ? "Con supplementi" : "Senza supplementi"}</p>
          {!Number.isInteger(rules.min) || !Number.isInteger(rules.max) || rules.min < 0 || rules.max < 1 || rules.max > 100 || rules.min > rules.max
            ? <p className={styles.boxWarning}>Quantità non valide: indica un minimo non superiore al massimo, tra 1 e 100 per il massimo.</p> : null}
          {!step.alternatives.length && <p className={styles.boxWarning}>Aggiungi almeno un’alternativa.</p>}
          {!rules.allowRepeat && rules.max > resolved.length && <p className={styles.boxWarning}>Le alternative non bastano per il massimo richiesto senza ripetizioni.</p>}
          <ul>{step.alternatives.map(alternative => <li key={alternative.productId}>{productName(alternative.productId)} · {boxSupplement(alternative.priceCents)}</li>)}</ul>
        </div>;
      })}
      <p className={styles.small}>Gli eventuali supplementi si applicano a ogni unità scelta. Il totale dipende dalle scelte del cliente.</p>
    </section>;
  }
  return <section className={styles.boxSummary} aria-label="Riepilogo box">
    <h4>Riepilogo box</h4>
    <p className={styles.small}>Configurazione della bozza locale. Il cliente vedrà le modifiche dopo la pubblicazione del menu.</p>
    <p><strong>Prezzo base: {Number.isFinite(product.priceCents) ? money.format(product.priceCents / 100) : "Da verificare"}</strong></p>
    <p>Sempre incluso: {recipeSummary(product.ingredients) || "Nessun contenuto fisso"}</p>
    {(product.groups ?? []).map(group => <div key={group.id} className={styles.stack}>
      <strong>{group.name || "Gruppo da completare"}</strong>
      <p>{boxGroupRules(group, product.options)}</p>
      {boxGroupIssues(group, product.options).map(issue => <p key={issue} className={styles.boxWarning}>{issue}</p>)}
      <ul>{group.optionIds.map(id => {
        const option = options.get(id);
        return <li key={id}>{option ? <>
          {option.name || "Nome scelta da completare"} · {boxSupplement(option.priceCents)}
          {Object.keys(option.ingredients).length > 0 && <span className={styles.small}> — {recipeSummary(option.ingredients)}</span>}
          {option.removesIngredientIds?.length ? <span className={styles.small}> — Rimuove: {option.removesIngredientIds.map(reference => names.get(reference) || "Voce da verificare").join(", ")}</span> : null}
        </> : "Alternativa mancante da verificare"}</li>;
      })}</ul>
    </div>)}
    {previousOptions.length > 0 && <div>
      {product.groups && <p className={styles.boxWarning}>Scelte precedenti dal Magazzino: riconfigura la box dai prodotti del catalogo prima di pubblicare.</p>}
      <strong>Scelte precedenti</strong>
      <ul>{previousOptions.map(option => <li key={option.id}>{option.name || "Nome scelta da completare"} · {boxSupplement(option.priceCents)} — {recipeSummary(option.ingredients)}</li>)}</ul>
    </div>}
    <p className={styles.small}>Gli eventuali supplementi si applicano a ogni unità scelta. Il totale dipende dalle scelte del cliente.</p>
    {product.extraOffer && <p className={styles.small}>È presente una formula sconto extra: il prezzo finale viene calcolato nel preventivo cliente.</p>}
  </section>;
}
