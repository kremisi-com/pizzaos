# Contratto pubblico

Le feature ricevono port o versioni di invalidazione dalla composition; non importano service o composition interna. Browser beforeunload usa prompt nativo; navigazione interna usa window.confirm('Ci sono modifiche non ancora salvate. Vuoi uscire comunque?') solo se dirty/saving/failed. Questa frase implementa l'avviso richiesto, non rinomina pagine o etichette esistenti. Export generico @pizzaos/realtime createUpdatesController definito nel contratto realtime. Aggiornamento di scope dispone il precedente. Signal revision distinta invalida solo consumer pertinenti. Clock/debounce/simulazioni POC non vengono rimossi come fossero polling.

La superficie pubblica admin `features/individual-ordering` esporta `StoreConfiguration`. Per il Profilo riceve `store: IndividualStore`, `isNew: false`, `section: 'profile'`, `busy: boolean`, `onSearchAddress: StoreAddressApi['searchStoreAddresses']` e `onSave(draft: IndividualStore, original: IndividualStore, addressConfirmation?: string): Promise<IndividualStore | boolean | void>`. Il servizio restituisce l'oggetto canonico con `configurationRevision` opaca e `orderSchedule.revision` numerica; la callback successiva usa quella base per modifiche già accodate e nuove interazioni. I valori del calendario restano quelli modificati dall'utente. Fixture indipendente: sede `roma`, configurazione e settimana con revisione nota, risposta canonica con revisione incrementata e seconda modifica prima del completamento del ciclo di aggiornamento UI. Verificare anche un rifiuto esplicito della callback per conflitto esterno, senza perdere la bozza. Le forme della settimana e il conflitto API sono nel contratto storico `2026-11-23-order-calendar/calendar/CONTRACT_DESIGN.md`; le regole correnti di autosave sono in `flows/store-configuration.md`.

Fixture pubblica minima per il test indipendente:

```ts
const store: IndividualStore = {
  id: 'roma', name: 'Roma', latitude: 41.9, longitude: 12.5,
  acceptingOrders: true, ingredients: [], products: [], slots: [], deliveryBands: [],
  configurationRevision: 'config-5',
  orderSchedule: { revision: 5, days: Array.from({ length: 7 }, (_, i) => ({
    weekday: i + 1, windows: [{ startMinute: 660, endMinute: 720, capacity: 5 }]
  })) }
};
```

Il controllo numerico ha nome accessibile `Massimo ordini, Lunedì 11:00–12:00` (analogamente gli altri giorni); il pulsante `Applica a tutta la settimana` copia il giorno scelto. Testi e numeri salvano all'uscita dal campo, pulsanti e selezioni immediatamente. Una risposta canonica può restituire lo stesso oggetto inviato con `configurationRevision: 'config-6'` e `orderSchedule.revision: 6`. La seconda chiamata deve usare revisione 6 e conservare le modifiche dell'utente. Con `onSave` che restituisce `false` o rigetta la Promise, la bozza resta visibile e appare `Riprova salvataggio`, senza un ulteriore invio autonomo. Non occorrono provider realtime o callback private per provare questa superficie pubblica.

## Ingredienti dell'impasto nella proiezione pubblica

Le firme `materializePizzaMenu(draft: MenuDraft): MenuDraft` e `resolveMenuComposition(product: IndividualProduct, selections: readonly MenuSelection[]): ResolvedMenuComposition` restano quelle pubbliche di `@pizzaos/domain`. `PizzaProductIdentity` espone `inventoryMode?: 'dough-format'`: descrive il modello della composizione, senza dosi o scorte. Un catalogo con lo stesso `inventoryMode` produce prodotti con quel modello; il campo manca per le ricette precedenti. La composizione pubblica omette la voce di Magazzino scelta dall'elenco `composition.ingredients`, conservando `composition.contains` e `composition.mayContain`. Le quantità del formato restano omesse nel catalogo cliente.

