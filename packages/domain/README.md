# @pizzaos/domain

`pilotOrigins` descrive le coppie di origini esatte per il browser.
`RestaurantPlatformOverview.releaseTarget` distingue il rilascio tecnico
dall'ambiente commerciale. I nomi pilot e sandbox sono riservati.

ExecutionState include Planning per Vision e Roadmap del pilota. TaskDelegation
descrive la parte umana e quella delegabile degli incarichi del foglio.
ExecutionChange
espone soltanto i comandi del lettore designato. Le attestazioni del publisher
restano sul contratto privato del servizio.

`RestaurantPlatformOverview.environment` indica l’ambiente commerciale delle sedi locali. L’omissione indica assenza di classificazione commerciale. Solo la produzione può affiancare le demo sandbox autorizzate in `commercialStores`. La prova del canone è indipendente dall’ambiente.

`PlatformIntegrationsApi` definisce registro estendibile, modalità per ambiente e patch expected/value superadmin, senza segreti. `PhoneVerificationApi` avvia/legge/controlla richieste SMS/WhatsApp; approvazione e commit contatto sono distinti. Lo stato terminale `superseded` indica una prova sostituita da una nuova richiesta, non più controllabile o consumabile. Contatto e profilo espongono canali/stato e accettano la prova per il cambio telefono. [Flusso proprietario](../../.agents/product-definition/flows/platform-integrations.md).

