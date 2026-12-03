# Port proposto, da approvare prima dell'implementazione

Tipi richiamati: IndividualIngredient e IndividualStore dal contratto domain esistente. Omissione = campo non modificato; null è un valore esplicito dove ammesso. La configurazione extra commerciale esclude order: l'ordine usa un comando separato.

```ts
type ExpectedChange<T> = { expected: T; value: T };
type ExtraDetails = Omit<NonNullable<IndividualIngredient['extra']>, 'order'>;
interface IngredientChanges {
  name?: ExpectedChange<string>;
  stock?: ExpectedChange<number | null>;
  food?: ExpectedChange<IndividualIngredient['food']>;
  extra?: ExpectedChange<ExtraDetails | undefined>;
}
interface InventoryApi {
  /** Legge dati operatore correnti, soggetti ai permessi della sede. */
  inventory(storeId: string): Promise<IndividualIngredient[]>;
  /** Tutti i campi attesi devono coincidere; scrittura interamente atomica. */
  updateIngredient(storeId: string, ingredientId: string,
    changes: IngredientChanges): Promise<IndividualIngredient>;
  /** ID già presente rifiutato, nessuna sovrascrittura. */
  createIngredient(storeId: string, ingredient: IndividualIngredient): Promise<IndividualIngredient>;
  /** Batch atomico, non modifica i dati commerciali degli extra. */
  orderExtras(storeId: string, changes: readonly {
    ingredientId: string; expected: number | null; value: number;
  }[]): Promise<IndividualIngredient[]>;
}
```

Per il trasporto HTTP definire uno schema JSON esplicito per cancellare valori opzionali (null nel contratto wire), senza affidarsi a undefined serializzato. food mancante e liste vuote seguono la normalizzazione corrente dichiarata; gli esempi di equivalenza vanno fissati prima dei test.

Precondizioni: operatore autorizzato, ingredienti esistenti per update/batch, almeno un campo ammesso, input valido. Valori attesi confrontati semanticamente nel server. Postcondizioni: campi estranei conservati; risposta canonica; riserve protette; eventi dopo commit. Errori: forbidden/unauthorized, not_found, invalid_input, revision_conflict e inventory_changed secondo semantica corrente. Il conflitto non scrive parzialmente.

IngredientRemovalApi resta il contratto di rimozione. Il salvataggio del Profilo deve avere un contratto che escluda ingredienti; creare una sede resta separato. Gli endpoint e lo schema completo del Profilo vanno definiti nell'incremento prima di implementare i test: la migrazione non è completa finché un writer completo può ripristinare il Magazzino. Nessun nuovo campo operatore esposto ai clienti.