Fixture pubblica minima indipendente, con i riferimenti già proiettati e senza dosi:

```ts
const product: IndividualProduct = {
  id: 'pizza-magazzino', name: 'Pizza magazzino', description: '',
  priceCents: 700, available: true, allergens: [], ingredients: {},
  baseIngredientIds: ['pomodoro-stock'],
  foodIngredients: [
    { id: 'pomodoro-stock', name: 'Pomodoro', food: { contains: [], mayContain: [] } },
    { id: 'panetto-integrale', name: 'Panetto integrale', food: { contains: ['Glutine'], mayContain: ['Sesamo'] } }
  ],
  pizza: { kind: 'taste', sourceId: 'pizza-magazzino', inventoryMode: 'dough-format', defaultSelections: [] },
  options: [
    { id: 'dough', name: 'Integrale', priceCents: 100, ingredients: {}, ingredientIds: ['panetto-integrale'], pizza: { kind: 'dough', sourceId: 'integrale' } },
    { id: 'format', name: 'Maxi', priceCents: 200, ingredients: {}, ingredientIds: [], pizza: { kind: 'format', sourceId: 'maxi' } }
  ],
  groups: [
    { id: 'dough', name: 'Impasto', kind: 'dough', min: 1, max: 1, optionIds: ['dough'] },
    { id: 'format', name: 'Formato', kind: 'format', min: 1, max: 1, optionIds: ['format'] }
  ]
};
```

Con selezioni `dough` e `format`, quantità 1 ciascuna: composizione valida, prezzo 1000, ingredienti visibili solo Pomodoro, Glutine/Sesamo conservati. Con un nome di Magazzino diverso l'esito non cambia. Per una ricetta precedente senza `inventoryMode`, ingredienti ordinari dell'impasto continuano a comparire. Per la versione server dello stesso modello, formato `doughQuantity: 3` e ricetta impasto `{ 'panetto-integrale': 1 }` producono consumo 3 e pomodoro 1, indipendentemente dalla visibilità. La fixture di materializzazione può usare un catalogo minimale con un impasto riferito al panetto, un formato e un gusto; nessun requisito di pubblicazione o UI è implicito nella pura proiezione.

```ts
const draft: MenuDraft = {
  id: 'menu-impasti', name: 'Menu impasti', products: [],
  sections: [{ id: 'pizze', name: 'Pizze', productIds: ['pizza-magazzino'] }],
  pizzaCatalog: {
    inventoryMode: 'dough-format',
    defaults: { doughId: 'integrale', baseId: '', formatId: 'maxi' },
    doughs: [{ id: 'integrale', name: 'Integrale', description: '', priceCents: 0,
      available: true, ingredients: {}, inventoryIngredientId: 'panetto-integrale' }],
    formats: [{ id: 'maxi', name: 'Maxi', description: '', priceCents: 0,
      available: true, ingredients: {}, doughQuantity: 3 }],
    bases: [],
    toppings: [{ id: 'pomodoro', name: 'Pomodoro', description: '', priceCents: 0,
      available: true, category: 'Ingredienti', ingredients: { 'pomodoro-stock': 1 } }],
    tastes: [{ id: 'pizza-magazzino', name: 'Pizza magazzino', description: '',
      priceCents: 700, available: true, standardDoughId: 'integrale', standardBaseId: '',
      standardFormatId: 'maxi', doughIds: ['integrale'], baseIds: [], formatIds: ['maxi'],
      toppingIds: [], includedToppingIds: ['pomodoro'] }],
    formulas: []
  }
};
```

La pura materializzazione restituisce un prodotto pizza con `inventoryMode: 'dough-format'` nella propria identità; le sue `defaultSelections` sono accettate dal risolutore. La ricetta risultante ha panetto 3 e pomodoro 1, senza mutare `draft`. Questa fixture non richiede un servizio o un operatore.