`StorePromotionsAdminApi` e `StorePromotionsClientApi` distinguono offerte editoriali e attivazioni dai coupon di `PromotionsApi`. Patch expected/value della bozza, pubblicazione/sospensione revisionate, riordino atomico; `IndividualLine.promotionActivationId` conserva soltanto il riferimento della singola unità. Contesti pubblici/attivati espongono configurazione ammessa, mai autorità economica browser. [Flusso proprietario](../../.agents/product-definition/flows/promotions-and-loyalty.md#promozioni-attivabili-della-sede).

`CustomerProfileApi` espone `CustomerAccountProfile` (distinto dal profilo demo), scritture expected/value su nome, telefono, nascita e rubrica fiscale. `CustomerContactApi.save` può ricevere `expectedPhone`, usato dal completamento login per non sovrascrivere una modifica del profilo. `CustomerEngagementApi` e `CustomerMarketingApi` definiscono preferenze promozionali per sede, coupon visibili, directory e campagne/compleanno. `PromotionCoupon.public/customerIds` distinguono pubblicità e destinatari. `CustomerMembershipApi` e `CustomerPlansAdminApi` definiscono offerte, acquisto/recupero, rinnovo, pubblicazione e rimborso; i termini acquistati sono snapshot. RequestId per creazioni/operazioni, revisioni per bozze, clientSecret solo effimero. [Flusso proprietario](../../.agents/product-definition/flows/customer-profile.md).

`IngredientPreparation` distingue `in_cooking`, `post_cooking`, `separate`. `IndividualIngredient.preparation` omesso equivale a In cottura; `IndividualProduct.ingredientPreparation` e `PizzaEntry.ingredientPreparation` sono deroghe per ID ingrediente, preservate dalla materializzazione. `IngredientChanges.preparation` usa expected/value per campo. `PublishedProductSuggestionsMutation` aggiorna soltanto impasto consigliato e abbinamenti della pubblicazione identificata, con expected per campo: omissione conserva, null rimuove l'impasto, [] rimuove gli abbinamenti. `MenuAdminApi.updatePublishedSuggestions` è la capability operativa opzionale sugli adapter; validazione, permessi, riferimenti e transazioni appartengono al servizio. Impasto consigliato sul pubblicato è vietato per pizze referenziate da Menu/Box. [Flusso proprietario](../../.agents/product-definition/flows/menu-ordering.md#preparazione-degli-ingredienti-e-suggerimenti-sul-pubblicato).

`MenuImageGenerationApi` definisce avvio idempotente (`requestId`), lettura e recupero dell'ultima generazione per prodotto e contesto. `draftId` vale l'ID della bozza o `published:<menuId>` per il menu pubblicato corrente. `MenuAdminApi.imageGeneration` è una capability opzionale; i DTO espongono stato e riferimento dell'anteprima privata, senza prompt o credenziali. Il servizio possiede generazione e persistenza; l'applicazione della foto usa il salvataggio della bozza o la modifica puntuale del menu pubblicato. [Flusso corrente](../../.agents/product-definition/flows/menu-ordering.md#generazione-delle-foto-del-catalogo).

`IngredientRemovalApi` espone anteprima e conferma dell'eliminazione di una voce del Magazzino. `IngredientRemovalPlan` contiene revisione opaca, ingrediente, sostituti ammessi e target distinti per menu/prodotto o componente condiviso; `replacementOnly` impone la sostituzione di un collegamento impasto. `IngredientRemovalRequest` riporta la revisione e una scelta esplicita per ogni target (`null` rimuove il riferimento). La trasformazione e la persistenza appartengono al servizio checkout.

Per le deleghe miste, `preparationOnly` indica la sola preparazione locale
indipendente con conferma umana ricevuta. `waiting` riguarda l'avvio
delegato, mentre `task.dependencies` nel rapporto conserva le condizioni
di chiusura. Solo il servizio assegna questa modalità.

## Purpose

Owns shared domain types and constants used across all PizzaOS surfaces.

## Ownership

This package owns:

- shared domain-level type contracts
- shared domain constants
- deterministic domain helpers for simulation-safe behavior

This package does not own app-specific rendering concerns.

## Public API

`IndividualAvailability` aggiunge ai conflitti commerciali le righe esatte della richiesta e `IndividualAvailabilityIssue` (indice riga, nome, prodotto, quantità richiesta/mantenibile, motivo). I limiti valgono mantenendo le altre righe; `shared_stock` indica alternative tra prodotti con risorse comuni. Non sono prenotazioni né promesse di disponibilità futura. Il client può correggere solo uno snapshot ancora corrente e deve rileggerlo dopo ogni azione. Non espone dosi, giacenze o riserve degli ingredienti; omissione dei dettagli non autorizza rimozioni dedotte localmente.

`CustomerContactApi` legge e salva `CustomerContact.phone` dell'account autenticato; è distinto dallo snapshot contatto di `IndividualOrder`. Il servizio valida il numero e possiede la persistenza. Il client precompila checkout individuale/gruppo e permette la modifica nel profilo.

`IndividualCart.flexibleSlotId` e `GroupFulfillment.flexibleSlotId` conservano la seconda finestra della coppia flessibile, con la prima in `slotId`. Il servizio valida adiacenza e capacità e restituisce lo slot assegnato e `IndividualQuote.flexibleDiscountCents`; nessun importo è accettato come scelta del cliente. [Regole](../../.agents/product-definition/flows/customer-ordering-and-payment.md#scelta-di-data-e-orario).

`OrderPushApi` espone configurazione pubblica e iscrizione/disattivazione Web Push per sede e browser. `PushSubscriptionData` contiene soltanto endpoint e chiavi pubbliche del browser; identità, sessione, origine e destinatari sono verificati dal servizio. `OrderPushConfiguration.subscribed` riguarda l'endpoint passato e la sessione corrente, non altri dispositivi dell'account. La capability non modifica checkout, pagamenti o stati ordine.

`IndividualStore.logoImageId` identifica il logo della sede: campo omesso nell'aggiornamento conserva il riferimento, `null` lo rimuove. `StoreLogoApi.uploadLogo` carica un'immagine privata senza attivarla; l'attivazione passa da `saveStore` e dalla sua revisione. `storeLogoImagePath` costruisce il percorso proxy same-origin delle immagini logo; limiti e formati pubblici sono esportati da `store-logo.ts`. [Comportamento](../../.agents/product-definition/flows/store-configuration.md#logo-della-sede).

`logoBackgroundColor?: string | null` e `logoCrop?: StoreLogoCrop | null` configurano il riquadro senza modificare il file. Colore #RRGGBB, allineamento x/y da 0 a 1 e zoom da 0,25 a 5 rispetto al cover, con centro e zoom 1 predefiniti. `isStoreLogoCrop` verifica forma esatta e numeri finiti prima della coercizione HTTP. Omissione conserva e null ripristina. Un nuovo imageId senza crop esplicito azzera il crop. `STORE_LOGO_FRAME_RATIO` descrive la preview condivisa 184:63.

Entry point: `@pizzaos/domain`

`RiderDelivery` espone nella vista dell'assegnatario gli istanti promessi `slotStartsAt` e `slotEndsAt`. Un ordine storico può avere solo l'inizio. [Flusso rider](../../.agents/product-definition/flows/operations-and-delivery.md#percorso-suggerito-per-il-rider).

`CustomerMarketingApi.reviewRequest` / `saveReviewRequest` leggono e modificano la richiesta automatica di recensione della sede. `CustomerReviewRequestConfiguration` contiene `enabled` e `googleReviewUrl`; la mutation usa expected/value per campo. Omissione conserva, null svuota il link soltanto se disattivata; abilitazione richiede un link HTTPS senza credenziali. Il servizio mantiene ordine, consenso, pianificazione e cooldown. [Flusso](../../.agents/product-definition/flows/customer-profile.md#richiesta-recensione-google-dopo-ordine).

`IndividualIngredient.stock` ammette null per scorta non tracciata; le dosi di `IndividualProduct.ingredients` / `IndividualOption.ingredients` ammettono null per consumo non tracciato. Zero indica esaurimento esplicito. `IndividualStore.outOfStockBehavior` sceglie `allow`, `disable` (default) o `hide` per gli ingredienti zero; la scelta appartiene alla sede e non alla bozza menu. `IndividualProduct.soldOut` è proiezione pubblica dell’esaurimento e distingue la dicitura Esaurito dalla disabilitazione manuale. Scorte null non bloccano pubblicazione/ordine; dosi incomplete non bloccano pubblicazione/ordine e non generano consumi fittizi. [Regole correnti](../../.agents/product-definition/flows/store-configuration.md#scorte-non-tracciate-e-prodotti-esauriti).

`src/index.ts` is the stable public entry. The entity and status model lives in `src/model.ts`; client API contracts import that model directly, so the entry point has no internal dependency cycle.

`IndividualErrorCode` include `internal_error` per HTTP 500; `service_unavailable` resta per indisponibilità temporanea (503). Le risposte HTTP possono aggiungere `requestId`, senza modificare oggetti di dominio o stati di recupero dei pagamenti.

`IndividualStore.configurationRevision` è un token opaco presente soltanto nelle viste operatore. `saveStore` richiede la versione corrente per aggiornare una sede esistente; creazione senza token, conflitto o token mancante sull'aggiornamento -> `revision_conflict`, token malformato -> `invalid_input`. Ritrasmetterlo senza interpretarlo. [Flusso e casi limite](../../.agents/product-definition/flows/store-configuration.md).

Current exports from `src/index.ts`:

- durable pilot boundary: `IndividualApi` and `Individual*` shapes for store configuration, recipes, cart/quote, checkout, order lifecycle, additional-payment/refund ledger, and session. The former `events` method and `IndividualEvent` shape are retired; operational updates use the separate Neon revision contracts. This narrower live contract deliberately excludes unresolved demo capabilities from `ClientApiContract`; apps inject its HTTP implementation through their own composition. It contains no database/provider implementation and no persisted payment secrets. `StoreCardAvailability` exposes the store's card availability and the connected account used to prepare Stripe Elements. Confirmation responses report the account scope of the attempt and any required authentication. Historical platform payments omit the connected account.
- `StoreAddressApi` offre la ricerca di indirizzi della sede nel pannello operativo. `IndividualApi.saveStore` accetta la conferma del risultato scelto e il catalogo operatore restituisce l'indirizzo salvato.
- `IndividualStore.orderingSubdomain` indica l'etichetta pubblica opzionale della sede. `isOrderingSubdomain` e `orderingSubdomainForHost` condividono le regole di sintassi e i nomi riservati.
- `IndividualApi.searchDeliveryAddresses` cerca suggerimenti per il checkout cliente. `DeliveryAddressSuggestion` distingue le vie dai civici con un punto di consegna. `IndividualApi.locateDeliveryAddress` risolve le coordinate del dispositivo in un civico completo o restituisce `null`. `IndividualDeliveryAddress` rappresenta l’indirizzo ottenuto nel carrello individuale e di gruppo.
- `WeeklyOrderSchedule` descrive la settimana in minuti locali. `IndividualSlot` e `IndividualQuote` possono riportare fine e fuso della finestra. `formatOrderWindow` presenta la finestra o l'orario puntuale storico in italiano.
- `GroupOrderingApi`, `GroupSnapshot`, `GroupParticipant`, `GroupFulfillment`, `GroupQuote` e `GroupCheckout`: port live per carrello condiviso senza scadenza, identità ospite/account, contesto attivo, anticipi personali e saldo canonico del creatore. `GroupOperationsApi`/`GroupOperationalOrder` espongono la visibilità anticipata e i rimborsi riservati agli operatori. `GroupSharePayment` mostra importi/stati senza identità private dei finanziatori; `OrderSettlementSummary` distingue anticipi, residuo, contanti dovuti e rimborsi. Capability personali esclusivamente HttpOnly; prezzi e permessi autorevoli nel servizio.

  Il contesto operativo contiene un solo gruppo per identità e sede; `conflicts` espone soltanto conflitti di login da risolvere esplicitamente. `activate` è rimosso. `leave` e `cancel` ricevono revisione e chiave idempotente: l'invitato esce con carrello vuoto dopo eventuale rimborso, il creatore annulla prima dell'invio e avvia i rimborsi per tutti. `GroupSnapshot.name` identifica stabilmente il gruppo; `exitStatus` distingue uscita con rimborso pendente o fallito. Il nome account non è modificabile tramite `rename`, che resta disponibile ai guest.

  `transfer` aggiunge righe al contributo personale già esistente dopo conferma, con revisione e chiave idempotente. Il retry di `join` o `transfer` con payload diverso è rifiutato; il replay di una partecipazione terminata non la ricrea.

- app shell primitives: `APP_SURFACES`, `AppSurface`, `AppShellSeed`
- shared entity contracts: `Money`, `Product`, `Menu`, `Order`, `StoreProfile`, `InventoryItem`, `Coupon`,
  `LoyaltyState`, `AnalyticsSnapshot`, `AiInsight`, `SlotAvailability`
- identity and checkout contracts: `CustomerProfile`, `DeliveryAddress`, customer/operator demo sessions, and immutable
  order contact and fulfillment snapshots
- client frontend API boundary: `ClientApiContract`, with typed request and response contracts for catalog, cart,
  session, catalog, cart, checkout, orders and reorders, loyalty, rewards, and order tracking. The POC satisfies this boundary through local
  deterministic state; it does not make network calls. `getLiveUpdates` defines a cursor-based, revisioned event
  envelope for order timeline, product/slot availability, and rider tracking. It is transport-neutral (polling, SSE,
  or WebSocket) and carries server-authoritative availability conflicts for production checkout retries.
- status constants and unions:
  - checkout: `OrderStatus` include `pending_payment`; `PaymentAttempt` e `PaymentAttemptStatus` separano l'esito
    pagamento dall'avanzamento operativo dell'ordine
  - `PRODUCT_STATUS`, `ProductStatus`
  - `PREPARATION_MODES`, `PreparationMode`
  - `MENU_STATUS`, `MenuStatus`
  - `SLOT_AVAILABILITY_STATUSES`, `SlotAvailabilityStatus`
  - `ORDER_STATUS`, `OrderStatus`
  - `INVENTORY_STATUS`, `InventoryStatus`
  - `COUPON_STATUS`, `CouponStatus`
  - `AI_INSIGHT_STATUS`, `AiInsightStatus`
- deterministic order simulation helpers:
  - `ORDER_STATUS_TRANSITIONS`
  - `getNextOrderStatuses`
  - `isOrderStatusTransitionAllowed`
  - `progressOrderStatus`

## Menu e composizione

`ProductType` distingue `pizza`, `sandwich`, `product`, `box` e `meal`. `productType` legge il valore esplicito o interpreta i cataloghi precedenti dalla struttura, senza usare nomi o categorie. Il tipo si sceglie alla creazione ed è immutabile. `MealStep` e `MealSelection` collegano prodotti della stessa bozza in fasi con variazioni di prezzo, rimozioni e note. I contratti foglia sono separati dai risolutori per evitare dipendenze circolari.

I gruppi `extras` ammettono al massimo una unità per opzione: `resolveMenuComposition` rifiuta ripetizioni anche con `allowRepeat=true` nei cataloghi precedenti. Le proiezioni Pizza e Panino pubblicano `allowRepeat=false` e un massimo pari al numero di extra disponibili. Le ripetizioni degli altri gruppi restano configurabili.

`materializeSandwich` genera rimozioni della ricetta ed extra comuni dal Magazzino senza identità pizza. `SandwichBreadCatalog` configura per tutto il menu nessuna scelta (default), pani dedicati o impasti pizza; le modalità inattive conservano i pani dedicati. I pani dedicati consumano una unità della voce collegata; gli impasti pizza seguono il formato standard senza un formato cliente. `IndividualProduct.sandwich.defaultSelections` conserva lo standard incluso e `IndividualOption.sandwich` identifica le alternative nel gruppo Impasto. Le differenze di prezzo valgono per la vendita singola; nei Menu/Box `mealDoughOptions` applica solo supplementi non negativi e `MealSelection.doughOptionId` conserva anche il pane del panino. Il riferimento economico incluso nascosto resta in `sandwich.mealIncludedDough`. La configurazione sorgente è riservata agli operatori. Omette completamente `pizza` e `pizzaRecipeSources`, anche se presenti nell'input, senza mutarlo: i campi `undefined` non sono documenti persistibili. La regressione sul salvataggio del nuovo panino è coperta da `services/checkout-api/src/product-types.acceptance.test.ts`. `mealDefaultSelections` usa ricetta standard, impasto consigliato se presente e formato standard; `mealRemovableIngredientIds` esclude le dimensioni automatiche. `resolveMealComposition` aggrega ricette e informazioni alimentari e calcola prezzo base del Menu più variazioni, ignorando i listini dei figli. `MenuComposition.mealSteps` conserva snapshot leggibili delle fasi e delle rimozioni. La validazione autorevole, la disponibilità e le riserve appartengono al servizio. [Specifica corrente](../../.agents/product-definition/flows/menu-ordering.md#tipi-di-prodotto-panino-box-e-menu).

`MenuAdminApi`, `FoodPreferencesApi`, sezioni, gruppi, scelte e composizione estendono il catalogo operativo. `resolveMenuComposition` calcola un riepilogo da una configurazione, usato come anteprima dal client e dal servizio durante il preventivo. Le scorte, la validazione della richiesta e la pubblicazione appartengono al servizio.

`PizzaCatalog` distingue impasti, formati, topping, gusti e formule. Nel modello `inventoryMode="dough-format"`, `PizzaComponent.inventoryIngredientId` associa l'impasto a una voce di Magazzino e `doughQuantity` sul formato ne indica il consumo intero positivo per pizza. `resolveMenuComposition` applica la quantità esclusivamente all'impasto selezionato. La base è un ingrediente ordinario. `simplifyPizzaInventory` converte le bozze precedenti senza mutare l'input: conserva la base standard negli ingredienti inclusi di gusti e formule e lascia da verificare i dati non determinabili. Le vecchie collezioni basi restano leggibili per snapshot già salvati. `materializePizzaMenu` produce le voci ordinabili dai rispettivi ID espliciti. Ogni prezzo completo include i componenti standard; le alternative applicano la differenza rispetto allo standard. Le formule accettano `extraOffer` configurabile; `PIZZA_EXTRA_OFFERS` mantiene la compatibilità delle vecchie formule. Nessun prezzo o tipo si deduce dai nomi.

La proiezione `IndividualProduct.pizza` distingue gusto e formula, espone le selezioni standard, i riferimenti dei topping inclusi e le eventuali anteprime locali per coppia impasto/base con sovrapposizione del gusto. `IndividualOption.pizza` identifica componente, topping o rimozione e categoria degli extra. Le rimozioni eliminano solo il contributo del topping incluso, preservando ingredienti condivisi con altri topping, impasti o basi. `IndividualLine.kind` è opzionale per compatibilità con carrelli storici e viene verificato dal servizio quando presente. Lo snapshot della composizione acquistata conserva l'identità della pizza.

Le dosi di `pizzaRecipeSources` e il catalogo sorgente completo sono riservati al servizio e al workspace operatore; il catalogo pubblico contiene soltanto riferimenti agli ingredienti e informazioni alimentari, senza scorte o dosi.

## Import Rules

`InventoryApi.suggestAllergens` riceve sede e ID e restituisce per ogni ingrediente nome e proposta oppure food nullo. Per la conferma ogni aggiornamento include expectedName oltre alla coppia expected/value di food. Il server confronta il nome nella stessa transazione. L'omissione mantiene il comportamento manuale, null è invalido.

`InventoryApi` espone `saveInventory` con `InventoryMutation`: aggiornamenti di campo `ExpectedChange`, creazioni e ordine extra nello stesso batch atomico. `food` e dati commerciali `extra` sono unità coerenti; `extraOrder` tratta soltanto le posizioni. Le precondizioni confrontano il dato canonico scritto, preservando gli altri campi; food assente equivale a liste vuote ed extra assente a null. `StoreProfileApi.saveProfile` usa `StoreProfileInput`, che esclude ingredienti, prodotti e menu e conserva la revisione globale della sede. Persistenza, autorizzazione, confronto e validazione rigorosa appartengono al servizio; i port non prevedono fallback a `saveStore`.

Pilot extensions are public through this package entry point: `PilotAnalyticsApi` and its calendar/report types describe the five store metrics; `RiderDeliveryApi` exposes minimized own-delivery operations; `DeliveryAdminApi` describes store-operator rider management and assignment. Rider memberships are distinct from operator `IndividualSession.storeIds`. `IndividualStore.timeZone` is optional for compatibility with existing pilot stores and is validated by the owning service.

- Must not import from `apps/*`.
- Should remain low-level and dependency-light.
- Consumers must import from `@pizzaos/domain` only.

`PromotionsApi` owns coupon/program administration and the authenticated own wallet. `PromotionSelection` extends individual carts and group host fulfillment; authoritative `PromotionBreakdown` extends quotes. Browser inputs carry only codes/reward selection, never discounts, points or customer identity.

## Standard comuni ed extra Magazzino

`PizzaCatalog.defaults` applica standard e alternative comuni tramite `applyPizzaDefaults`. `customEnabled=false` conserva formule e collocazione sorgente ma esclude i prodotti proiettati. `PizzaFormula.extraOffer` definisce quota e percentuale senza deduzioni dal nome; `offer` legge le vecchie regole.

`IndividualIngredient.extra` contiene abilitazione e prezzo. La dose per aggiunta coincide con productDose. `syncPizzaInventory` copia gli extra abilitati su tutti i gusti e le formule, indipendentemente dai precedenti flag `inventoryExtras` e `customEnabled`, con riferimenti espliciti e firma commerciale indipendente dalle scorte.  I prodotti ordinari non ereditano aggiunte. Pubblicazione e disponibilità restano responsabilità del servizio.

Il tipo prodotto si sceglie una volta alla creazione e il servizio rifiuta riclassificazioni. Il port pubblico non espone più la conversione precedente; i test costruiscono direttamente il tipo richiesto. `PizzaTaste.customizations` conserva le scelte specifiche precedenti; le forme comuni in `menu-choice-types.ts` evitano dipendenze circolari fra identità pizza e contratti di ordinazione. Tutti i contratti restano esportati da `@pizzaos/domain`. [Specifiche e casi limite](../../.agents/product-definition/flows/menu-ordering.md).

`PizzaEntry.recommendedDoughId` conserva un consiglio opzionale; la proiezione espone `PizzaProductIdentity.recommendedDoughOptionId` soltanto quando diverso dallo standard, senza cambiare `defaultSelections` o supplementi. Nei menu con `dough-format`, la composizione omette la voce impasto dai nomi degli ingredienti, conservandola in ricetta, allergeni e tracce.

`ResolvedMenuComposition.recipe` conserva dosi `number | null`: null propaga un consumo ignoto mantenendo identità ingrediente e allergeni. La validità della composizione non richiede dosi compilate.

`mealRemovableIngredientIds` espone rimozioni solo per Pizza e Panino nelle fasi di un Menu; `resolveMealComposition` rifiuta rimozioni sui Prodotti ordinari e mantiene le note. La regola è condivisa dal client e dal preventivo server. Copertura: `src/product-types.test.ts`.


`IndividualProduct.showRecipeInMenu` controlla la riga ingredienti delle card cliente: false la nasconde; true o campo assente la mostrano. È una scelta di presentazione salvata nella bozza e pubblicata col menu, senza modificare ricetta, consumi o allergeni.

## Composizione condivisa Box e Menu

Lo snapshot di una pizza nelle Box/Menu omette i metadati alimentari rimossi dai topping e le proprietà opzionali assenti, compresa la disponibilità non specificata del topping, senza valori `undefined`: la composizione resta persistibile come JSON. Anche la conversione dei vecchi cataloghi omette le immagini di anteprima assenti. Regressioni nei contratti `src/meal-dough.contract.test.ts`, `src/dough-stock.test.ts` e nel checkout PostgreSQL del servizio con prodotti, panini, pizze, Menu, Box ripetute e componenti sempre inclusi.

`isCatalogBundle`, `isCatalogAlternative` e `catalogStepRules` espongono tipi ammessi e cardinalità. `resolveMealComposition` risolve entrambi dai prodotti di catalogo: `MealStep` aggiunge min/max/ripetizioni per Box, `MealSelection.quantity` conta le unità e `meal.included` referenzia i prodotti fissi. Menu mantiene una scelta per fase. Prezzo base più quantità × variazioni, ricette aggregate con null conservati e snapshot con quantità; nessuna nidificazione o somma dei listini. I nomi tecnici del contratto sono condivisi, senza un secondo motore Box. Test indipendenti `src/catalog-boxes.test.ts`; [flusso](../../.agents/product-definition/flows/menu-ordering.md#configurazione-box).

`OrderingMenuSection.hidden?: boolean` distingue categorie pubbliche e categorie riservate ai componenti (default visibile). `IndividualProduct.standaloneAvailable?: boolean` è una proiezione pubblica del servizio: false impedisce l'acquisto singolo, senza cambiare `available` o l'uso del prodotto in Box/Menu. Appartenenza ad almeno una categoria visibile consente la vendita singola. [Flusso](../../.agents/product-definition/flows/menu-ordering.md#categorie-non-visibili).

`PizzaProductIdentity.inventoryMode` conserva il modello `dough-format` nella proiezione pubblica senza esporre dosi o scorte. Il risolutore omette la voce di Magazzino dell'impasto dagli ingredienti visibili anche quando la dose del formato è privata; allergeni e consumi autorevoli rimangono invariati. Le ricette precedenti conservano la propria presentazione. Contratto indipendente: `src/dough-stock-visibility.contract.test.ts`.

## Informazioni pubbliche della sede

`IndividualStore.publicInformation` usa `StorePublicInformation` per avviso, sito/social, allergeni e descrizioni di servizi/pagamenti facoltativi. Omissione in aggiornamento conserva, `{}` svuota. `StoreOpeningDay` descrive `openingHours`, proiezione di sola lettura della settimana senza capacità/revisione. L’indirizzo confermato è pubblico. Persistenza, validazione e derivazione appartengono al servizio checkout; nessuna modalità di checkout è attivata dai testi. [Flusso](../../.agents/product-definition/flows/store-configuration.md#informazioni-pubbliche-del-locale).

`IndividualStore.headerImageId` e `StoreHeaderApi.uploadHeader` gestiscono la copertina della sede: upload privato, attivazione revisionata, omissione conserva e null ripristina. `storeHeaderImagePath` costruisce il percorso proxy same-origin; `DEFAULT_STORE_HEADER_URL` conserva la foto predefinita esistente.


`MealSelection.doughOptionId` identifica esplicitamente l'impasto della pizza figlia nei Menu e nelle scelte cliente Box. `mealIncludedDoughOptionId`, `mealDoughOptions` e `mealChoiceAvailable` espongono riferimento incluso, supplementi non negativi e disponibilità della singola fase senza modificare la scelta. `resolveMealComposition` somma il supplemento alla variazione per unità dello snapshot e risolve ricetta/allergeni effettivi. `PizzaProductIdentity.mealIncludedDough` conserva il solo riferimento economico pubblico quando l'incluso esaurito viene nascosto. [Regole e compatibilità](../../.agents/product-definition/flows/menu-ordering.md#impasto-delle-pizze-nei-menu-e-nelle-box).

`StoreClientPalette` descrive i due colori #RRGGBB del client per sede. `IndividualStore.clientPalette` opzionale/null segue la configurazione revisionata: omissione conserva, null ripristina PizzaOS; i colori derivati appartengono a brand.

`IndividualIngredient.extra.order?: number` definisce la posizione degli extra per sede: intero non negativo, voci senza posizione dopo quelle ordinate, ID crescente a parità. `compareInventoryExtras` condivide il confronto tra admin e proiezioni Pizza/Panino; prezzo, dose, identità delle opzioni e ricetta restano indipendenti dall’ordine. Le proiezioni correnti recepiscono la configurazione senza pubblicazione. Test: `src/extra-order.contract.test.ts`.

`GroupOperationalOrder.createdAt` è l'istante di creazione ISO assegnato dal servizio, facoltativo per i gruppi storici senza data. Consente alla coda admin di ordinare insieme gruppi e ordini senza attribuire loro una priorità distinta.

## Automazioni marketing

`CustomerOfMonthConfiguration`, `CustomerOfMonthMutation` e `CustomerOfMonthResult` definiscono la configurazione revisionata per campo e l'esito mensile per sede. `CustomerOfMonthOffer` è la vista privata della promozione assegnata e l'editor delle offerte può scegliere la destinazione del modello riservato. [Flusso](../../.agents/product-definition/flows/promotions-and-loyalty.md#cliente-del-mese).

`CustomerMarketingAutomationConfiguration`, `CustomerMarketingAutomationMutation` e `CustomerMarketingAutomationDelivery` descrivono configurazione per sede, patch expected/value e registro esiti. `CustomerMarketingApi` espone lettura/salvataggio e consegne; orari HH:mm nel fuso sede, campi omessi preservati e collegamenti null soltanto con configurazione risultante valida. [Comportamento proprietario](../../.agents/product-definition/flows/customer-profile.md#coupon-automatici-per-inattività-e-dopo-ordine). Le offerte promozionali della sede restano distinte da questi coupon.

`CustomerTipApi` definisce disponibilità, ripartizione ed esito del pagamento dopo la consegna. `TipLedgerApi` legge il registro per sede e registra la liquidazione della quota rider con revisione. `tipAllocation` calcola importi interi in EUR e assegna al rider il centesimo residuo della divisione a metà. Il servizio ricalcola le quote e decide permessi e idoneità.

Le integrazioni telefoniche espongono phoneProvider, requisiti per modalità ed eventuale store. La scheda si modifica con l’ID opaco del registro. PhoneVerificationStart.storeId identifica il checkout, come nella lettura customer-contact. Il profilo omette la sede. La prova salvata resta associata all’account.

RiderLoad, RiderAvailabilityChange e RiderDeparture descrivono il carico per sede, la disponibilità versionata e la conferma delle tappe selezionate dalla webapp rider.

## Quantità necessaria per prodotto

Magazzino gestisce `IndividualIngredient.productDose` insieme alla scorta nella stessa unità. Ogni utilizzo, anche come extra o pane dedicato, usa la dose corrente. Solo gli impasti per formato restano indipendenti. Le quantità storiche di ricette ed extra servono per inizializzare il valore più frequente. Il Menu gestisce i riferimenti e la preparazione. La stima operatore usa le porzioni intere al netto delle riserve della sede. La modifica tramite `InventoryApi` richiede valore e unità attesi, null disattiva il consumo e omissione conserva. Gli ordini già riservati mantengono le quantità originarie.

### Unità e Quantità AI

InventoryApi.suggestQuantities restituisce proposte per ID con unità e dose positiva oppure null. In InventoryMutation una nuova unità verificata accompagna scorta e dose espresse nella destinazione con le precondizioni nella vecchia unità. A unità invariata si invia solo la dose con nome e unità attesi.

Quando cambia la dimensione dell’unità di un impasto, le dosi note dei formati del pubblicato e delle bozze sono modificabili prima della conferma. La proposta deriva dalla dose AI per prodotto e dal rapporto tra la dose del formato e la precedente dose per prodotto. In assenza di quest’ultima si assume un pezzo di riferimento per gli impasti a pezzi, altrimenti si propone la dose AI. La conferma richiede tutti i formati interessati con ID menu e formato, valore atteso e nuova dose positiva. Anche il pane da impasto pizza segue il formato predefinito.
