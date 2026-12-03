# Contratti pubblici
Esportare da @pizzaos/domain:
```ts
interface SandwichBread { id: string; name: string; description: string; priceCents: number; available: boolean; inventoryIngredientId: string; }
interface SandwichBreadCatalog { mode: "none" | "dedicated" | "pizza"; breads: SandwichBread[]; standardBreadId?: string; }
interface SandwichProductIdentity { defaultSelections: MenuSelection[]; mealIncludedDough?: {optionId: string; priceCents: number}; }
// PublishedMenu (quindi MenuDraft): sandwichBreadCatalog?: SandwichBreadCatalog, riservato operatore.
// IndividualProduct: sandwich?: SandwichProductIdentity (solo proiezione calcolata)
// IndividualOption: sandwich?: {sourceId: string} (solo opzioni pane calcolate)
/** Senza configurazione conserva comportamento precedente. Non muta input. Genera scelta pane richiesta, standard incluso, rimozioni farciture ed extra. */
declare function materializeSandwich(product: IndividualProduct, ingredients: readonly IndividualIngredient[], catalog?: SandwichBreadCatalog, pizzaCatalog?: PizzaCatalog): IndividualProduct;
```
Default selections pubbliche e authoritative senza dose/scorte. Gruppo pane kind=dough, una scelta obbligatoria. ID opzioni stabili per fonte, diversi da extra/rimozioni. Metadati sandwich non sono metadati pizza; productType resta sandwich.
mealDefaultSelections, mealIncludedDoughOptionId, mealDoughOptions, resolveMealComposition supportano panini con configurazione. MealSelection.doughOptionId identifica anche pane panino. Forma richieste HTTP resta quella esistente. Campo sorgente assente: nessuna scelta. Sorgente non è esposta nel catalogo cliente. Proiezioni e prezzi non attendibili ricevuti dal browser non possono alterare il listino server.

## Esempi
Panino 800, pani 100 e 250, standard 100: prezzo alternativa 950; Menu 1000 + variazione 50 + alternativa =1200. Alternativa 0: singolo 700; Menu resta1050. Dedicated consuma 1 della voce selezionata; pizza usa quantità formato standard. Nessuna scelta richiede selezioni vuote. Incluso esaurito nascosto conserva riferimento economico pubblico e richiede scelta esplicita disponibile.

Descrizioni dei pani dedicati: massimo 1000 caratteri, coerente con le descrizioni delle opzioni pubbliche.
