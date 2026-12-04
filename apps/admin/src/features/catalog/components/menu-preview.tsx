import { catalogStepRules, isCatalogBundle, mealDefaultSelections, menuImagePath, productType, resolveMealComposition, resolveMenuComposition } from "@pizzaos/domain";
import type { IndividualIngredient, IndividualProduct, MenuAdminApi, MenuDraft, MenuSelection, MenuWorkspace, OutOfStockBehavior } from "@pizzaos/domain";
import Image from "next/image";
import { useEffect, useRef } from "react";
import styles from "./operational-catalog.module.css";
import { previewAlternativeAvailability, previewShortages } from "../preview-availability";
import { MenuPreviewSettings } from "./menu-preview-settings";
import { PublishedSuggestionsEditor } from "./published-suggestions-editor";

const money = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });

function recipeLabels(product: IndividualProduct, selections: readonly MenuSelection[], ingredients: ReadonlyMap<string, IndividualIngredient>): string[] {
  const resolved = resolveMenuComposition(product, selections);
  const selectedOptions = new Set(selections.map(item => item.optionId));
  const visible = new Set([...Object.keys(product.ingredients), ...product.options
    .filter(option => option.pizza?.kind === "base" && selectedOptions.has(option.id)).flatMap(option => Object.keys(option.ingredients))]);
  return Object.keys(resolved.recipe).filter(id => !product.pizza || visible.has(id)).map(id => {
    const ingredient = ingredients.get(id);
    const name = ingredient?.name ?? id;
    const preparation = product.ingredientPreparation?.[id] ?? ingredient?.preparation ?? "in_cooking";
    return preparation === "post_cooking" ? `${name} (post cottura)` : preparation === "separate" ? `${name} (a parte)` : name;
  });
}

