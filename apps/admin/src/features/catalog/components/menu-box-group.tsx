import { isCatalogAlternative } from "@pizzaos/domain";
import type { IndividualProduct, OrderingMenuSection } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { useId, useRef, useState } from "react";
import { MenuMealFields } from "./menu-meal-fields";
import styles from "./operational-catalog.module.css";

export function BoxCatalogFields({ product, products, sections, onChange }: {
  product: IndividualProduct; products: readonly IndividualProduct[];
  sections: readonly OrderingMenuSection[]; onChange: (change: Partial<IndividualProduct>) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const optionsId = useId();
  const included = product.meal?.included ?? [];
  const allowed = products.filter(item => item.id !== product.id && isCatalogAlternative(item));
  const names = new Map(allowed.map(item => [item.id, item.name || "Prodotto senza nome"]));
  const matching = allowed.filter(item => item.name.toLocaleLowerCase("it-IT").includes(search.trim().toLocaleLowerCase("it-IT")));
  function toggle(productId: string, checked: boolean) {
    const remaining = included.filter(item => item.productId !== productId);
    onChange({ meal: { steps: product.meal?.steps ?? [], included: checked ? [...remaining, { productId }] : remaining } });
  }
  function close() { setOpen(false); trigger.current?.focus(); }

  if (!product.meal) return <section className={styles.stack} aria-label="Configurazione Box precedente">
    <p className={styles.boxWarning}>Questa box usa ancora il Magazzino. Riconfigura il contenuto con i prodotti del catalogo prima di pubblicarla. I dati precedenti restano conservati fino alla conferma.</p>
    {!confirming ? <div><Button type="button" variant="secondary" onClick={() => setConfirming(true)}>Riconfigura dai prodotti del catalogo</Button></div> : <div className={styles.inner}>
      <p>La riconfigurazione sostituisce contenuto fisso e scelte precedenti con una composizione vuota dal catalogo. Nome, descrizione, prezzo, foto e abbinamenti si conservano.</p>
      <div className={styles.actions}>
        <Button type="button" onClick={() => { onChange({ meal: { steps: [], included: [] }, ingredients: {}, options: [], groups: undefined, extraOffer: undefined, food: undefined, allergens: [] }); setConfirming(false); }}>Conferma riconfigurazione</Button>
        <Button type="button" variant="ghost" onClick={() => setConfirming(false)}>Annulla</Button>
      </div>
    </div>}
  </section>;

  return <>
    <fieldset className={styles.inner}>
      <legend>Sempre incluso nella box</legend>
      <p className={styles.small}>Seleziona i prodotti del catalogo inclusi in ogni box: una unità per voce. Il prezzo è quello della box.</p>
      <div className={styles.ingredientSelect} onKeyDown={event => {
        if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); close(); }
      }}>
        <button ref={trigger} type="button" className={styles.selectTrigger} aria-label="Seleziona prodotti per Sempre incluso nella box"
          aria-expanded={open} aria-controls={open ? optionsId : undefined} onClick={() => setOpen(value => !value)}>
          <span>{included.length ? included.map(item => names.get(item.productId) ?? "Prodotto non disponibile").join(", ") : "Seleziona prodotti"}</span><span aria-hidden="true">⌄</span>
        </button>
        {included.length > 0 && <div className={styles.chips}>{included.map(item => <button key={item.productId} type="button"
          aria-label={`Rimuovi ${names.get(item.productId) ?? "Prodotto non disponibile"} dal contenuto incluso`} onClick={() => toggle(item.productId, false)}>
          {names.get(item.productId) ?? "Prodotto non disponibile"} ×
        </button>)}</div>}
        {open && <div id={optionsId} className={styles.ingredientOptions}>
          <label>Cerca prodotti inclusi<input type="search" value={search} onChange={event => setSearch(event.target.value)} /></label>
          {matching.map(item => <label className={styles.check} key={item.id}><input type="checkbox" checked={included.some(value => value.productId === item.id)}
            onChange={event => toggle(item.id, event.target.checked)} />{item.name || "Prodotto senza nome"}</label>)}
          {!allowed.length ? <p>Aggiungi prima una pizza con ricetta, un panino o un prodotto al catalogo.</p> : !matching.length && <p>Nessun prodotto trovato.</p>}
          <Button type="button" variant="ghost" onClick={close}>Chiudi prodotti inclusi</Button>
        </div>}
      </div>
    </fieldset>
    {!included.length && <p className={styles.small}>Nessun contenuto fisso: il contenuto può dipendere interamente dalle scelte del cliente.</p>}
    <MenuMealFields product={product} products={products} sections={sections} onChange={onChange} />
  </>;
}
