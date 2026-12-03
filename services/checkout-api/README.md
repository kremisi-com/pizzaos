# @pizzaos/checkout-api

La scelta flessibile conserva la coppia `slotId`/`flexibleSlotId`, valida estremi contigui e giorno locale e assegna una sola finestra disponibile durante la verifica. La finalizzazione del preventivo applica il 3% dopo gli altri benefici sui soli prodotti non pagati, con breakdown coerente e fingerprint canonico. I campi persistono negli snapshot economici JSON delle entità interessate. [Regole e casi limite](../../.agents/product-definition/flows/customer-ordering-and-payment.md#scelta-di-data-e-orario); test `src/flexible-ordering.acceptance.test.ts` e `src/flexible-promotions.acceptance.test.ts`.

`GET /v1/pilot/stores/:id/ingredients/:ingredientId/removal` restituisce agli operatori un piano revisionato con tutti i riferimenti nel pubblicato e nelle bozze salvate. `POST` sullo stesso percorso applica scelte esaustive di rimozione/sostituzione e cancella la voce di Magazzino in una sola transazione, incrementando la revisione menu e aggiornando le revisioni live del catalogo. Il servizio rifiuta piani obsoleti, sostituti invalidi e ingredienti riservati da ordini individuali o gruppi. Gli ordini storici restano immutati. [Flusso e verifiche](../../.agents/product-definition/flows/store-configuration.md#eliminazione-guidata-di-un-ingrediente).

La policy `IndividualStore.outOfStockBehavior` governa scorte zero: `allow`, `disable` (default), `hide`. Si salva con la configurazione sede e con la revisione corrente; omissione in un aggiornamento preserva il valore precedente. Scorta null è non tracciata per ogni ingrediente e non blocca pubblicazione/ordine. Il servizio proietta `soldOut` per distinguere Esaurito dall’indisponibilità manuale, filtra i riferimenti nascosti e valida quote/checkout con le stesse regole anche per gruppi e aggiunte. Le riserve registrano soltanto ingredienti tracciati al checkout: un rifornimento successivo non viene consumato dagli ordini accettati con null/zero consentito. La policy appartiene alla configurazione canonica della sede. Test: `src/stock-policy.test.ts`, suite HTTP menu/pizza/impasti e `pnpm exec playwright test --config playwright.stock-policy.config.ts`. [Specifica corrente](../../.agents/product-definition/flows/store-configuration.md#scorte-non-tracciate-e-prodotti-esauriti).


## Responsibility

Owns durable individual ordering for the pilot: Auth.js identity, store configuration and operator invitations, authoritative catalog/prices/recipes, delivery bands, slot and inventory reservations, checkout, Stripe payments/refunds, restaurant acceptance and fulfillment, and atomic live revisions. Client and admin call versioned HTTP contracts; neither accesses this implementation or its database.

## Public HTTP surface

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

La configurazione include `logoBackgroundColor` (#RRGGBB/null) e `logoCrop` ({x,y,zoom}/null), proiettati anche al catalogo pubblico e all'identità del dominio. Validazione rigorosa prima della coercizione HTTP: x/y numerici finiti tra 0 e 1, zoom tra 1 e 5, nessuna chiave extra. Omissione conserva, null ripristina; nuovo logo senza crop esplicito azzera il crop, mantenendo il colore. Stessa revisione e transazione delle altre impostazioni; nessun upload o DDL per cambiare la presentazione. Test: `src/store-logo-presentation.test.ts`.

## Errori e osservabilità

Il [verbale del 23 novembre 2026](online-deployment.md#ripristino-e-collaudo-del-23-novembre-2026) documenta il ripristino dopo l'upgrade Neon a Launch, la pubblicazione sul test e il collaudo del worker allora in uso, poi riportato a zero istanze. È una prova della versione di quella data. Il runtime corrente usa i [job durevoli per entità](src/jobs/README.md), senza processo worker separato; il [registro online](online-deployment.md) distingue le verifiche dei diversi rilasci.

`diagnostics.ts` possiede classificazione, log JSON Pino, contesto asincrono e deduplica limitata a 1000 chiavi/processo (finestra 60 secondi, conteggio delle ripetizioni soppresse). API, Auth.js, PostgreSQL, pagamenti, email e job durevoli condividono l'istanza runtime. I log usano solo campi ammessi, tipi/codici e frame file/riga/colonna; body, query, header, contatti e messaggi grezzi delle eccezioni sono esclusi anche dai logger derivati. Fastify usa `LogController` dalla versione minima dichiarata, senza log automatici duplicati.

`LOG_LEVEL` controlla i log (default `info`); `PIZZAOS_RELEASE`, se valorizzato, prevale su `VERCEL_GIT_COMMIT_SHA`. Se l'override è assente o vuoto, la release usa lo SHA automatico Vercel, poi `local` se manca anche lo SHA. Questa precedenza descrive il codice, non attesta la rimozione dell'override sul deployment corrente. `SENTRY_DSN` abilita facoltativamente il reporter: assente significa nessun invio esterno. SDK Sentry 11 con raccolte automatiche disabilitate, eventi manuali sanitizzati e filtro finale; errori previsti 4xx esclusi. Flush SDK limitato a 1500ms, protezione esterna a 2000ms; la funzione HTTP attende completamento/chiusura e tenta flush. I job sospesi riprendono dal loro checkpoint; gli errori incerti sono registrati senza serializzare dati personali nel workflow. L'admin conserva gli stati operativi canonici, senza pannello di stack trace.

Firma webhook Stripe non valida dà 400; guasto successivo dà 500/503. I retry e le riserve restano autorevoli. I bundle includono source map generate da Nitro senza contenuto sorgente; `NODE_OPTIONS=--enable-source-maps` risolve i frame HTTP. [Configurazione e prova Sentry](observability.md); [flusso corrente F23/F24](../../.agents/product-definition/flows/backend-observability.md). Il progetto Sentry è stato collegato il 20 novembre 2026 con un errore ricevuto dall'ingresso HTTP locale; rilascio/configurazione Vercel, alert e retention restano distinti da questa prova.

## Order and payment behavior

`customer-contact.ts` possiede il contatto cliente account tramite `GET/PUT /v1/pilot/customer-contact`, disponibile anche sui domini sede. La tabella dedicata `customer_ordering_contacts` è installata da `pnpm migrate` prima del rilascio del nuovo client. Il dato è isolato per identità verificata e non cambia i contatti storici degli ordini. Se manca un numero salvato, GET propone quello dell'ordine più recente con telefono; senza storico restituisce stringa vuota. PUT richiede il solo campo `phone`, ripulito e non vuoto, massimo 100 caratteri. Il client raccoglie il contatto mancante dopo accesso e permette la modifica dal profilo; il checkout legge il numero salvato senza riscriverlo a ogni ordine. Test HTTP e PostgreSQL `src/customer-contact*.test.ts`.

Il [carrello condiviso](src/group/README.md) aggiunge anticipi personali carta prima dell'invio, con prezzi e ingredienti riservati senza scadenza. Il gruppo è visibile agli operatori dal primo incasso e non entra in preparazione fino alla conferma finale autenticata del creatore. L'ordine canonico conserva il riepilogo di copertura e il registro di quote/finanziatori: il creatore paga solo il residuo, anche in contanti. Rimborsi parziali e totali tornano al finanziatore effettivo, con recupero persistente; i contanti del rider escludono sempre gli anticipi. Le regole individuali sotto restano quelle del checkout ordinario. [Specifica corrente](../../.agents/product-definition/flows/group-ordering.md).

Card is collected only by Stripe Elements. The service creates a PaymentIntent for server-calculated cents, browser confirms via Stripe.js including 3DS, and service/provider reconciliation establishes payment outcome. No raw card fields or client secret enter persistence/logs/domain entities; clientSecret is transient checkout output only.

Orders wait for acceptance after cash submission or successful card payment. Deadline from submission: requested time within 30 minutes or ASAP = 5 minutes; within 90 minutes = 10; later = 15. Expiry cancels and requests card refund. Waiting for customer on unavailable items suspends deadline and keeps resources reserved indefinitely; operator must resolve it. Only customer changes notes; before acceptance customer can add products with explicit delta confirmation/payment, never reduce prices. Every paid delta has its own durable refund ledger.

A pending/uncertain payment blocks duplicate checkout. Provider idempotency keys survive network loss/restart. Reservation expiry first reconciles/cancels with the provider, then releases only on definitive outcome. `refund_pending`, `refund_failed`, and `refunded` remain distinct from cancelled order. Failed refunds are visible/retryable. Durable jobs own the next deadline or targeted retry even with every browser closed; browser updates never advance orders locally.

La cancellazione confermata dal provider termina i retry automatici di quell'intent, anche dopo un riavvio, conservando `providerIntentId` e lo storico dell'ordine o dell'aggiunta. Il solo stato locale `cancelled/failed` non attesta questa conferma: documenti precedenti senza prova persistita, risposte incerte ed errori continuano a essere riconciliati. Il POST di riconciliazione autenticato conserva la verifica esplicita richiesta dall'utente: una nuova risposta autorevole diversa da cancelled invalida la conferma precedente e un incasso tardivo resta soggetto al rimborso canonico. La prova privata è acquisita soltanto dalla risposta autorevole del provider e non modifica DTO, revisioni ordine, eventi o email quando l'esito economico era già registrato.

## Persistence and scaling

### Tipi prodotto e Menu a fasi

`IndividualProduct.productType` distingue Pizza, Panino, Prodotto, Box e Menu. Il tipo scelto alla creazione è immutabile anche tramite API; la duplicazione lo conserva. Gli snapshot precedenti si classificano dalla struttura (identità pizza, gruppi di selezione, altrimenti prodotto), senza usare nomi commerciali o riscrivere gli ordini storici. Il Panino riceve rimozioni della ricetta ed extra correnti dal Magazzino, senza impasti e formati; la proiezione cliente omette dosi e scorte.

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

Configurare `GEOAPIFY_API_KEY` nel servizio checkout per entrambe le ricerche. Nel Profilo, **Cerca indirizzo** invia il testo alla [Geocoding API](https://apidocs.geoapify.com/docs/geocoding/forward-geocoding/) e propone civici o edifici identificati da un nome. Il gestore sceglie il risultato prima di salvare. Nel checkout, [Address Autocomplete](https://apidocs.geoapify.com/docs/geocoding/address-autocomplete/) riceve il testo e la posizione della sede per ordinare i suggerimenti.

Senza la chiave le ricerche rispondono 503. Il ritiro e i salvataggi delle sedi che conservano la posizione già registrata restano disponibili. Pubblicare il backend con la chiave server-side nell'ambiente corretto. Admin e client mostrano i crediti Geoapify e OpenStreetMap vicino ai campi di ricerca.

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

Il [flusso Menu](../../.agents/product-definition/flows/menu-ordering.md) usa le rotte `/v1/pilot/stores/:id/menu-admin`, `/menu-images` e `/v1/pilot/food-preferences`. Il servizio conserva le bozze con revisione e pubblica il menu nella transazione del catalogo. La migrazione additiva crea `ordering_menu_images`, tabella per foto statiche JPEG, PNG e WebP fino a 2 MB. Dopo la migrazione verificare che il ruolo applicativo possa fare SELECT e INSERT sulla tabella. I byte restano separati dallo snapshot degli ordini.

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

La configurazione ingrediente opzionale `extra` memorizza Possibile extra, prezzo in centesimi e dose per aggiunta (null significa da verificare). Il salvataggio sincronizza automaticamente gli extra su tutti i gusti e le formule, senza un flag di collegamento, e registra una firma commerciale. La pubblicazione rifiuta una firma superata richiedendo controllo e nuovo salvataggio. Gli extra usano prezzi e dosi correnti del Magazzino; le ricette incluse conservano le dosi pubblicate. Le scorte correnti governano la disponibilità secondo la policy della sede. Le ricette incluse restano distinte dalle dosi extra. Il servizio valida i gruppi specifici `PizzaTaste.customizations` e rigenera la proiezione; non accetta identità automatiche o campi sconosciuti fra le scelte specifiche. Le formule accettano quota e percentuale configurabili. Gli standard comuni si applicano nella proiezione autorevole; disattivare Pizza custom conserva la sorgente e nasconde soltanto le formule. Persistenza nella configurazione canonica PostgreSQL. [Regole e casi limite](../../.agents/product-definition/flows/menu-ordering.md).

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

Verifica locale dedicata: `pnpm exec vitest run services/checkout-api/src/order-push.contract.test.ts services/checkout-api/src/order-push.http.test.ts services/checkout-api/src/order-push.auth.test.ts services/checkout-api/src/order-push.sender.test.ts --maxWorkers=2 --minWorkers=1`; provider e sessioni sono iniettati, senza invii remoti.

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
