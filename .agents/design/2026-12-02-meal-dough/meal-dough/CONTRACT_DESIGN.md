# Contratti pubblici

`MealSelection` aggiunge `doughOptionId?: string`: ID dell'opzione impasto della pizza figlia, non ID Magazzino. Omissione conserva l'automatismo precedente. Presenza richiede pizza e appartenenza al gruppo Impasto consentito. Il servizio non accetta prezzi dal browser.

`resolveMealComposition` conserva firma e risultato: applica il supplemento alla variazione per unità in `composition.mealSteps[].priceCents`, conserva l'opzione scelta e il supplemento in `composition.mealSteps[].composition.choices`, aggiorna ricetta e allergeni. Scelta invalida -> `valid: false`.

Nuovi helper pubblici:

```ts
/** Impasto incluso consigliato/standard, anche se indisponibile. */
declare function mealIncludedDoughOptionId(product: IndividualProduct): string | undefined;
/** Opzioni impasto consentite con supplemento rispetto all'incluso; disponibili e indisponibili conservate. */
declare function mealDoughOptions(product: IndividualProduct): { optionId: string; name: string; priceCents: number; available: boolean }[];
/** Almeno una composizione valida per questa fase del Menu/Box genitore, isolando fase e quantità 1. Non modifica la scelta; ignora le altre fasi incomplete. */
declare function mealChoiceAvailable(product: IndividualProduct, selection: MealSelection, products: readonly IndividualProduct[]): boolean;
```

`priceCents` di `mealDoughOptions` è il supplemento non negativo per unità. Non-pizza -> lista vuota e nessun incluso. Opzione fuori gruppo, indisponibile o riferimento incluso mancante non deve produrre una composizione valida.

La proiezione pubblica `PizzaProductIdentity.mealIncludedDough?: {optionId: string; priceCents: number}` conserva il riferimento economico incluso quando l'opzione esaurita viene nascosta dalla policy della sede. Il prezzo è relativo allo stesso standard delle opzioni. Non rende disponibile l'impasto nascosto e non altera il configuratore della pizza singola; senza opzione e senza metadato il riferimento resta invalido.

Esempi: incluso Integrale (listino +100), Classico (+0) -> supplemento 0; Speciale (+250) -> 150. Se Integrale esaurito, selezione omessa invalida; Speciale esplicito valido se la ricetta è disponibile. Contenuto fisso Box continua a usare l'incluso automatico.