export function MenuPreview({ menu, storeId, ingredients, focusedProductId, outOfStockBehavior, published }: {
  menu: MenuDraft;
  storeId: string;
  ingredients: readonly IndividualIngredient[];
  focusedProductId?: string;
  outOfStockBehavior?: OutOfStockBehavior;
  published?: { api: MenuAdminApi; workspace: MenuWorkspace; onSaved: (workspace: MenuWorkspace) => void; onDirtyChange: (productId: string, dirty: boolean) => void };
}) {
  const focusedProduct = useRef<HTMLElement>(null);
  useEffect(() => {
    focusedProduct.current?.focus();
    focusedProduct.current?.scrollIntoView?.({ block: "center" });
  }, [focusedProductId, menu]);
  const ingredientsById = new Map(ingredients.map(ingredient => [ingredient.id, ingredient]));
  const describedProducts = menu.products.map(product => ({ ...product,
    foodIngredients: [...new Set([Object.keys(product.ingredients), ...product.options.map(option => Object.keys(option.ingredients))].flat())].flatMap(id => {
      const ingredient = ingredientsById.get(id);
      return ingredient ? [{ id, name: ingredient.name, food: ingredient.food }] : [];
    })
  }));
  const products = new Map(describedProducts.map(product => [product.id, product]));
  const sections = menu.sections.filter(section => section.hidden !== true || Boolean(focusedProductId && section.productIds.includes(focusedProductId)));
  if (focusedProductId && products.has(focusedProductId) && !sections.some(section => section.productIds.includes(focusedProductId))) {
    sections.push({ id: "ingredient-usage-target", name: menu.name, productIds: [focusedProductId] });
  }
  return <section className={styles.preview} aria-label="Anteprima menu">
    <MenuPreviewSettings key={`${storeId}:${menu.id}`} menu={menu} />
    {menu.kitchenNotice && <p>{menu.kitchenNotice}</p>}
    {sections.length === 0 && <p>Il menu non contiene categorie visibili.</p>}
    {sections.map(section => <section key={section.id} className={styles.stack} aria-label={section.name}>
      <h4>{section.name}</h4>
      {section.description && <p>{section.description}</p>}
      {section.productIds.length === 0 && <p className={styles.small}>Nessun prodotto nella sezione.</p>}
      {section.productIds.map(id => {
        const product = products.get(id);
        if (!product) return null;
        const shortages = previewShortages(product, describedProducts, ingredients, outOfStockBehavior === "allow");
        const options = new Map(product.options.map(option => [option.id, option]));
        const { composition } = isCatalogBundle(product)
          ? resolveMealComposition(product, [], describedProducts)
          : resolveMenuComposition(product, product.pizza?.defaultSelections ?? product.sandwich?.defaultSelections ?? []);
        const recipe = isCatalogBundle(product) ? [...new Set((product.meal?.included ?? []).flatMap(item => {
          const child = products.get(item.productId);
          return child && !isCatalogBundle(child) ? recipeLabels(child, mealDefaultSelections(child), ingredientsById) : [];
        }))] : recipeLabels(product, product.pizza?.defaultSelections ?? product.sandwich?.defaultSelections ?? [], ingredientsById);
        return <article key={id} className={styles.productPreview} tabIndex={focusedProductId === id ? -1 : undefined}
          ref={focusedProductId === id ? focusedProduct : undefined}>
          {product.imageId && <Image src={menuImagePath(storeId, product.imageId)} alt="" width={96} height={96} unoptimized />}
          <div className={styles.productPreviewBody}>
            <strong>{product.name || "Prodotto senza nome"}</strong>
            {product.description && <p>{product.description}</p>}
            {recipe.length > 0 && <p className={styles.small}>{recipe.join(", ")}</p>}
            {product.extraOffer && <p className={styles.small}>Fino a {product.extraOffer.quota} extra al −{product.extraOffer.percent}%</p>}
            <details>
              <summary>Dettagli e scelte</summary>
              <div className={styles.stack}>
              <strong>Allergeni</strong>
              {composition.contains.length > 0 && <p className={styles.small}>Contiene {composition.contains.join(", ")}</p>}
              {composition.mayContain.length > 0 && <p className={styles.small}>Può contenere {composition.mayContain.join(", ")}</p>}
              {!composition.foodComplete && <p className={styles.small}>Allergeni da verificare</p>}
              {published && <PublishedSuggestionsEditor key={`${storeId}:${menu.id}:${product.id}`} api={published.api} storeId={storeId}
                workspace={published.workspace} productId={product.id} onSaved={published.onSaved} onDirtyChange={published.onDirtyChange} />}
              {!product.pizza && (product.groups ? product.groups.map(group => <div key={group.id}>
                <p><strong>{group.name}</strong><span className={styles.small}> · {group.min === group.max ? `${group.min} richieste` : `${group.min}–${group.max} scelte`}</span></p>
                <ul>{group.optionIds.map(optionId => {
                  const option = options.get(optionId);
                  return option && <li key={optionId}>{option.name} · {money.format(option.priceCents / 100)}</li>;
                })}</ul>
              </div>) : <ul>{product.options.map(option => <li key={option.id}>{option.name} · {money.format(option.priceCents / 100)}</li>)}</ul>)}
              </div>
            </details>
            {product.meal && <details><summary>{productType(product) === "box" ? "Mostra contenuto box" : "Mostra fasi"}</summary>
              {Boolean(product.meal.included?.length) && <p>Sempre incluso nella box: {product.meal.included?.map(item => products.get(item.productId)?.name ?? "Prodotto non disponibile").join(", ")}</p>}
              {product.meal.steps.map(step => {
                const rules = catalogStepRules(product, step);
                return <div key={step.id}><p><strong>{step.name}</strong>{productType(product) === "box" && <span className={styles.small}> · {rules.min === rules.max ? `${rules.min} richieste` : `${rules.min}–${rules.max} scelte`} · {rules.allowRepeat ? "Ripetizioni consentite" : "Senza ripetizioni"}</span>}</p>
                  <ul>{step.alternatives.map(alternative => {
                    const child = products.get(alternative.productId);
                    const availability = previewAlternativeAvailability(product, step, alternative.productId,
                      describedProducts, ingredients, outOfStockBehavior === "allow");
                    return <li key={alternative.productId}>{child?.name ?? "Prodotto non disponibile"} · {alternative.priceCents > 0 ? "+" : ""}{money.format(alternative.priceCents / 100)}{productType(product) === "box" && " per unità"}
                      {child && !availability.available && <span className={styles.previewShortageLabel}> · {availability.label}</span>}
                    </li>;
                  })}</ul>
                </div>;
              })}
            </details>}
            {shortages.length > 0 && <details className={styles.previewShortage}>
              <summary>{shortages.some(reason => reason.ingredients.length > 0) ? "Esaurito" : "Non disponibile"}</summary>
              <div>{shortages.map((reason, index) => <div key={index}>
                <p>{reason.label}</p>
                {reason.details && <ul>{reason.details.map(detail => <li key={detail}>{detail}</li>)}</ul>}
                {reason.ingredients.length > 0 && <ul>{reason.ingredients.map(ingredient => <li key={ingredient.id}>
                  Magazzino: {ingredient.name} · Scorta 0
                </li>)}</ul>}
              </div>)}</div>
            </details>}
          </div>
          <strong>{!product.pizza && !product.sandwich && product.groups?.some(group => group.min > 0) && "Base "}{money.format(product.priceCents / 100)}</strong>
        </article>;
      })}
    </section>)}
  </section>;
}
