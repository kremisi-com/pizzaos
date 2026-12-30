# @pizzaos/checkout-api

Il runtime Pilot aggiunge le sole origini gemelle degli host applicativi
configurati. Il client generale e le sedi passano per la stessa lista di
operazioni cliente anche quando l'account ha ruoli di gestione. Sui domini
di sede si applicano inoltre i vincoli sulla singola sede.
[Configurazione e verifica](../../.agents/product-definition/architecture/pilot-deployment.md#ingressi-permanenti-del-pilota-tecnico).

## Orari, produzione e tempi di consegna

Le sedi configurano **Orari di servizio** e **Capacità della cucina** prima di riaprire gli ordini. Non convertire il vecchio limite in posti forno. Il contratto `orderSchedule.services` è revisionato per sede. Il server convalida intervalli, risorse e deroghe, ricalcola le proiezioni settimanali e autorizza la conferma in transazione.

Il checkout automatico usa `GOOGLE_ROUTES_API_KEY` se presente. `CHECKOUT_ROUTES_DAILY_ELEMENTS` vale 500 per impostazione iniziale, condivisi tra processi e sedi nel giorno di Roma. Zero disattiva le richieste del checkout. Ogni tentativo andata e ritorno costa due elementi di quota anche in caso di timeout. Nessuna quota aggiuntiva per la bacheca. OSRM è confinato al laboratorio.

Eseguire la migrazione prima della pubblicazione. Il reset del pilota conserva la quota e scarta i conteggi della domanda. La sessione opzionale `x-pizzaos-checkout-session` è un UUID v4 non autenticante. Il workflow `demandExpiryWorkflow` scade a 24 ore. Verifica gli esiti con HMAC e aggrega nella stessa scrittura che rimuove il dettaglio. Le scadenze arretrate sono incluse nel giro successivo. I dati non modificano mai i turni né le decisioni di vendita.

## Integrazioni piattaforma e verifica telefono

Il [registro delle integrazioni](src/platform-integrations/README.md) consente al superadmin controlli separati su Meta WhatsApp, Twilio SMS, Stripe ed email, con ambienti test/produzione distinti. La [verifica account SMS/WhatsApp](src/phone-verification/README.md) protegge numeri nuovi e modificati; migrazione legacy una sola volta, prove consumate atomicamente nel profilo/contatto. Applicare `pnpm migrate` prima del runtime. Configurazione e collaudo reale seguono il [flusso proprietario](../../.agents/product-definition/flows/platform-integrations.md).

## Promozioni attivabili

Le [promozioni editoriali](src/store-promotions/README.md) collegano prodotti e Menu/Box anche nascosti, con bozza/pubblicazione, attivazioni personali e condizioni economiche congelate. Le offerte precedono coupon/fedeltà nel prezzo canonico e mantengono gli extra separati. Pubblicazione menu e sospensione delle offerte coinvolte sono atomiche dopo anteprima autorevole; le immagini riusano deposito e workflow AI del menu. [Specifica corrente](../../.agents/design/2026-12-04-store-promotions/design.md).

L'anteprima di pubblicazione simula la bozza con gli extra correnti del Magazzino senza salvarla o pubblicarla. Una vecchia firma extra non impedisce la revisione visiva; permessi, revisione menu e validità del catalogo restano verificati. La pubblicazione diretta di una bozza non riallineata resta rifiutata. [Contratto indipendente](src/menu-publication-preview.contract.test.ts), [incremento](../../.agents/design/2026-12-05-menu-publication-preview/design.md).

## Rilascio con migrazione obbligatoria

Il [workflow pilota](../../.github/workflows/pilot-release.yml) coordina API/admin/client/landing della stessa SHA: controlli, migrazione atomica e verifica del database effettivo, staging senza domini, nuova verifica e promozione. Il push su `main` avvia il rilascio automatico dopo verifiche e migrazione riuscite, senza approvazione manuale nell'environment GitHub Production. I manifest Vercel disabilitano i deploy Git automatici. La credenziale owner appartiene soltanto allo step migrazione in GitHub Actions. Configurazione iniziale dei segreti e stato di attivazione restano distinti dal codice: [runbook](pilot-operations.md#rilascio-coordinato-con-github-actions), [contratto schema](src/database-schema/README.md).

## Profilo cliente, marketing e piani

La [richiesta recensione Google dopo ordine](src/customer-engagement/review-requests/README.md) è configurabile in Marketing tramite GET/PATCH `/v1/pilot/stores/:id/review-request`: interruttore e link HTTPS, expected/value e autorizzazione operatore nel commit. Al completamento effettivo, il repository autorevole registra atomicamente richiesta e Workflow per le 10 del giorno locale successivo, con consenso email e limite 180 giorni cliente/sede. Il provider è quello marketing esistente; nessun nuovo schema oltre alle tabelle engagement già previste da `pnpm migrate`. Verifiche locali e collaudo email/cloud restano distinti.

Owner server di [profilo account](src/customer-profile/README.md), [comunicazioni e campagne](src/customer-engagement/README.md) e [piani cliente](src/customer-memberships/README.md). [Regole correnti](../../.agents/product-definition/flows/customer-profile.md). Il runtime registra i contratti HTTP per profilo, preferenze, coupon, directory, campagne, compleanno e piani; il webhook Stripe verificato e i job durevoli riconciliano gli abbonamenti. Gli schemi profilo/audit/marketing e i relativi grant sono inclusi nella migrazione obbligatoria del rilascio; `pnpm migrate` resta disponibile per l'amministrazione esplicita. Nessuna migrazione automatica all'avvio HTTP.

Marketing usa `MARKETING_EMAIL_MODE=test` (default, allowlist `MARKETING_TEST_RECIPIENTS` vuota), oppure `test_open` solo in ambiente test, oppure `live` solo in produzione. SMTP e mittente sono `MARKETING_SMTP_URL` e `MARKETING_EMAIL_FROM`, indipendenti dalle email operative. `MARKETING_PUSH_ENABLED=true` riusa le credenziali VAPID già configurate e le iscrizioni/sessioni valide. Senza provider o destinatari abilitati non vengono dichiarati invii riusciti. WhatsApp rinviato. Piani Stripe usano la configurazione pagamento server esistente, distinta dal billing PizzaOS; i test locali non certificano la configurazione online.

La preparazione abituale degli ingredienti e le deroghe per ricetta sono validate e persistite nello snapshot esistente, senza migrazione DDL. `PATCH /v1/pilot/stores/:id/menu-admin/published-suggestions` aggiorna soltanto i suggerimenti di un prodotto pubblicato: permessi operatore, ID pubblicazione e expected per campo sono verificati nella transazione che aggiorna sorgente/proiezione e revisione. Il piano storage `update-suggestions` include le risorse menu e configurazione necessarie; le bozze restano invariate. Impasto consigliato rifiutato per pizza usata in Menu/Box; abbinamenti ammessi. [Regole](../../.agents/product-definition/flows/menu-ordering.md#preparazione-degli-ingredienti-e-suggerimenti-sul-pubblicato), test `src/ingredient-preparation.contract.test.ts`. Prove DB dedicate e rilascio online restano distinti dai controlli locali.

La generazione delle foto prodotto appartiene a [`src/image-generation`](src/image-generation/README.md): richieste operatore persistenti, esecuzione Workflow, credenziale server `OPENAI_API_KEY` e immagini private. La migrazione esplicita crea `ordering_menu_image_generations` e concede al ruolo applicativo soltanto lettura/inserimento/aggiornamento. Il servizio non associa né pubblica automaticamente le immagini. [Comportamento e recupero](../../.agents/product-definition/flows/menu-ordering.md#generazione-delle-foto-del-catalogo).

Il comando amministrativo `data:reset-development` prepara/applica un punto zero sul solo database test, conservando una sede con catalogo, configurazione, immagini e accessi staff. Richiede anteprima con impronta e non crea backup né contatta provider. [Perimetro, guardie e procedura](data-zero.md).

Il checkout carta delle Box/Menu con pizza conserva uno snapshot JSON valido anche per i topping inclusi con disponibilità omessa. Il retry della richiesta originale recupera lo stesso ordine e pagamento; regressione PostgreSQL in `src/entity-ordering.contract.test.ts` con carrelli misti, Menu, Box ripetute e componenti sempre inclusi. Le suite HTTP prodotti/Box/impasti verificano anche il piano di persistenza canonico. La sostituzione di un ingrediente conserva le ricette residue senza riferimenti opzionali `undefined`; regressione in `src/ingredient-removal.test.ts`.

La scelta flessibile conserva la coppia `slotId`/`flexibleSlotId`, valida estremi contigui e giorno locale e assegna una sola finestra disponibile durante la verifica. La finalizzazione del preventivo applica il 3% dopo gli altri benefici sui soli prodotti non pagati, con breakdown coerente e fingerprint canonico. I campi persistono negli snapshot economici JSON delle entità interessate. [Regole e casi limite](../../.agents/product-definition/flows/customer-ordering-and-payment.md#scelta-di-data-e-orario); test `src/flexible-ordering.acceptance.test.ts` e `src/flexible-promotions.acceptance.test.ts`.

`GET /v1/pilot/stores/:id/ingredients/:ingredientId/removal` restituisce agli operatori un piano revisionato con tutti i riferimenti nel pubblicato e nelle bozze salvate. `POST` sullo stesso percorso applica scelte esaustive di rimozione/sostituzione e cancella la voce di Magazzino in una sola transazione, incrementando la revisione menu e aggiornando le revisioni live del catalogo. Il servizio rifiuta piani obsoleti, sostituti invalidi e ingredienti riservati da ordini individuali o gruppi. Gli ordini storici restano immutati. [Flusso e verifiche](../../.agents/product-definition/flows/store-configuration.md#eliminazione-guidata-di-un-ingrediente).

La policy `IndividualStore.outOfStockBehavior` governa scorte zero: `allow`, `disable` (default), `hide`. Si salva con la configurazione sede e con la revisione corrente; omissione in un aggiornamento preserva il valore precedente. Scorta null è non tracciata per ogni ingrediente e non blocca pubblicazione/ordine. Il servizio proietta `soldOut` per distinguere Esaurito dall’indisponibilità manuale, filtra i riferimenti nascosti e valida quote/checkout con le stesse regole anche per gruppi e aggiunte. Le riserve registrano soltanto ingredienti tracciati al checkout: un rifornimento successivo non viene consumato dagli ordini accettati con null/zero consentito. La policy appartiene alla configurazione canonica della sede. Test: `src/stock-policy.test.ts`, suite HTTP menu/pizza/impasti e `pnpm exec playwright test --config playwright.stock-policy.config.ts`. [Specifica corrente](../../.agents/product-definition/flows/store-configuration.md#scorte-non-tracciate-e-prodotti-esauriti).


## Responsibility

Il servizio gestisce anche [onboarding pizzerie, canone Grow e Stripe Connect](src/restaurant-onboarding/README.md). Il canone appartiene all'account Stripe PizzaOS. I nuovi ordini delle sedi collegate sono addebitati sul conto della sede. La prova senza carta e il percorso assistito sono disponibili anche in produzione. Per Stripe servono risorse coerenti con l’ambiente.

Owns durable individual ordering for the pilot: Auth.js identity, store configuration and operator invitations, authoritative catalog/prices/recipes, delivery bands, slot and inventory reservations, checkout, Stripe payments/refunds, restaurant acceptance and fulfillment, and atomic live revisions. Client and admin call versioned HTTP contracts; neither accesses this implementation or its database.

## Public HTTP surface

Il [server MCP del pilota](mcp-pilot.md) espone a Codex preparazione della sede, importazione revisionata, media, promozioni e verifica anonima del sito demo. OAuth riusa la sessione operatore di Admin e i tool tramite i servizi rispettano i permessi del pannello. [Registro versionato](src/mcp/registry.ts)

Il [MCP cliente del pilota](mcp-pilot.md#ordini-avviati-con-dot) espone menu pubblico e preparazione del carrello, con una risorsa e uno scope OAuth dedicati. Il servizio conserva la bozza immutabile per 24 ore. `GET /v1/pilot/assisted-carts/:id` la restituisce al proprietario sul sottodominio della sede. Prezzi e conferma rimangono nel checkout individuale. [Registro cliente](src/mcp/customer/registry.ts).

Magazzino usa `POST /v1/pilot/stores/:id/inventory/allergen-suggestions` per proporre allergeni senza modificare gli ingredienti. Da 1 a 20 ingredientIds distinti, lettura operatore, OpenAI con OPENAI_API_KEY e misurazione per sede. Risposta con ingredientId, name e food nullo in caso di incertezza. Il PUT di conferma include expectedName per riga.

Magazzino usa `PUT /v1/pilot/stores/:id/inventory` (`service.inventory.save`): un batch di aggiornamenti con coppie `expected`/`value` per campo, creazioni e ordine extra atomico. Il servizio confronta i valori canonici nella transazione esistente di configurazione sede, conserva i campi indipendenti e verifica le riserve individuali e di gruppo. Un conflitto restituisce `revision_conflict` senza applicazioni parziali; nessun valore grezzo viene convertito e i campi sconosciuti sono rifiutati. Allergeni e dati commerciali extra sono unità coerenti; l'ordine extra resta separato da prezzo e dose. La risposta è la sede canonica operatore; il catalogo cliente recepisce la configurazione senza pubblicazione.

Profilo usa `PUT /v1/pilot/stores/:id/profile` (`service.profile.save`) con `StoreProfileInput`: ingredienti, prodotti e menu sono rifiutati in ingresso e conservati dal dato corrente nella stessa transazione. Mantiene revisione globale, verifiche indirizzo/media e calendario. Il precedente `saveStore` resta disponibile per creazione/import espliciti e continua a rifiutare revisioni globali obsolete. Entrambe le nuove route richiedono i permessi operatore e restano escluse dai domini cliente/rider. La rimozione ingredienti conserva il proprio flusso guidato revisionato. [Flusso corrente](../../.agents/product-definition/flows/store-configuration.md).

Public domain shapes are `Individual*` and `IndividualApi` from `@pizzaos/domain`. Through the same-origin app proxy `/api/pilot`, service routes are:

- `GET /v1/pilot/session`, `/stores`, `/stores/:id`: session and store/catalog discovery. The catalog includes the open windows and their remaining capacity. The weekly template and protected dates are visible to store operators.
- `POST /v1/pilot/quote`: `{cart}` produces an authoritative EUR quote/fingerprint; optional `cart.benefits` selects coupon codes and one reward, with authenticated identity from the session. No browser totals or customer IDs accepted.
- `/v1/pilot/stores/:id/promotions`, `/promotions/program`, `/promotions/coupons`, `/loyalty`: persistent operator configuration and own customer wallet; see [`src/promotions/README.md`](src/promotions/README.md).
- `GET /v1/pilot/stores/:id/emails`: stato completo degli aggiornamenti email all'acquirente, riservato a operatori della sede e superadmin; dettagli in [`src/operational-emails/README.md`](src/operational-emails/README.md).
- `POST /v1/pilot/checkouts`: authenticated individual checkout with cart, fingerprint, phone, method and idempotencyKey.
- `/v1/pilot/groups`: carrello condiviso persistente senza scadenza, con invito e capability private HttpOnly, contributi modificabili e anticipi carta personali. Il creatore autenticato conferma l'ordine finale e paga solo il residuo; quote, pagamenti e rimborsi mantengono il proprio registro. I contratti pubblici sono `GroupOrderingApi` e `GroupOperationsApi`; dettagli e recupero dei tentativi incerti in [`src/group/README.md`](src/group/README.md).
- `GET /v1/pilot/orders?storeId=`: own customer history; store parameter requires current membership or superadmin.
- `POST /v1/pilot/orders/:id/reconcile`: recover payment and additional-payment state.
- `POST /v1/pilot/orders/:id/actions`: accept, wait_for_customer, cancel, prepare, ready, dispatch, complete, retry_refund.
- `PATCH /v1/pilot/orders/:id/notes`: customer notes before preparation.
- `POST /v1/pilot/orders/:id/additions/quote`: quote customer-added lines before acceptance.
- `POST /v1/pilot/orders/:id/additions`: confirm an increase, settled separately with the original method; no original line removal/repricing.
- `POST /v1/pilot/stores/:id/address-search`: an assigned operator or superadmin searches for the store address. Returns formatted choices with short-lived confirmations bound to the actor, store, and previous position. A new store ID requires superadmin access.
- `POST /v1/pilot/stores/:id/delivery-address-search` accepts guest and signed-in requests with `{query}` and returns delivery street or address suggestions ranked near the storefront. Only the address results contain a delivery point.
- `PUT /v1/pilot/stores/:id`: superadmin creates, assigned operator/superadmin updates configuration. Existing stores require the opaque `configurationRevision` returned by an operator read; missing/stale versions return 409 `revision_conflict`, malformed versions 400. Comparison and write share one transaction, including protection from stale stock after order completion. Creation needs no version. An optional `addressConfirmation` applies the confirmed address and coordinates together. To change the weekly order schedule, send its current revision. Omission preserves the saved schedule.
- `POST /v1/pilot/stores/:id/invitations`: superadmin authorizes an email for a store; the operator signs in via Google/magic link. Invitations are access grants; automatic invitation emails are outside this increment.
- `GET /v1/pilot/ordering-site`: resolves the assigned storefront for the authenticated proxy origin. Storefront API access is limited to its store and the customer surface. `PUT /v1/pilot/stores/:id` accepts the optional, unique and immutable `orderingSubdomain` assigned by a superadmin.
- `/api/pilot/auth/*`: Auth.js endpoints proxied by both apps; Google and Nodemailer magic link, PostgreSQL sessions.
- `POST /v1/stripe/webhook`: direct Stripe endpoint, verifies signature on original bytes then reconciles provider state.
- `GET /health`: service liveness.

Errors: `{code,message,requestId}`, with 400 invalid input, 401 login required, 403 denied, 404 missing, 409 conflict, 413 oversized body, 415 unsupported media type, 500 `internal_error` and 503 `service_unavailable` for transient dependency failure. Every response carries a service-generated UUID in `x-request-id`; app proxies preserve it. Public POC `/v1/checkouts*` routes that trusted browser totals/identity are removed; the previous demo client does not use them.

`GET /v1/pilot/events` e il metodo `events` dei port individuali sono ritirati: la route restituisce404. Gli aggiornamenti live usano soltanto le [revisioni Neon](src/realtime/README.md), senza polling o SSE. I campi storici `events`/`cursor` nello snapshot rimangono congelati per la migrazione; le transizioni mantengono le revisioni canoniche senza produrre nuovi eventi globali. Verifica del ritiro: `src/events-retirement.contract.test.ts`.

## Logo delle sedi

`POST /v1/pilot/stores/:id/logo-images` accetta PNG/JPEG/WebP fino a 5 MiB per operatori della sede e superadmin; decodifica reale, limite 16 milioni di pixel, esclusione animazioni e conversione WebP qualità 80 entro 512×512 senza ritaglio/ingrandimento, con trasparenza. Il browser invia già la versione ottimizzata per ridurre traffico e rispettare il limite predefinito delle Functions. La tabella immagini esistente conserva solo il file ottimizzato: nessuna migrazione DDL richiesta. Il runtime inietta lo stesso archivio immagini nel servizio e nelle route.

`PUT /v1/pilot/stores/:id` associa `logoImageId` con revisione e controllo appartenenza; omissione conserva, null rimuove. `GET /v1/pilot/stores/:id/logo-images/:imageId` espone pubblicamente solo il logo attivo (cache 300s, nosniff); le anteprime restano riservate agli operatori. Le route pubbliche del dominio sede sono limitate alla sede risolta. `GET /v1/pilot/ordering-site` aggiunge il riferimento logo all'identità del dominio per l'accesso client. Foto prodotto ancora limitate a 2 MiB. [Flusso e test](../../.agents/product-definition/flows/store-configuration.md#logo-della-sede).

La configurazione include `logoBackgroundColor` (#RRGGBB/null) e `logoCrop` ({x,y,zoom}/null), proiettati anche al catalogo pubblico e all'identità del dominio. Prima della coercizione HTTP il servizio valida la forma esatta e i numeri finiti, con x/y tra 0 e 1 e zoom tra 0,25 e 5. Omissione conserva, null ripristina. Un nuovo logo senza crop esplicito azzera il crop e conserva il colore. La presentazione usa la revisione e la transazione delle altre impostazioni. Test in `src/store-logo-presentation.test.ts`.

Nel pilota test, `store_logo_upload` accetta fino a 2 MiB via MCP con ordini disattivati e salva il logo ottimizzato per contenuto nella sede. L'operatore attiva il riferimento con `store_profile_save` e lo conferma con `store_read`. [Procedura MCP](mcp-pilot.md) e test `src/mcp-store-logo.contract.test.ts`.

## Errori e osservabilità

I conflitti `inventory_changed`/`product_unavailable` del pricing canonico possono includere `availability: IndividualAvailability`: tutti i prodotti da correggere, indici sulle righe esatte della richiesta e limiti condizionati al mantenimento degli altri prodotti. Le ricette risolte comprendono personalizzazioni e Box/Menu; riserve, scorte non tracciate e regole zero restano autorevoli. Il payload non include dosi o giacenze degli ingredienti. Quote e invio riusano lo stesso calcolo; l'invio valida ancora nella transazione prima degli effetti economici. Nessuna migrazione o nuova scrittura server. Contratti: `src/checkout-availability.contract.test.ts`; trasporto completo e correzione individuale: `playwright.checkout-alignment.config.ts`.

Il [verbale del 23 novembre 2026](online-deployment.md#ripristino-e-collaudo-del-23-novembre-2026) documenta il ripristino dopo l'upgrade Neon a Launch, la pubblicazione sul test e il collaudo del worker allora in uso, poi riportato a zero istanze. È una prova della versione di quella data. Il runtime corrente usa i [job durevoli per entità](src/jobs/README.md), senza processo worker separato; il [registro online](online-deployment.md) distingue le verifiche dei diversi rilasci.

`diagnostics.ts` possiede classificazione, log JSON Pino, contesto asincrono e deduplica limitata a 1000 chiavi/processo (finestra 60 secondi, conteggio delle ripetizioni soppresse). API, Auth.js, PostgreSQL, pagamenti, email e job durevoli condividono l'istanza runtime. I log usano solo campi ammessi, tipi/codici e frame file/riga/colonna; body, query, header, contatti e messaggi grezzi delle eccezioni sono esclusi anche dai logger derivati. Fastify usa `LogController` dalla versione minima dichiarata, senza log automatici duplicati.

`LOG_LEVEL` controlla i log (default `info`); `PIZZAOS_RELEASE`, se valorizzato, prevale su `VERCEL_GIT_COMMIT_SHA`. Se l'override è assente o vuoto, la release usa lo SHA automatico Vercel, poi `local` se manca anche lo SHA. Questa precedenza descrive il codice, non attesta la rimozione dell'override sul deployment corrente. `SENTRY_DSN` abilita facoltativamente il reporter: assente significa nessun invio esterno. SDK Sentry 11 con raccolte automatiche disabilitate, eventi manuali sanitizzati e filtro finale; errori previsti 4xx esclusi. Flush SDK limitato a 1500ms, protezione esterna a 2000ms; la funzione HTTP attende completamento/chiusura e tenta flush. I job sospesi riprendono dal loro checkpoint; gli errori incerti sono registrati senza serializzare dati personali nel workflow. L'admin conserva gli stati operativi canonici, senza pannello di stack trace.

Firma webhook Stripe non valida dà 400; guasto successivo dà 500/503. I retry e le riserve restano autorevoli. I bundle includono source map generate da Nitro senza contenuto sorgente; `NODE_OPTIONS=--enable-source-maps` risolve i frame HTTP. [Configurazione e prova Sentry](observability.md); [flusso corrente F23/F24](../../.agents/product-definition/flows/backend-observability.md). Il progetto Sentry è stato collegato il 20 novembre 2026 con un errore ricevuto dall'ingresso HTTP locale; rilascio/configurazione Vercel, alert e retention restano distinti da questa prova.

## Order and payment behavior

The store Stripe connection also serves post-delivery tips. The [restaurant onboarding module](src/restaurant-onboarding/README.md) owns onboarding and availability. Refunds, cancellations and recovery use the account recorded with each attempt. Historical platform payments retain their original scope. New card additions and group balances cannot move an existing collection to a different merchant account. Committed retries retain the original scope; pending group recovery retains the original paid-share accounts.

`customer-contact.ts` possiede il contatto cliente account tramite `GET/PUT /v1/pilot/customer-contact`, disponibile anche sui domini sede. La tabella dedicata `customer_ordering_contacts` è installata da `pnpm migrate` prima del rilascio del nuovo client. Il dato è isolato per identità verificata e non cambia i contatti storici degli ordini. Se manca un numero salvato, GET propone quello dell'ordine più recente con telefono; senza storico restituisce stringa vuota. PUT richiede il solo campo `phone`, ripulito e non vuoto, massimo 100 caratteri. Il client raccoglie il contatto mancante dopo accesso e permette la modifica dal profilo; il checkout legge il numero salvato senza riscriverlo a ogni ordine. Test HTTP e PostgreSQL `src/customer-contact*.test.ts`.

Il [carrello condiviso](src/group/README.md) aggiunge anticipi personali carta prima dell'invio, con prezzi e ingredienti riservati senza scadenza. Il gruppo è visibile agli operatori dal primo incasso e non entra in preparazione fino alla conferma finale autenticata del creatore. L'ordine canonico conserva il riepilogo di copertura e il registro di quote/finanziatori: il creatore paga solo il residuo, anche in contanti. Rimborsi parziali e totali tornano al finanziatore effettivo, con recupero persistente; i contanti del rider escludono sempre gli anticipi. Le regole individuali sotto restano quelle del checkout ordinario. [Specifica corrente](../../.agents/product-definition/flows/group-ordering.md).

Card is collected only by Stripe Elements. Individual checkout, additions and group payments use direct charges on the linked store account. The service identifies the account from the canonical store and saves it when reserving the attempt. The browser confirms through Stripe.js in that account, including 3DS, and service/provider reconciliation establishes the payment outcome. No raw card fields or client secret enter persistence/logs/domain entities; clientSecret is transient checkout output only.

Orders wait for acceptance after cash submission or successful card payment. Deadline from submission: requested time within 30 minutes or ASAP = 5 minutes; within 90 minutes = 10; later = 15. Expiry cancels and requests card refund. Waiting for customer on unavailable items suspends deadline and keeps resources reserved indefinitely; operator must resolve it. Only customer changes notes; before acceptance customer can add products with explicit delta confirmation/payment, never reduce prices. Every paid delta has its own durable refund ledger.

A pending/uncertain payment blocks duplicate checkout. Provider idempotency keys survive network loss/restart. Reservation expiry first reconciles/cancels with the provider, then releases only on definitive outcome. `refund_pending`, `refund_failed`, and `refunded` remain distinct from cancelled order. Failed refunds are visible/retryable. Durable jobs own the next deadline or targeted retry even with every browser closed; browser updates never advance orders locally.

La cancellazione confermata dal provider termina i retry automatici di quell'intent, anche dopo un riavvio, conservando `providerIntentId` e lo storico dell'ordine o dell'aggiunta. Il solo stato locale `cancelled/failed` non attesta questa conferma: documenti precedenti senza prova persistita, risposte incerte ed errori continuano a essere riconciliati. Il POST di riconciliazione autenticato conserva la verifica esplicita richiesta dall'utente: una nuova risposta autorevole diversa da cancelled invalida la conferma precedente e un incasso tardivo resta soggetto al rimborso canonico. La prova privata è acquisita soltanto dalla risposta autorevole del provider e non modifica DTO, revisioni ordine, eventi o email quando l'esito economico era già registrato.

## Persistence and scaling

### Tipi prodotto e Menu a fasi

`IndividualProduct.productType` distingue Pizza, Panino, Prodotto, Box e Menu. Il tipo scelto alla creazione è immutabile anche tramite API; la duplicazione lo conserva. Gli snapshot precedenti si classificano dalla struttura (identità pizza, gruppi di selezione, altrimenti prodotto), senza usare nomi commerciali o riscrivere gli ordini storici. Il Panino riceve rimozioni della ricetta, extra correnti dal Magazzino e l’eventuale scelta di pane dedicato o impasto pizza configurata per la sede; la proiezione cliente omette dosi e scorte.

Il salvataggio automatico della bozza conserva anche nomi di prodotto, gruppo e scelta ancora vuoti, senza completarli automaticamente. Pubblicazione e configurazione diretta della sede richiedono i nomi compilati; prezzi e riferimenti restano validati anche durante il salvataggio della bozza.

Il Menu conserva fasi ordinate con un prodotto obbligatorio per fase e variazioni di prezzo positive o negative. Pubblicazione rifiuta fasi incomplete, riferimenti assenti, Box/Menu/formule custom come alternative e combinazioni con totale negativo. Una riga invia solo `mealSelections` (fase, prodotto, rimozioni, note ed eventuale `doughOptionId` della pizza); prezzi, ricette e consumi vengono ricostruiti dal servizio. Nei Menu e nelle scelte cliente Box, la pizza include l'impasto consigliato o, se assente, lo standard; il cambio applica soltanto il supplemento positivo rispetto al listino dell'incluso. Il supplemento si somma alla variazione dell'alternativa per unità, anche per quantità Box. Se l'incluso è esaurito ma altri impasti sono utilizzabili, il prodotto resta selezionabile e richiede una scelta esplicita, senza fallback automatico. Il contenuto fisso Box mantiene l'impasto automatico; le righe precedenti senza `doughOptionId` conservano questa risoluzione. Nessun extra o cambio formato è accettato nelle fasi. Con policy `hide`, la proiezione `pizza.mealIncludedDough` conserva soltanto riferimento e prezzo relativo dell'incluso nascosto per presentare correttamente i supplementi; opzioni e dosi nascoste restano escluse.

Ordini individuali, gruppi e aggiunte condividono preventivo e riserve canoniche; le ricette dei prodotti selezionati si aggregano prima del controllo scorte. Lo snapshot delle fasi conserva prodotti, impasti, rimozioni, note e variazioni per cucina, storico ed email, senza dipendere dal catalogo successivo. La disponibilità cerca una composizione minima realizzabile con le scorte condivise, esplorando gli impasti senza contarli come prodotti distinti; ripetizioni dello stesso prodotto nello stesso gruppo condividono un impasto. Una fase senza alternative realizzabili rende il Menu esaurito; la policy della sede determina disabilitazione o omissione dal catalogo. Test HTTP: `src/product-types.acceptance.test.ts` e `src/meal-dough.acceptance.test.ts`. Queste verifiche locali non attestano un rilascio online.

### Catalogo pizza e conversione delle bozze

Il catalogo pizza mantiene entità esplicite per impasti, formati, topping, gusti e formule nella configurazione canonica PostgreSQL. Con `inventoryMode="dough-format"`, ogni impasto associa una voce di Magazzino e ogni formato indica la quantità da scalare da quella voce. La base è un ingrediente ordinario. Gli snapshot precedenti restano leggibili; la bozza convertita dall'Admin conserva gli ingredienti della base standard. Salvataggio e pubblicazione rigenerano prezzi, ricette e gruppi dalla sorgente; i prodotti derivati ricevuti dal browser non sono autorevoli. Le formule mantengono la propria identità e gli eventuali ingredienti inclusi trasferiti. La pubblicazione richiede associazioni valide; le quantità possono restare null e, se compilate, devono essere intere positive. Dosi e scorte null non bloccano pubblicazione e ordine. Il catalogo cliente omette sorgente e dosi, incluso `doughQuantity`. Quantità del formato, ingredienti ed extra si riservano insieme e vengono scaricati al completamento. Ordini e snapshot storici restano invariati. Test: `src/dough-stock.test.ts`.

`pnpm --filter @pizzaos/checkout-api menu:migrate-pizza manifest.json` esegue l'anteprima senza scritture. Aggiungere `--apply` per salvare soltanto la bozza risultante in una transazione; non pubblica il menu. La funzione pura `planPizzaMenuMigration` permette la stessa verifica su uno snapshot isolato.

Il manifest contiene `storeId`, `draftId`, `name`, `pizzaCatalog` e `replacements: [{productId, pizzaIds}]`. `sourceDraftId` è opzionale: senza, la fonte è il menu pubblicato o il catalogo precedente. La bozza di destinazione deve essere distinta dalla fonte e dal pubblicato. Le sostituzioni esplicite possono convertire un contenitore generico in più formule; non si cercano corrispondenze per nome. ID assenti, duplicati o ambigui bloccano l'operazione. La ripetizione dello stesso manifest non incrementa la revisione se il risultato è invariato. Il report elenca dosi/scorte mancanti e pizze ancora senza sezione. Il gestore completa e verifica la bozza dal pannello prima di pubblicare.

Le anteprime configurate accettano esclusivamente asset sotto `/images/` con nomi e segmenti sicuri; le foto caricate restano soggette all'appartenenza alla sede. Nessun URL remoto viene interpretato come anteprima.

Eseguire `pnpm migrate` sul PostgreSQL dedicato prima di avviare API e job aggiornati. Lo schema è ripetibile e conserva lo snapshot precedente come evidenza di conversione. Su Neon usare la connessione diretta per applicare lo schema. Il runtime richiede la conversione confrontata e l'attivazione esplicita dello storage per entità; applicare il solo DDL non cambia writer. Le tabelle dell'adapter Auth.js restano disponibili.

`entity-ordering-repository.ts` è il writer operativo. `OrderingSelection` dichiara target, attori, ricevute idempotenti e risorse; il repository carica un draft locale e un `OrderingContext` non serializzabile con copertura, disponibilità e contatori coupon/wallet. Ordini, aggiunte, gruppi, partecipanti, pagamenti, ingredienti e outbox hanno identità stabili. Gli snapshot economici JSON restano locali all'ordine/quota: la mutazione non carica né riscrive l'intero storico e non usa documenti per sede. Gli elenchi storici restano selezioni esplicite del loro contratto pubblico; paginazione e retention sono lavoro separato.

Il preflight puro individua ingredienti, slot e benefici coinvolti; la revisione commerciale esclude le quantità volatili, mentre la revisione pubblica operatore continua a proteggerle. La transazione acquisisce lock ordinati sulle risorse necessarie, rilegge target e contatori e applica una sola volta callback e decorator. Ricevute originali recuperano gli invii identici prima delle nuove verifiche di prezzo/disponibilità. Slot completed rimangono occupati, riserve e utilizzi coupon provengono dai ledger e i riferimenti provider usano lookup indicizzati. Stripe, SMTP e Web Push restano fuori dai lock economici. Le letture autorevoli usano transazioni committate senza lock di mutazione; selezioni incomplete falliscono senza fallback al documento globale.

Entità canoniche, ledger, outbox, job ammessi e revisioni/grant live committano atomicamente. Le code conservano testa e generazione proprie: il planner non ricostruisce code globali. Le revisioni condivise vengono pubblicate soltanto dopo l'ammissione Workflow, per non mantenere un lock di scope durante la dipendenza esterna. Il [benchmark del 20 novembre](../../.agents/design/2026-11-20-snapshot-traffic/REVIEW.md) riguarda il precedente writer; non certifica la capacità del nuovo modello.

Ingredient quantities/recipe consumption are positive integer units. Stock updates cannot undercut current reservations. Delivery uses geodetic distance from configured store coordinates to the customer-confirmed delivery point and the first inclusive distance band. Store addresses are confirmed from the operator search and saved with the corresponding coordinates in the canonical store entity. Legacy stores retain their saved coordinates. In the client checkout the customer selects a suggested address for their delivery point.

The runtime activates the recurring order calendar for existing stores on first access and preserves dates with reservations in the canonical store calendar. The calendar covers today and the next 13 local dates. A window closes to new orders at its end and `acceptingOrders` still suspends new orders. Individual and group checkout share the same capacity. Local browser verification uses `pnpm exec playwright test --config playwright.order-calendar.config.ts`.

## Environment and local setup

Il contratto di aggiornamento sede richiede servizio e admin allineati nella stessa candidata di rilascio. La versione operatore deriva dalla configurazione canonica, non richiede migrazione e non viene esposta nel catalogo cliente. [Flusso corrente](../../.agents/product-definition/flows/store-configuration.md), [test di concorrenza](src/store-configuration-concurrency.test.ts). Per esercizio e misura del traffico usare il [runbook del pilota](pilot-operations.md); i vecchi piani di ripristino sono archiviati.

Use `.env.example` as a template for a **local** `.env`. No credentials belong in committed files. Both app proxies share `PIZZAOS_PROXY_SECRET` with this service; `PIZZAOS_ALLOWED_ORIGINS` lists their exact public origins. Server rejects direct proxy routes without that credential. Browser mutations require matching Origin. Production origins must be HTTPS; run behind a TLS reverse proxy. Stripe webhook is the only remote write endpoint without proxy auth and has its own provider signature.

Le origini HTTPS dei siti di sede si abilitano con `PIZZAOS_ORDERING_DOMAIN` e valgono soltanto dopo aver assegnato la sede. Usare `PIZZAOS_ORDERING_AUTH_ORIGIN` per l'origine client canonica, già presente in `PIZZAOS_ALLOWED_ORIGINS` e in Google. [Procedura deploy](../../.agents/product-definition/architecture/pilot-deployment.md#sottodomini-delle-sedi).

Required: `DATABASE_URL`, `AUTH_SECRET` (32+ characters), `PIZZAOS_PROXY_SECRET` (different 32+ characters), `PIZZAOS_ALLOWED_ORIGINS`, `PIZZAOS_SUPERADMIN_EMAILS`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, `SMTP_URL`, `AUTH_EMAIL_FROM`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`. Optional: `PIZZAOS_ENVIRONMENT` (`test` or `production`, default `production`; test rejects live Stripe keys), `PAYMENT_RESERVATION_MINUTES` (default 10), `PORT` (3004), `HOST` (127.0.0.1).

Configurare `GEOAPIFY_API_KEY` nel servizio checkout per la ricerca della sede nel Profilo admin. Nel Profilo, **Cerca indirizzo** invia il testo alla [Geocoding API](https://apidocs.geoapify.com/docs/geocoding/forward-geocoding/) e propone civici o edifici identificati da un nome. Il gestore sceglie il risultato prima di salvare. Nel checkout, `GOOGLE_MAPS_API_KEY` abilita [Google Places Autocomplete (New)](https://developers.google.com/maps/documentation/places/web-service/place-autocomplete), con italiano e priorità entro 50 km dalla sede (preferenza, non limite della consegna). Place Details restituisce via, civico e coordinate verificate per gli indirizzi completi.

`POST /v1/pilot/stores/:id/delivery-address-location` accetta latitudine e longitudine e cerca un civico completo con la [geocodifica inversa di Google Maps](https://developers.google.com/maps/documentation/geocoding/reverse-geocoding). Restituisce l'indirizzo e il punto del civico, oppure `null`. Abilitare **Places API (New)**, **Geocoding API** e la fatturazione nel progetto Google Cloud. Autorizzare entrambe le API nella restrizione della chiave esistente e conservarla esclusivamente nel backend.

Senza la rispettiva chiave la ricerca risponde 503. Il ritiro e i salvataggi delle sedi che conservano la posizione già registrata restano disponibili. Pubblicare il backend con le chiavi server-side nell'ambiente corretto. Admin mostra i crediti Geoapify e OpenStreetMap; il client mostra Google Maps.

La ricerca di consegna mantiene il contratto pubblico esistente: al massimo cinque suggerimenti, civici con coordinate e vie da completare. Ogni ricerca dopo il debounce client di 300 ms esegue una richiesta Autocomplete e fino a cinque Place Details Essentials per i suggerimenti completi (in parallelo, senza session token né cache persistente dei suggerimenti). I campi richiesti sono soltanto `formattedAddress,addressComponents,location`; timeout complessivo 5 secondi, nessun errore provider o segreto nel payload cliente. Il traffico fatturabile dipende dalle ricerche effettuate, anche abbandonate, non dagli ordini conclusi. Test `src/delivery-address-provider.test.ts` e `src/delivery-address-http.test.ts`.

From this service directory, using Node with env-file support:

```powershell
pnpm exec tsx --env-file=.env src/migrate.ts
pnpm dev
```

For already-exported environment variables: `pnpm migrate`, `pnpm dev`. Start client and admin separately with their README commands. Set their local `.env.local` values from app `.env.example`. Sign in as configured superadmin at admin `/operazioni`, create a store, add ingredients, products, recipes and delivery bands, review the default weekly schedule, then invite the operator email. Customer entry `/ordina`. Store and catalog data are created by the operator.

## Accesso POC per sessione

Configurare facoltativamente `PIZZAOS_DEMO_PASSWORD` **solo nel servizio** per abilitare `/poc` su client e admin e l'accesso con `poc@pizzaos.app` su `/accesso`. Scegliere una password dedicata e robusta. Senza la variabile la demo è disabilitata. Riavviare o ripubblicare il servizio dopo la configurazione. L'email è riservata e non può diventare un'identità reale tramite Google o magic link.

Il servizio espone `GET /api/pilot/auth/mode` (`live`/`demo`), `GET /api/pilot/auth/demo` (disponibilità, stato e CSRF), `POST /api/pilot/auth/demo` (email/password/CSRF) e `POST /api/pilot/auth/demo/signout` (CSRF), attraverso il proxy autorizzato. Login e logout richiedono Origin canonico. Le risposte non sono cacheabili. Cookie HttpOnly, SameSite=Lax, Secure con prefisso `__Host-` in HTTPS, senza Domain, limitati a otto ore e vincolati all'origine. La rotazione di password o AUTH_SECRET invalida le sessioni demo.

Il login da `/poc` invia `callbackUrl=/poc`. Il servizio riconosce solo questo valore esatto: ritorna a `/poc` dopo il successo o a `/poc?errore=demo` in caso di credenziali errate o demo disabilitata. Gli accessi esistenti da `/accesso` conservano le proprie destinazioni.

Per l'accesso automatico, configurare `PIZZAOS_DEMO_HANDOFF_SECRET` (almeno 32 caratteri) sul servizio e sulla landing e `PIZZAOS_DEMO_LANDING_ORIGIN` sul servizio. Il POST `/api/pilot/auth/demo/handoff` transita attraverso il proxy della destinazione. Il servizio verifica l'origine del POST e il pass di quella destinazione, valido dieci minuti. Il successo crea la stessa sessione demo e reindirizza a `/poc`; i pass invalidi o scaduti da origine consentita tornano a `/poc?errore=invito`. L'accesso manuale e il rinnovo delle sessioni mantengono la propria configurazione.

La demo non crea utenti o sessioni Auth.js nel database. Tutte le richieste demo a `/v1/pilot/*`, inclusi catalogo, preventivi, analytics, rider e stream, ricevono 403 `demo_session` prima dell'esecuzione del servizio. Anche `authenticate` rifiuta la sessione demo. Login e logout demo eliminano cookie di sessione reale residui; un login reale completato elimina il cookie demo. Ogni host mantiene la propria sessione: non c'è passaggio automatico tra client e admin.

Il POC conserva seed locali e reset. La carta è simulata senza Stripe né raccolta dati carta. `PIZZAOS_MODE` è ritirata: l'esperienza predefinita è reale, il POC richiede sempre la sessione verificata. Le API e i segreti reali continuano a essere configurati normalmente; abilitare la demo non sostituisce i requisiti di avvio del servizio.

Verifica dedicata: `pnpm exec playwright test --config playwright.session-demo.config.ts`. Usa due vere app Next e il runtime demo con segreti esclusivamente del fixture di test, senza servizi esterni. I test Node `demo-access.test.ts` verificano anche che nessuna query o connessione al database sia eseguita dalla demo.

Google OAuth redirect URIs: each app origin + `/api/pilot/auth/callback/google`. Magic links point back to the requesting app; SMTP must deliver real email. Stripe test webhook target: service `/v1/stripe/webhook`; use the webhook signing secret returned by Stripe CLI or configured endpoint. Use **test keys** to verify provider flows before production activation. Current provisioning status is recorded in [`online-deployment.md`](online-deployment.md).

Per D71, la stessa app admin serve `https://admin.pizzaos.app` e `https://rider.pizzaos.app`. Includere entrambe le origini esatte in `PIZZAOS_ALLOWED_ORIGINS` e registrare entrambe le callback Google sopra indicate. Il proxy seleziona l'origine dell'host corrente e le sessioni/callback restano su quell'host. Le due superfici usano lo stesso servizio/database dell'ambiente, ma mantengono appartenenze operatore e rider distinte; test e produzione richiedono database, segreti e configurazioni provider separati. La pubblicazione del servizio resta necessaria prima di rilasciare il nuovo frontend operativo.

## Runtime e artefatto Vercel
Il progetto `kremisis-projects/pizzaos-api` mantiene Root Directory `services/checkout-api`, framework Other, Node24 e regione `fra1`. Il build usa Nitro con Workflow5 e Rolldown: `pnpm build` genera `.vercel/output` con route Workflow prima del catch-all Fastify. Il deploy esegue lint, typecheck e build. La promozione richiede separatamente `pnpm verify:web`, con PostgreSQL18 locale dedicato, suite completa senza skip e verifiche browser: il build Vercel non accede al database di test e non nasconde test saltati. Il manifest non contiene daemon o rewrite che intercettano le route riservate. Non pubblicare un artefatto Windows come prebuilt Linux.
`execution-runtime.ts` compone i servizi autorevoli e i loro hook transazionali; HTTP e step durevoli usano questa stessa factory. `runtime.ts` aggiunge route e identità; `vercel-api.ts` gestisce il ciclo HTTP e il flush diagnostico. I [job durevoli](src/jobs/README.md) possiedono scadenze, riconciliazione e code email per entità. Non esistono un host worker separato o scansioni periodiche operative. La utility a timer rimasta è usata esclusivamente dalle fixture di test locali.

Il repository per entità distingue scritture sulle risorse dichiarate da letture committate in snapshot coerente senza lock di mutazione. I getter puri usano `read` con selezione esplicita; draft, callback e risultati restano isolati. Non esiste una cache dello snapshot globale nel runtime operativo. Il precedente controllo versione/cache dopo COMMIT rimane soltanto nell'adapter legacy dei test e della baseline storica. Attivazione del calendario, normalizzazione del gruppo target e associazione di un ospite all'account continuano a usare transazioni quando necessarie.
Le mutazioni che introducono lavoro futuro committano soltanto dopo l'ammissione di un dispatcher, entro tre secondi. Un errore o un esito incerto dà503 e rollback; le chiavi idempotenti consentono il retry. Il repository limita l'intera transazione a dieci secondi. I risvegli superati verificano la generazione; SMTP resta at-least-once. I webhook verificano firma e ambiente e riconciliano solo le entità pertinenti; le GET non chiamano Stripe.
Neon Realtime richiede PostgreSQL18, regione e configurazione abilitate. API e browser mantengono autorizzazioni distinte per sede, cliente, gruppo e rider: lo stream contiene revisioni, non snapshot o contatti. Restano rinnovi delle capability e recuperi su rete/focus, senza polling dei dati. La quota Functions, i limiti Workflow, database ed egress devono essere misurati sul rilascio; nessun cambio di piano è implicito.
Prima del cutover eseguire la migrazione e `pnpm runtime:bootstrap` in anteprima; `--apply` allinea proiezioni/ACL e ammette i job mancanti o bloccati nella stessa transazione, senza cambiare i dati economici. Richiede `PIZZAOS_ENVIRONMENT=test` e database di test esplicito. La ripetizione conserva revisioni e job già coerenti. Per una chiamata esterna a Vercel configurare World, token amministrativo Workflow, team, progetto, ambiente e deployment esatti; non usare l'OIDC ottenuto da env pull come credenziale Workflow. I dettagli operativi sono nel [modulo jobs](src/jobs/README.md).
La bonifica strutturale usa `pnpm menu:cleanup-legacy` in anteprima e `--apply` per le sole scelte obsolete rilevate. Menu e configurazioni commerciali ordinarie restano nel pannello admin. Le prove locali e il build non certificano migrazione, quote, job o aggiornamenti cloud: consultare il [registro online](online-deployment.md) per l'ultima versione realmente provata.

Il comando opt-in [`benchmark:runtime --run`](src/benchmarks/README.md) misura su uno schema locale isolato il dataset sintetico1000ordini/100gruppi/5000email, due sedi e venti identità. Le sue misure distinguono cache fredda/calda, costi CPU, protocollo PostgreSQL e contesa; non sostituiscono il soak Neon né la misurazione dei GB-hour Vercel.
Auth.js0.41.3 e adapter PostgreSQL1.11.3 usano tabelle dedicate; Nodemailer10.3.1 e l'override peer restano espliciti. L'accesso email è provato con SMTP e PostgreSQL locali, separatamente dalla consegna del provider online.
## Pilot analytics and rider delivery extensions

`src/pilot-extensions.ts` composes the canonical ordering service with delivery access and transactional analytics. The production runtime uses `createOperationalEmailServices` to share one outbox/promotions/analytics-decorated PostgreSQL repository with ordering, groups, delivery/rider and durable jobs. Email snapshots commit atomically with canonical transitions; per-entity durable email jobs send SMTP outside locks. Order APIs and webhooks do not await SMTP. Rider memberships are separate from store-operator memberships; the trusted-server `riderProgress` entry checks the active assignment inside the order write transaction. Generic order action/read routes do not grant rider permissions.

- `GET /v1/pilot/stores/:id/analytics`: five metrics using `period=today|last_7_days|last_30_days|custom`, with `fromDate`/`throughDate` for inclusive custom dates. Store `timeZone` is an IANA zone; existing pilot stores default to `Europe/Rome`.
- `GET /v1/pilot/rider/session` and `GET /v1/pilot/rider/deliveries`: rider identity and minimized own-assignment views.
- `POST /v1/pilot/rider/deliveries/:id/dispatch`, `/complete`, `/failure`: delivery progress and issue reporting; mutation responses are empty 204, failure body is `{note}`.
- `GET|POST /v1/pilot/stores/:id/riders`, `PATCH /v1/pilot/stores/:id/riders/:riderId`: operator-managed rider access.
- `GET /v1/pilot/stores/:id/deliveries` and `PUT /v1/pilot/orders/:id/assignment`: assignments/issues and manual assignment `{riderId}`.

Every extension inherits proxy authentication and server authorization. Rider DTOs omit customer email and provider/refund details. Open delivery issues block rider progress until reassignment; cancellation/refund stays on the canonical operator workflow. Completion consumes stock and settles cash through the same canonical transition, then the analytics journal captures the terminal date once. Historical terminal orders without an observed transition are not backdated.

Delivery assignments, issues and analytics entries are canonical entities committed atomically with order changes. See `.agents/design/2026-11-05-pilot-integration/` and the module READMEs. Browser acceptance: `pnpm exec playwright test --config playwright.pilot-extensions.config.ts`.

## Catalogo e preferenze

### Importazione e recupero delle ricette

Il [riscontro del 2 dicembre 2026](data/menu-pizzaos-2026-12-02.md) documenta l'allineamento commerciale del menu pubblicato **La Pizza Speciale** al menu commerciale fornito, con la fotografia dei 43 prodotti, le verifiche online e la distinzione dalle scorte e schede alimentari preesistenti. Non richiede deploy né modifica i comandi di importazione. La [normalizzazione del 3 dicembre](data/catalog-reference-normalization-2026-12-03.md) registra la rinomina dei riferimenti tecnici al prefisso PizzaOS e la verifica dei dati online.

Per la nuova bozza dimostrativa completa del 25 novembre usare invece l'[importazione isolata](data/menu-demo-2026-11-25.md): aggiunge una sola bozza e scorte demo separate, senza riconciliare ricette di altri menu. Richiede `PIZZAOS_ENVIRONMENT=test` e database `pizzaos_test`; l'analisi è il default e `--apply` applica sotto lock. La ripetizione non cambia dati o revisioni; modifiche successive dell'operatore bloccano la reimportazione invece di essere sovrascritte. Verifica: `src/isolated-demo-menu.test.ts`.

Per modifiche ordinarie usare **Admin ââ€ ’ Menu** e **Magazzino**. Il precedente caricamento del pilota era una trascrizione dal pannello: salvava ricette testuali, senza riferimenti al magazzino. `menu-import.ts` e `menu:import` riconciliano ingredienti, prodotti e scelte; il manifest separa nomi originali e descrizioni promozionali. Il [manifest del recupero del 24 novembre](data/menu-recipes-2026-11-24.json) documenta fonte e verifiche residue.

Da questa directory, con `DATABASE_URL` dell'ambiente scelto già esportata:

```powershell
pnpm menu:import data/menu-recipes-2026-11-24.json
pnpm menu:import data/menu-recipes-2026-11-24.json --apply
```

Il primo comando esegue soltanto SELECT e analisi. Il secondo ricalcola e applica sotto il lock del repository. Non pubblica menu e non modifica prezzi, ordini o riserve. Ripetere il comando non cambia record, ID o revisioni. Per una nuova importazione includere `draft` nel manifest, con ID stabile, sezioni, prodotti e scelte: inserisce/aggiorna la bozza e riusa identità e dosi note. ID o nome del menu devono identificare una sola bozza. Controllare il rapporto prima di applicare; corrispondenze ambigue bloccano la transazione.

La ricerca normalizza maiuscole, accenti, spazi e apostrofi. I refusi si risolvono con alias espliciti confrontati con la fonte, mai unendo automaticamente nomi simili. Nomi composti e varianti rimangono distinti. Non ricavare ingredienti dalle nuove descrizioni catchy.

Le dosi `null` mantengono il dato da verificare; le scorte `null` indicano giacenze non tracciate. Magazzino ed editor mostrano campi vuoti **Da verificare**; zero indica scorta esaurita confermata. Dosi note e scorte esistenti si conservano. Le unità restano intere nella stessa convenzione delle ricette e del magazzino; la fonte non fornisce equivalenze in grammi. Dosi sconosciute e scorte null non bloccano pubblicazione o ordinazione; i consumi sconosciuti restano non tracciati. Allergeni assenti restano non verificati. Nessun DDL aggiuntivo sullo snapshot JSONB: distribuire API e admin compatibili prima del backfill.

Verifiche: `src/menu-import.acceptance.test.ts`, `src/menu-ordering.acceptance.test.ts` e test editor admin. [Analisi e riesame](../../.agents/design/2026-11-24-menu-import/REVIEW.md).

Il [flusso Menu](../../.agents/product-definition/flows/menu-ordering.md) usa le rotte `/v1/pilot/stores/:id/menu-admin`, `/menu-images` e `/v1/pilot/food-preferences`. Il servizio conserva le bozze con revisione e pubblica il menu nella transazione del catalogo. Il solo `PUT /menu-admin/drafts` accetta richieste fino a 3 MiB. Il limite generico HTTP resta 1 MiB. La migrazione additiva crea `ordering_menu_images`, tabella per foto statiche JPEG, PNG e WebP fino a 2 MB. Dopo la migrazione verificare che il ruolo applicativo possa fare SELECT e INSERT sulla tabella. I byte restano separati dallo snapshot degli ordini.

Il preventivo convalida gruppi e scorte effettive, calcola gli extra e conserva le scelte nella riga confermata. Le preferenze si leggono sul solo account cliente. Le rotte usano l'autenticazione e il proxy già configurati.

## Verification commands

From repository root:

- `pnpm --filter @pizzaos/checkout-api test`
- `pnpm --filter @pizzaos/checkout-api typecheck`
- `pnpm --filter @pizzaos/checkout-api lint`
- `pnpm --filter @pizzaos/checkout-api build`
- `pnpm architecture:check`
- `pnpm exec playwright test --config playwright.individual.config.ts`

The last command starts two real Next apps and an isolated test-only service harness. Fake identity/provider adapters exist only in `tests/fixtures/individual-service.ts`; production server never imports it or accepts its test cookie. Test service ports: 3104, client 3101, admin 3102. Real PostgreSQL tests require `PIZZAOS_TEST_DATABASE_URL` with dedicated database name exactly `pizzaos_individual_test`; they are skipped otherwise. Migrate that database first. Auth tests use real Auth.js and PostgreSQL while capturing mail at the transport boundary. External Google sign-in and actual Stripe/3DS remain credential-dependent smoke checks.

SDD source: `.agents/design/2026-11-05-individual-ordering/` from repository root; persistent group collection and canonical checkout are specified in `.agents/design/2026-11-05-group-ordering/`. Product decisions D49-D55 recorded on 2026-11-05. Coupon/rewards and transactional operational emails are composed through the canonical checkout and shared repository; subscriptions, marketing automation and AI remain outside this increment. Email configuration and SMTP delivery limitations are documented in [`src/operational-emails/README.md`](src/operational-emails/README.md); SDD source `.agents/design/2026-11-05-operational-emails/`. Production privacy/legal readiness remains governed by D16/D31.

## Pizza custom ed extra pubblicati

La configurazione ingrediente opzionale `extra` memorizza Possibile extra e prezzo in centesimi. Il salvataggio sincronizza automaticamente gli extra su tutti i gusti e le formule, senza un flag di collegamento, e registra una firma commerciale. La pubblicazione rifiuta una firma superata richiedendo controllo e nuovo salvataggio. Gli extra usano prezzi e dosi correnti del Magazzino; le ricette incluse usano la stessa dose corrente. Le scorte correnti governano la disponibilità secondo la policy della sede.  Il servizio valida i gruppi specifici `PizzaTaste.customizations` e rigenera la proiezione; non accetta identità automatiche o campi sconosciuti fra le scelte specifiche. Le formule accettano quota e percentuale configurabili. Gli standard comuni si applicano nella proiezione autorevole; disattivare Pizza custom conserva la sorgente e nasconde soltanto le formule. Persistenza nella configurazione canonica PostgreSQL. [Regole e casi limite](../../.agents/product-definition/flows/menu-ordering.md).

## Extra correnti dal Magazzino

Il servizio proietta gli extra abilitati con prezzo completo sul catalogo pizza pubblicato, sia nella lettura cliente sia nel preventivo, senza modificare lo snapshot commerciale delle ricette incluse. Il salvataggio Magazzino ha effetto immediato: scorta nulla o positiva mostra l’extra, zero segue la policy della sede. Gli extra con scorta nulla restano ordinabili e non generano giacenze numeriche al completamento; le quantità note sono riservate e scaricate normalmente. Prezzi incompleti non sono offerte implicite; dosi mancanti non impediscono l’offerta e non generano consumi fittizi. [Flusso e casi limite](../../.agents/product-definition/flows/menu-ordering.md).

Copertura locale API: `src/pizza-catalog.acceptance.test.ts`. Browser: `pnpm exec playwright test --config playwright.inventory-extras.config.ts`, porte 3831/3832/3834 e directory `.next-inventory-extras-e2e`; verifica scorta/prezzo/dose al blur con ricaricamento e visibilità immediata di extra ignoti, positivi e a zero. Nessuna nuova evidenza online.

Le dosi ignote delle ricette, dei formati impasto e degli extra non bloccano pubblicazione, preventivo o checkout. Restano null; il servizio non inventa riserve né consumi. Contributi noti e ignoti allo stesso ingrediente producono una dose totale ignota. Identità ingrediente e allergeni restano nella composizione. Zero segue la policy della sede anche con dose ignota; prezzo extra mancante resta bloccante. Verifica: `src/optional-recipe-doses.test.ts`.


`IndividualProduct.showRecipeInMenu` è una preferenza di presentazione della bozza, conservata alla pubblicazione e nel catalogo pubblico. Sono ammessi solo booleani; campo assente equivale a visibile. Non modifica ricetta, allergeni o disponibilità. Copertura HTTP: `src/menu-ordering.acceptance.test.ts`.

## Box e Menu dal catalogo

Box e Menu usano lo stesso risolutore, riferimenti della stessa bozza e `mealSelections`; le Box aggiungono quantità per scelta, min/max/ripetizioni e prodotti sempre inclusi. Il servizio valida riferimenti, composizioni non annidate, limiti e prezzi di tutte le combinazioni; impedisce l’eliminazione dei riferimenti, anche fissi. Quantità conservate nella normalizzazione, fingerprint, gruppo, aggiunte e snapshot/email. Quote e checkout ricostruiscono ricette e riserve; la proiezione pubblica rispetta policy scorte/cardinalità senza esporre dosi. Le vecchie Box dal Magazzino restano in bozza, richiedendo riconfigurazione esplicita prima della pubblicazione; non sono ordinabili nel nuovo contratto. Nessuna migrazione DDL o pubblicazione online implicita. Test `src/catalog-boxes.acceptance.test.ts`; [flusso e casi limite](../../.agents/product-definition/flows/menu-ordering.md#configurazione-box).

Le categorie accettano `hidden` booleano; il servizio omette quelle nascoste dalla vista pubblica, mantenendo i prodotti necessari alle composizioni con `standaloneAvailable: false` quando non appartengono a nessuna categoria visibile. Il flag è derivato e non accettato come configurazione. Il preventivo canonico vieta soltanto le nuove righe singole, dopo la gestione delle quote già pagate; Box/Menu, storico e riserve dei componenti mantengono le regole esistenti. Quote, checkout, gruppo e aggiunte condividono la guardia. Test `hidden-menu-categories.acceptance.test.ts`; [regole e casi limite](../../.agents/product-definition/flows/menu-ordering.md#categorie-non-visibili).


## Bonifica dei gruppi di sviluppo

`pnpm --filter @pizzaos/checkout-api groups:cleanup-development` produce un’anteprima; `--apply` annulla i gruppi non inviati e riusa rimborsi/riconciliazione persistenti. Richiede `PIZZAOS_ENVIRONMENT=test` e un `DATABASE_URL` del solo database `pizzaos_test`. Caricare i valori server tramite un file locale ignorato o l’ambiente del processo; non inserirli negli argomenti del comando o nei log.

Con `STRIPE_SECRET_KEY=sk_test_…` riconcilia i tentativi prima di elaborare gli anticipi. Senza Stripe usa automaticamente `unpaidOnly`: nessuna chiamata al provider e nessuna modifica ai gruppi con pagamenti o checkout pendenti, verificati sotto lock. Il report distingue annullati, bloccati e rimborsi pagati/pendenti/falliti/rimborsati. Ordini inviati, account, catalogo e registro economico restano conservati. La ripetizione non duplica rimborsi. Dopo --apply il codice di uscita è 2 se rimangono gruppi bloccati o rimborsi pendenti/falliti; il report descrive il recupero necessario. [Specifica e bonifica effettiva](../../.agents/design/2026-11-30-single-cart/design.md).

## Informazioni pubbliche della sede

`IndividualStore.publicInformation` è salvato nel documento canonico della sede; omissione conserva il valore precedente, `{}` lo rimuove. La validazione accetta solo campi noti, testi semplici fino a 2000 caratteri e URL http(s) senza credenziali fino a 2048. Le letture del catalogo includono indirizzo confermato e `openingHours`, proiezione del calendario settimanale senza capacità/revisione; il calendario operativo resta privato. `openingHours` inviato in scrittura non diventa fonte di verità. [Flusso e test](../../.agents/product-definition/flows/store-configuration.md#informazioni-pubbliche-del-locale).

## Notifiche push ordine

Il modulo `src/order-push` possiede iscrizioni Web Push e messaggi outbox canonici distinti. Il repository decorato è condiviso da ordine, rider e gruppo; registra solo nuove transizioni per iscrizioni già presenti. Il dispatcher `push` usa i job durevoli esistenti, invia fuori dal lock, con lease di 60 secondi, deadline assoluta HTTP di 15 secondi e massimo dieci tentativi con backoff fino a quindici minuti. Rispetta Retry-After limitato alla stessa finestra; 404/410 disattivano l’endpoint. I retry esterni restano at-least-once; il tag stabile aiuta il dispositivo a sostituire il duplicato dello stesso evento.

Le route autenticate sono `GET /v1/pilot/push?storeId=...&endpoint=...`, `POST /v1/pilot/push/subscriptions` con `{storeId,subscription}` e `POST /v1/pilot/push/unsubscribe` con `{storeId,endpoint}`. L’endpoint nel GET è facoltativo: `subscribed` si riferisce al solo browser/sessione corrente. Mutazioni richiedono la stessa origine verificata dal proxy; sui sottodomini la sede deve coincidere con quella assegnata. Demo, identità nel body e destinazioni push non ammesse vengono rifiutate. Gli endpoint sono limitati ai provider FCM, Mozilla, Apple e Windows su HTTPS, senza redirect.

La registrazione lega account, origine, sede ed hash della sessione Auth.js senza salvare token di autenticazione. Logout disattiva tutte le iscrizioni di quella sessione; ogni dispatch ricontrolla sul database che essa esista e non sia scaduta. Le notifiche degli ordini gruppo vanno all’organizzatore, usando i risultati aggregati dei rimborsi senza rivelare dati dei partecipanti. I payload includono solo stato, ordine e tag, senza contatti, indirizzi o note.

Abilitare esplicitamente `ORDER_PUSH_ENABLED=true` e configurare `ORDER_PUSH_VAPID_PUBLIC_KEY`, `ORDER_PUSH_VAPID_PRIVATE_KEY`, `ORDER_PUSH_VAPID_SUBJECT` (URL HTTPS o contatto mailto operativo). Generare una sola coppia VAPID per ambiente; mantenere privata la chiave segreta. Il client riceve solo la chiave pubblica dall’API. Assenza di abilitazione disattiva l’invito; configurazione abilitata ma incompleta/non valida impedisce l’avvio invece di promettere consegna. Nessun CMS o campo admin gestisce queste credenziali infrastrutturali.

Prima del rilascio applicare `pnpm --filter @pizzaos/checkout-api migrate`: la migrazione estende in modo additivo il vincolo dei tipi di job per includere `push`, senza eliminare code esistenti. Nessuna tabella aggiuntiva per iscrizioni o messaggi. Usare chiavi e origini dell’ambiente corretto e provare una push reale su dispositivi consentiti. L’implementazione e i test locali non attestano pubblicazione o consegna remota.

Verifica locale dedicata: `pnpm exec vitest run services/checkout-api/src/order-push.contract.test.ts services/checkout-api/src/order-push.http.test.ts services/checkout-api/src/order-push.auth.test.ts services/checkout-api/src/order-push.sender.test.ts --maxWorkers=2`; provider e sessioni sono iniettati, senza invii remoti.

## Immagine header delle sedi

`POST /v1/pilot/stores/:id/header-images` applica gli stessi permessi, formati e limiti di upload del logo, con ottimizzazione fino a 1920 px. `PUT /v1/pilot/stores/:id` attiva `headerImageId` con revisione e controllo appartenenza/formato; omissione conserva, null ripristina. `GET .../header-images/:imageId` espone pubblicamente solo l’immagine attiva; le altre richiedono accesso operatore. Il catalogo pubblico e l’identità del dominio includono il riferimento. Nessun DDL aggiuntivo. [Flusso e casi limite](../../.agents/product-definition/flows/store-configuration.md#immagine-header-del-menu-cliente).


### Impasti nei Menu e nelle Box

Le selezioni dei figli accettano `doughOptionId` per pizze e panini con scelta pane configurata, limitatamente alle opzioni ammesse. Preventivo e checkout calcolano supplementi, ricette, scorte e snapshot dal catalogo autorevole. La disponibilità combinata considera le varianti impasto senza moltiplicare il numero di prodotti distinti; le ripetizioni della stessa alternativa condividono impasto e personalizzazioni. Il campo opzionale è conservato negli snapshot economici delle entità interessate. [Comportamento e recupero](../../.agents/product-definition/flows/menu-ordering.md#impasto-delle-pizze-nei-menu-e-nelle-box).

## Palette del client

`IndividualStore.clientPalette` è un oggetto `{ primary, secondary }` con codici #RRGGBB oppure null. PUT revisionato conserva il campo omesso e ripristina con null; validazione rigorosa prima della coercizione HTTP, permessi e conflitti standard. La palette appartiene alla sede, è pubblica in catalogo/ordering-site e partecipa alla proiezione realtime. Persistenza nel documento canonico della sede. Le varianti visuali sono derivate dal package brand e non salvate singolarmente. [Flusso](../../.agents/product-definition/flows/store-configuration.md#palette-del-client).

Lo [storage canonico](src/entity-ordering-storage/README.md) e la [primitiva di transazione](src/persistence/README.md) hanno contratti distinti. La procedura per il cambio writer e il recupero dei run precedenti è nel [runbook dedicato](entity-storage-cutover.md).

Per configurare nello stesso commit SQL il ruolo runtime già esistente, impostare esplicitamente `PIZZAOS_DATABASE_APPLICATION_ROLE` al suo nome durante `migrate` con la connessione owner diretta. Il controllo dei privilegi effettivi impedisce di lasciare scritture amministrative sul controllo storage o sul marker Realtime, anche quando i default grant erano ampi. Nessuna credenziale viene creata o ruotata. [Contratto e prova indipendente](src/storage-permissions.contract.test.ts).

## Pane e impasti dei panini

La bozza menu salva `sandwichBreadCatalog` tramite le API menu esistenti: nessuna scelta, pani dedicati dal Magazzino oppure impasti delle pizze con consumo del formato standard. La pubblicazione rigenera le opzioni autorevoli e rifiuta ricette base che contengono già una voce del pane attivo, senza cancellarla automaticamente. Il catalogo pubblico omette la sorgente e le dosi; prezzi, allergeni, disponibilità e riserve usano la scelta effettiva anche nei gruppi e nei Menu/Box. L’eliminazione guidata include i collegamenti dei pani dedicati, anche inattivi, e ne richiede la sostituzione. Test indipendenti `src/sandwich-bread.acceptance.test.ts`; scorte, concorrenza, metadati non attendibili e rimozione in `src/sandwich-bread-stock.acceptance.test.ts`. Nessuna prova online implicita.

## Automazioni coupon e orari promozionali

`customer-engagement` configura per sede recupero inattività, coupon abbinato alla recensione e orari per tipo. GET/PATCH `/v1/pilot/stores/:id/marketing-automations`, GET `/v1/pilot/stores/:id/marketing-automations/deliveries`; sessione operatore, precondizioni per campo e ruoli verificati nel commit. Scheduler e assegnazione idempotenti riusano le tabelle engagement e il repository canonico, senza nuove migrazioni. [Flusso proprietario](../../.agents/product-definition/flows/customer-profile.md#coupon-automatici-per-inattività-e-dopo-ordine), [verifiche](../../.agents/design/2026-12-04-marketing-automations/REVIEW.md). L'inattività usa solo date effettive del journal completamenti; nessuna retrodatazione da createdAt. Nessuna attivazione o invio remoto implicito.

## Garanzia prezzi

Il servizio espone `POST /v1/pilot/stores/:id/cart-prices` e `POST /v1/pilot/groups/:id/prices`. La garanzia individuale vive nella persistenza canonica con identificatore derivato da sede e token privato del browser. Le finestre precedenti restano disponibili per confrontare i carrelli recuperati. Il writer rimuove a piccoli lotti lo storico scaduto da oltre sette giorni quando salva nuove condizioni della stessa sede. La garanzia condivisa è un dato del gruppo.

Il preventivo e la riserva verificano le condizioni della garanzia insieme a disponibilità e benefici. L'identificatore del browser non entra nell'ordine. La ripresa di un tentativo già registrato usa l'idempotenza e il totale conservato. [Flusso cliente](../../.agents/product-definition/flows/customer-ordering-and-payment.md#garanzia-sui-prezzi-del-carrello) · [Gruppi](../../.agents/product-definition/flows/group-ordering.md#garanzia-condivisa-sui-prezzi).

## Apertura e collaudo sandbox tramite MCP

Il server MCP test verifica il database effettivo prima di abilitare l’apertura e il collaudo. L’apertura revisionata usa il writer della sede e la verifica anonima del catalogo. Il collaudo riusa checkout, riconciliazione Stripe, transizioni di ordine e autorizzazione rider. Le prove SDK usano identità e provider isolati. [Configurazione e prove](mcp-pilot.md#configurazione-del-collaudo-ordini).

Le [mance dopo la consegna](../../.agents/product-definition/flows/customer-ordering-and-payment.md#mancia-dopo-la-consegna) usano le API `/v1/pilot/orders/:id/tip` e `/v1/pilot/stores/:id/tips`, il registro SQL `delivery_tips` e il webhook firmato `/v1/stripe/connect-webhook`. [Proprietà del servizio e prove](src/delivery-tips/README.md) · [Configurazione operativa](pilot-operations.md#attivazione-delle-mance-stripe-connect).

Le aggiunte del cliente sono ammesse fino a `accepted` incluso. Quote e invio verificano lo stato nella transazione autorevole; un delta irrisolto blocca anche `prepare`. I retry idempotenti conservano il recupero dopo il passaggio di stato. [Regole e regressioni](../../.agents/product-definition/flows/customer-ordering-and-payment.md#regole-di-modifica-approvate).

## Visualizzazione Operativa

`/v1/pilot/stores/:storeId/operational-board` restituisce il piano operatore. I suffissi `/settings`, `/orders/:orderId/work`, `/depart` e `/orders/:orderId/reschedule` gestiscono le transazioni di sede. Configurazione e lavorazioni sono conservate nelle entità canoniche esistenti. Il cambio di fascia aggiorna proiezioni di occupazione, orario cliente e outbox nella stessa transazione. [Flusso](../../.agents/product-definition/flows/operations-and-delivery.md#visualizzazione-operativa).

`GOOGLE_ROUTES_API_KEY` configura una chiave server per Compute Route Matrix. In assenza della chiave o di una tratta valida il servizio applica la velocità di riserva della sede e contrassegna la stima. [Documentazione del provider](https://developers.google.com/maps/documentation/routes/compute_route_matrix).

## Limiti HTTP

Il servizio Fastify applica prima dei gestori una finestra di 60 secondi per rete, classe e istanza. Impostare solo interi positivi. I valori iniziali sono 600 per `PIZZAOS_RATE_LIMIT_ORDINARY`, 60 per `PIZZAOS_RATE_LIMIT_ACCESS` (Auth.js, demo, OAuth e verifiche telefono), 300 per `PIZZAOS_RATE_LIMIT_INTEGRATION` (MCP e integrazioni di piattaforma) e 600 per `PIZZAOS_RATE_LIMIT_WEBHOOK` (Stripe e Connect). Le sole letture GET di mode, session e dello stato di una verifica telefono consumano la quota ordinaria, così il polling non esaurisce i tentativi di accesso. Una configurazione invalida impedisce l'avvio. Ripristinare il valore precedente o ometterlo per usare il default.

La chiave di rete del proxy viene accettata solo dopo la verifica del proxy. Altrimenti si usa l'indirizzo della piattaforma Vercel o quello della connessione diretta. Il limite è locale a una cache di 10.000 chiavi per processo. Evizione, riavvio e più istanze possono aumentare la quota effettiva. Restano separati i controlli persistenti per telefono e gruppi. Le richieste oltre soglia ricevono HTTP 429 con Retry-After in secondi, senza eseguire il gestore. Le firme dei webhook restano obbligatorie. I proxy client e admin inoltrano Retry-After. Verifiche in `src/http-app.test.ts`.

## Quantità necessaria per prodotto

Magazzino gestisce `IndividualIngredient.productDose` insieme alla scorta nella stessa unità. Ogni utilizzo, anche come extra o pane dedicato, usa la dose corrente. Solo gli impasti per formato restano indipendenti. Le quantità storiche di ricette ed extra servono per inizializzare il valore più frequente. Il Menu gestisce i riferimenti e la preparazione. La stima operatore usa le porzioni intere al netto delle riserve della sede. La modifica tramite `InventoryApi` richiede valore e unità attesi, null disattiva il consumo e omissione conserva. Gli ordini già riservati mantengono le quantità originarie.

### Unità e Quantità AI

POST /v1/pilot/stores/:id/inventory/quantity-suggestions richiede un operatore della sede e da 1 a 20 ID distinti. Il provider riceve nomi canonici indicizzati e propone unità e dose o null. La generazione registra il consumo senza scrivere scorte. La conferma usa la mutazione atomica inventory. Il cambio di unità verificato richiede revisione, nome, unità, scorta e dose attesi e i tre valori finali. Con scorta positiva incompatibile serve il valore esplicito nella nuova unità. Le conversioni compatibili devono essere esatte e le riserve impediscono il cambio.

Quando cambia la dimensione dell’unità di un impasto, le dosi note dei formati del pubblicato e delle bozze sono modificabili prima della conferma. La proposta deriva dalla dose AI per prodotto e dal rapporto tra la dose del formato e la precedente dose per prodotto. In assenza di quest’ultima si assume un pezzo di riferimento per gli impasti a pezzi, altrimenti si propone la dose AI. La conferma richiede tutti i formati interessati con ID menu e formato, valore atteso e nuova dose positiva. Anche il pane da impasto pizza segue il formato predefinito.

## Conservazione dei dati dei clienti

Il workflow `retention.yml` usa il ruolo di migrazione già riservato a GitHub sul solo database del pilota. Esegue ogni giorno alle 03:37 UTC un lotto con `pnpm --filter @pizzaos/checkout-api exec tsx src/retention-command.ts --apply`. Per una lettura senza scritture sostituire l’ultimo argomento con `--preview`. Richiede `PIZZAOS_MIGRATION_DATABASE_URL`, `PIZZAOS_EXPECTED_DATABASE_HOST` e `PIZZAOS_EXPECTED_DATABASE_NAME`. Nessun parametro HTTP, Admin o MCP. Eseguire esclusivamente sullo schema migrato con writer a entità. I conteggi non contengono recapiti. Un errore dopo il commit può riguardare l’invio, eseguire una nuova simulazione e verificare lo stato prima di intervenire.

Per un’istanza individuale verificata, il gestore tecnico imposta insieme `RETENTION_USER_ID` e `RETENTION_EMAIL` in un ambiente riservato, prima in simulazione poi in applicazione. La richiesta non avvia altre pulizie. Se il risultato non è un singolo account, riesaminare identità, sessioni, ordini, ruoli, diritti e vincoli. Non forzare l’eliminazione. Per una sospensione serializzare la gestione in una transazione con SELECT FOR UPDATE su ordering_storage_control id 1, aggiornare customer_retention.held sulla singola identità verificata e confermare la riga prima del commit. Usare anche order_note_holds per la contestazione sul singolo ordine. La revoca segue gli stessi lock. Un vincolo non recupera dati già cancellati.

La chiusura per inattività richiede `PIZZAOS_SUPERADMIN_EMAILS` completa. Sul pilota solo SMTP di test con `OPERATIONAL_EMAIL_TEST_RECIPIENTS`, `OPERATIONAL_EMAIL_FROM` e `OPERATIONAL_SMTP_URL` nei segreti dell’ambiente. La configurazione è da completare prima dei primi avvisi. Nessun fallback verso destinatari reali. Se configurationMissing o uncertain sono positivi, verificare gli invii con l’identificativo warning_id e il fornitore. Solo dopo riconciliazione certa si può confermare l’istante di accettazione o liberare una prenotazione sicuramente non inviata, sotto lo stesso lock, a parità di utente e warning_id. Non anticipare mai la data. Il nuovo accesso invalida la prenotazione.

Lotti per esecuzione fino a 50 ordini e 50 gruppi, 100 messaggi per canale e 100 coupon. Monitorare gli arretrati e rieseguire in caso di saturazione. Le copie esterne, i log di piattaforma, la casella di assistenza e la bonifica dopo ripristino richiedono controlli distinti. Prima di riaprire un database ripristinato riconciliare sospensioni, richieste e cancellazioni con evidenze successive al backup.

La [procedura di backup e ripristino](../../scripts/pilot-backup/README.md) copre lo schema applicativo e i media. La prova tecnica distrugge il cluster isolato e non esegue azioni del cliente. Non sostituisce la riconciliazione post-ripristino.

La manutenzione giornaliera delle coordinate parte dal tredicesimo giorno dall’acquisizione. Rimuove anche quelle senza data, escludendo le sedi e proteggendo ordini e gruppi con consegne in corso. Controllare il conteggio coordinates e la successiva chiusura dei casi differiti. Gli avvisi di inattività del pilota usano solo il trasporto di test con mittente, SMTP e destinatari autorizzati. Non registrare un avviso riuscito se manca la consegna al trasporto. Proteggere gli account indicati in PIZZAOS_SUPERADMIN_EMAILS.

## Carte simulate nelle demo commerciali

La configurazione server PIZZAOS_COMMERCIAL_DEMO_STORE_IDS è una lista di ID sede esatti separati da virgola, vuota per default. Il runtime la applica soltanto con PIZZAOS_RELEASE_TARGET=sandbox, PIZZAOS_ENVIRONMENT=test e database verificato da isOrderingTestDatabase. Il pilota e la produzione sono esclusi. Le credenziali Stripe di test della piattaforma restano richieste dal runtime condiviso. La sede non ha bisogno di un conto per la simulazione. La pubblicazione e l’associazione verificata del titolare restano responsabilità di onboarding. Nessuna nuova API di attivazione.

Il catalogo espone simulatedCard=true per il checkout individuale e di gruppo abilitato. acceptingCards indica la disponibilità Stripe. POST /v1/pilot/checkouts richiede simulation pari a paid o declined per la carta simulata con saldo positivo. Ometterlo in tutti gli altri casi. Nessun valore nullo, dato carta, wallet. Per i gruppi lo stesso esito è richiesto sul saldo carta positivo e sulle quote simulate. Ogni quota richiede anche expectedCents uguale all’importo ricalcolato. Una quota simulata è incompatibile con autorizzazioni Stripe in corso o anticipate. Aggiunte e mance restano disabilitate sugli ordini simulati. Il servizio verifica la sede nella transazione di prenotazione, con blocco condiviso sulla registrazione Connect, e salva esito, riserve e idempotenza insieme. Il campo simulatedCard dell’ordine sopravvive ai cambi di modalità. Non esiste un identificatore di pagamento o rimborso Stripe per questi ordini. La simulazione non è una prova di pagamento MCP.

Prove locali in mcp-commercial-demo.contract.test.ts, operational-checkout-payment.test.tsx, restaurant-onboarding-ui.contract.test.tsx, order-push.contract.test.ts ed operational-emails/emails.test.ts. Non attestano un collegamento Stripe reale o un rilascio sandbox.

## Sandbox simulata

La build sandbox/test con PIZZAOS_SANDBOX_MODE=demo usa sandbox-api.ts
senza workflow Nitro o cron. Il servizio non avvia il runtime operativo.
Sono ammessi solo health, acquisizione del lead e sessione demo sui due
host configurati. Il database deve essere pizzaos_sandbox sul ramo e col
ruolo fissati. [Pubblicazione](../../.agents/product-definition/architecture/pilot-deployment.md#pubblicazione-manuale-delle-sole-demo-simulate).

## Sandbox operativa e ricezione privata

Per ciascun profilo isolato usare lo SHA della versione Pilot verificata scelta per quel profilo.
La composizione Nitro non installa workflow o cron. Il controllo di avvio
verifica progetto Vercel, host Neon, ruolo applicativo, database e modalità.
La build di produzione seleziona sempre il ricevitore isolato. Senza
PIZZAOS_COPY_RECEIVER=private il runtime di produzione resta chiuso.

1. Verificare schema e privilegi col workflow commerciale verify. Per un archivio
   nuovo verificare separatamente progetto, ramo, database e identità SuperAdmin
   nel Pilot. Solo il proprietario sul database selezionato esegue il singolo
   blocco SQL generato con tsx src/entity-ordering-storage/initialization-command.ts
   e PIZZAOS_RELEASE_TARGET, PIZZAOS_VERIFIED_SUPERADMIN_EMAIL. L'output è privato.
   Il blocco blocca le tabelle, conserva i lead, inizializza solo l'archivio vuoto
   e verifica l'esito. In caso di timeout rileggere il controllo, il numero di
   record, l'identità e i lead. Il retry identico vale solo prima di ogni attività.
2. Configurare PIZZAOS_SUPERADMIN_EMAILS e PIZZAOS_COPY_PRIVATE_KEY distintamente
   sulle API. Ogni chiave privata Ed25519 PKCS8 resta nel suo progetto.
   Per ciascun altro ambiente configurare PIZZAOS_COPY_<AMBIENTE>_PUBLIC_KEY
   SPKI e PIZZAOS_COPY_<AMBIENTE>_PRIVATE_ORIGIN. Le origini consentite sono
   https://api.pilot.pizzaos.app, https://api.sandbox.pizzaos.app e
   https://pizzaos-production-api.vercel.app. Solo Pilot e Sandbox richiedono
   PIZZAOS_COPY_PRODUCTION_AUTOMATION per il dominio protetto di Produzione.
3. Per Sandbox usare PIZZAOS_SANDBOX_MODE=operational sui quattro progetti,
   PIZZAOS_ENVIRONMENT=test e PIZZAOS_RIDER_ORIGIN=https://rider.sandbox.pizzaos.app
   solo sul gestionale. Lasciare assenti dominio ordini e integrazioni esterne
   eccetto [Stripe di prova dedicato](#stripe-di-prova-dedicato).
   Produzione usa il solo progetto API dedicato con ambiente production.
4. Verificare PIZZAOS_RELEASE_SHA rispetto alla versione selezionata per il singolo
   ambiente e controllare i deployment senza alias prima della promozione.
   Verificare i [protocolli di copia e accesso](src/restaurant-onboarding/README.md#copia-selettiva-fra-ambienti)
   anche durante un ripristino. Le API degli altri ambienti possono avere SHA diversi.
   Verificare rifiuto anonimo, invito dal Pilot, anteprima in ogni direzione,
   stato ricevuta dopo conferma esplicita e ciclo in contanti in Sandbox.
   Un ripristino dei deployment non deve azzerare l'archivio o rieseguire la demo.

### Stripe di prova dedicato

Nella sola API operativa Sandbox impostare insieme PIZZAOS_SANDBOX_STRIPE_SECRET_KEY
(sk_test_), PIZZAOS_SANDBOX_STRIPE_ACCOUNT_ID (identità acct_ della piattaforma
dedicata, distinta dal Pilot), PIZZAOS_SANDBOX_STRIPE_WEBHOOK_SECRET (whsec_)
e PIZZAOS_SANDBOX_RECONCILE_AUTH (token casuale dedicato di almeno 32 caratteri
ASCII stampabili senza spazi). Lo stesso token serve come secret dell'ambiente
GitHub pizzaos-sandbox per sandbox-reconcile.yml. Il workflow su main richiede
ogni dieci minuti la riconciliazione via POST /v1/internal/sandbox-reconcile
con Bearer, senza cookie, Origin, body o query. L'endpoint non accetta ordini
o sedi in input. Il ciclo locale esamina solo gli ordini con carta e conto
associato che richiedono lavoro. Un 204 conferma il ciclo, non il saldo di
ogni tentativo ancora incerto. Senza carte il ciclo autenticato non interviene.
Nel solo Client Sandbox impostare NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY (pk_test_)
della stessa piattaforma alla build. Assenza di tutte le chiavi mantiene i soli
contanti. Configurazioni parziali API o credenziali ordinarie sono escluse.

#### Conti Connect per addebiti diretti di prova

Abilitare Connect nella piattaforma Stripe dedicata alla Sandbox prima della
prima copia. Per ogni sede italiana il servizio usa un conto di test con
`controller.fees.payer=account`, `controller.losses.payments=stripe`,
`controller.requirement_collection=stripe` e `controller.stripe_dashboard.type=none`.
Stripe addebita le commissioni simulate al conto connesso.
La configurazione segue le [proprietà del controller](https://docs.stripe.com/connect/migrate-to-controller-properties)
senza richiedere esenzioni per i conti Custom.

Per ogni nuovo conto completare una volta la registrazione ospitata da Stripe
in modalità test. Fino alla conferma restano disponibili gli ordini in contanti.

1. Verificare che il conto associato alla sede appartenga alla piattaforma
   dedicata e che il metadato `pizzaosSandbox` coincida con l'impronta della sede.
2. Se la dashboard Stripe non offre il collegamento, generare un
   [Account Link](https://docs.stripe.com/api/account_links/create) con il solo
   SDK server e la chiave di test della piattaforma. Usare
   `stripe.accountLinks.create` con `account` pari all'ID verificato,
   `type` pari a `account_onboarding` e sia `refresh_url` sia `return_url`
   impostati su `https://admin.sandbox.pizzaos.app`. Aprire il link riservato
   nella sessione di collaudo senza copiarlo nei log. Se scade, generarne uno nuovo.
3. Controllare l'indicazione di account di test e i dati fittizi. Scegliere
   «Usa numero di telefono di test» e «Usa codice di test». Completare la
   simulazione su Stripe. Non inviare `tos_acceptance` dall'API.
4. Al ritorno, verificare lo stato della sede dopo l'evento `account.updated`
   o un nuovo ingresso dal Pilot. La carta richiede `charges_enabled` vero e
   `card_payments` attivo. Il ritorno al gestionale da solo non attesta l'esito.

Configurare gli eventi Connect di test su https://api.sandbox.pizzaos.app/v1/stripe/connect-webhook
per account.updated, payment_intent.*, refund.* e charge.refunded. Il corpo
originale viene verificato prima della riconciliazione. Solo i conti locali con
permesso carta attivo ricevono nuovi ordini. Usare le
[fixture Stripe Connect](https://docs.stripe.com/connect/testing?accounts-namespace=v1)
e la [simulazione di registrazione](https://docs.stripe.com/connect/testing-verification?accounts-namespace=v1)
solo in questa piattaforma. Nessun documento, conto bancario reale o dato del titolare.

In caso di errore verificare lo stato Stripe per la sede e la ricevuta
`sandbox-stripe-direct` in `ordering_entity_records`. Il namespace entra
nell'impronta dei metadati insieme a piattaforma e sede. Le ricevute
`sandbox-stripe-connect` restano archiviate. Prima del passaggio verificare
che i tentativi sui conti Custom non abbiano prodotto PaymentIntent. In caso
contrario sospendere il passaggio per preservarne la riconciliazione.
Conservare lo storico e non spostare ricevute fra i due namespace.

La verifica dell'esito della copia recupera il conto. Prima di crearne uno
il servizio cerca un conto con la stessa impronta anche se manca la ricevuta
locale. Se trova più corrispondenze, sospende l'associazione.
L'ingresso SuperAdmin dal Pilot tenta tre sedi
pendenti per volta. Le richieste scadute oltre la finestra di sicurezza
richiedono verifica del conto per metadati prima di qualsiasi intervento.
Non azzerare le ricevute o cambiare piattaforma su un archivio già associato.
Controllare separatamente il catalogo, gli eventi ricevuti e un pagamento
riconciliato sul conto giusto. La prova in locale sostituisce il trasporto HTTP.

Il profilo Sandbox operational-stripe-test-v2 impedisce di ripristinare il
lettore Custom dopo la prima operazione sul nuovo conto. Il registro confronta
il profilo completo, quindi anche una futura pubblicazione privata deve usare
una fonte compatibile. Il ricevitore installato e il protocollo restano invariati.
