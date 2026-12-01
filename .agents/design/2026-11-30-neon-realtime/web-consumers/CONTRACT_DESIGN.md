# Contratto pubblico

Le feature ricevono port o versioni di invalidazione dalla composition; non importano service o composition interna. Browser beforeunload usa prompt nativo; navigazione interna usa window.confirm('Ci sono modifiche non ancora salvate. Vuoi uscire comunque?') solo se dirty/saving/failed. Questa frase implementa l'avviso richiesto, non rinomina pagine o etichette esistenti. Export generico @pizzaos/realtime createUpdatesController definito nel contratto realtime. Aggiornamento di scope dispone il precedente. Signal revision distinta invalida solo consumer pertinenti. Clock/debounce/simulazioni POC non vengono rimossi come fossero polling.

## Carta personale del gruppo e aggiornamenti concorrenti

Il port pubblico `GroupOrderingApi` (`@pizzaos/domain`) espone `read`, `payShare` e `reconcileShare`; le risposte `GroupPaymentResult` contengono `group: GroupSnapshot`, `payment: GroupSharePayment` e l'eventuale `clientSecret`. La schermata pubblica del carrello condiviso riceve questi port e `refreshVersion`. `IndividualStripeFields`, pubblico di `features/individual-ordering`, espone `onReady(confirm: ConfirmIndividualPayment | null)`, con `ConfirmIndividualPayment = (clientSecret: string) => Promise<void>`. La callback è legata ai campi sicuri correnti e diventa indisponibile quando questi vengono smontati.

Esempio osservabile: l'utente compila i campi carta e conferma la quota 150. Una `read` già in volo termina mentre `payShare` attende: restituisce la stessa quota `requires_action` con revisione successiva. `payShare` restituisce poi il suo segreto di conferma. La conferma continua sui campi già compilati fino alla risoluzione (anche 3DS), poi `reconcileShare` espone l'esito canonico. Deve esistere una sola creazione della quota. La stessa garanzia vale quando `reconcileShare` del recupero restituisce il segreto per quella quota e quando l'utente accetta esplicitamente un importo aggiornato. Si possono usare port differiti e un sostituto dei campi sicuri che rilevi montaggio/smontaggio e identità della propria callback: nessuna API privata della schermata o provider reale è necessario per questa prova indipendente.

## Idratazione del carrello demo

La superficie pubblica POC `CartScreen()` non riceve props; usa il port `ClientApiContract` tramite il provider del client. `getCart` e `getCatalog` restituiscono rispettivamente il carrello persistito e i prodotti che consentono di mostrarne i nomi leggibili. La superficie operativa `IndividualCartScreen` resta separata e non appartiene a questo caso.

Fixture osservabile: in un browser con una riga di carrello e quantità conservate, generare il markup server senza `window` e poi idratarlo nel browser che possiede quello storage. Il port carrello restituisce quelle stesse righe. Il risultato deve mostrare i dati conservati e non chiamare `hydrateRoot` `onRecoverableError` per divergenza tra markup server/client. Una Promise differita del port permette di distinguere l'idratazione dal successivo caricamento. Non occorre leggere stato React interno o imporre la forma dell'inizializzazione: confrontare errore di idratazione, DOM finale e dati persistiti invariati. Sono ammessi fixture e contratti pubblici del carrello e un port iniettato o sostituito attraverso la sua superficie pubblica.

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


## Conferma carta individuale con rilettura concorrente

La superficie pubblica `IndividualOrderingScreen` dell'entry `features/individual-ordering` riceve `api: IndividualApi`, `view: 'checkout'` e `refreshVersion?: number`. I contratti di `IndividualApi`, `IndividualCart`, `IndividualOrder`, quote e draft appartengono a `@pizzaos/domain` e all'entry pubblico della feature. La schermata usa lo stesso draft operativo persistito ed espone i comandi italiani esistenti per verifica e conferma; nessuna etichetta nuova.

Caso: utente autenticato, carrello verificato e carta compilata. L'utente conferma; mentre `checkout` è differito, una nuova lettura `orders` restituisce lo stesso ordine pending_payment/processing; poi checkout risponde con ordine requires_action e clientSecret. I campi compilati devono essere ancora quelli usati dalla callback di conferma. Una successiva lettura requires_action durante il 3DS non li sostituisce; un esito paid permette poi la normale conferma finale. Verificare anche la variante requires_action già presente prima della risposta checkout e il recupero esplicito dello stesso pagamento. Una sola creazione ordine; niente omissione silenziosa della conferma e niente dati carta/clientSecret nello storage.

Sono ammessi port differiti e un sostituto della capability sicura che renda osservabili identità, montaggio/smontaggio e testo compilato dall'utente, come nei test indipendenti delle quote. Il test usa soltanto entry e contratti pubblici; nessun accesso allo stato React interno, implementazione o INTERNAL_DESIGN. Fixture e test precedenti indipendenti possono fornire soltanto forme pubbliche dei dati.
