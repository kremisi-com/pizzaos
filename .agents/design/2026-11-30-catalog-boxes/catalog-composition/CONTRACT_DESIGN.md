# Contratti pubblici

Entry dominio: `@pizzaos/domain`. Le firme seguenti sono stub, non implementazione.

```ts
interface MealStep {
  id: string; name: string;
  alternatives: { productId: string; priceCents: number }[];
  min?: number; max?: number; allowRepeat?: boolean;
}
interface MealSelection {
  stepId: string; productId: string; removedIngredientIds: string[]; notes: string;
  quantity?: number;
}
// IndividualProduct.meal:
// { steps: MealStep[]; included?: { productId: string }[] }
// quantity assente = 1; regole assenti = min/max 1, ripetizioni false.
// Menu impone 1/1/false anche se vengono fornite regole differenti (non valide).
declare function resolveMealComposition(
  product: IndividualProduct, selections: readonly MealSelection[],
  products: readonly IndividualProduct[]
): ResolvedMenuComposition;
declare function isCatalogBundle(product: IndividualProduct): boolean;
declare function catalogStepRules(product: IndividualProduct, step: MealStep): {
  min: number; max: number; allowRepeat: boolean;
};
declare function isCatalogAlternative(product: IndividualProduct): boolean;
```

`resolveMealComposition` è condiviso da Box/Menu. `valid=false` per composizioni non valide; restituisce anteprima a prezzo base + quantità × variazione, ricetta aggregata, allergeni uniti. Non somma i prezzi singoli. `composition.mealSteps` contiene una voce per coppia gruppo/prodotto, con `quantity?: number` e `priceCents` come variazione per unità, ricetta della singola unità nel dettaglio. Inclusi fissi hanno `stepId` stabile `included:<productId>`, nome `Sempre incluso nella box`, quantità 1 e variazione 0. Almeno un gruppo o un incluso è necessario per una Box valida. Nessuna ricetta/opzione propria su Box/Menu configurati dal catalogo.

API HTTP e servizio rimangono quelli esistenti (`createOrderingService`, `buildOrderingApp`, `createGroupOrderingService`): campi esistenti `mealSelections` estesi con quantità. Duplicati stessa coppia stepId/productId rifiutati, prodotti diversi nello stesso gruppo Box ammessi, limiti 30 gruppi e 100 selezioni, quantità 1..100. Bozze incomplete salvabili, pubblicazione valida riferimenti e regole. Vecchie Box senza `meal` conservabili in bozza ma non pubblicabili/ordinabili.

Admin: confine esistente `MenuProductForm({storeId, product, products, sections, ingredients, onChange, ...})`, `MenuDraftEditor` invariati. Box espone `Sempre incluso nella box` con prodotti, `Scelte del cliente`, `Aggiungi gruppo di scelte`, campi `Nome gruppo`, `Quantità richieste` (Quantità esatta/Intervallo), `Quantità esatta` o `Quantità minima`/`Quantità massima`, `Consenti più unità della stessa scelta`. Selezione prodotti con `Cerca prodotti`, checkbox nome prodotto, `Variazione <nome> in euro`. Riepilogo `Riepilogo box`. Menu mantiene etichette e percorso esistenti. Nuove Box hanno `meal: {steps: [], included: []}`. Vecchie Box: avviso e comando `Riconfigura dai prodotti del catalogo`, conferma esplicita prima di sostituire contenuto.

Client: confine esistente `MenuLineEditor` da `features/menu`, e `MealConfigurationDialog` pubblico invariati; nuovo `BoxConfigurationDialog` dalla feature customization ha gli stessi props del configuratore Menu. Gruppi mostrano alternative e quantità; pulsanti con nomi accessibili `Aumenta <nome>`, `Diminuisci <nome>` nei gruppi ripetibili, checkbox nei gruppi non ripetibili e azione `Personalizza Scelta: <gruppo> — <prodotto>`. Conferma finale `Aggiungi al carrello`/`Aggiorna scelta`/`Conferma modifica`. Personalizzazione usa scheda esistente, azione per Box `Aggiungi alla box`. `mealSelections` contiene quantità esplicita per Box. UI non cambia i nomi del catalogo.

I test devono usare solo i contratti pubblici e confini osservabili. È consentito leggere la sola infrastruttura di test esistente per fixture/API setup e configurazione, non sorgenti implementativi della modifica.
