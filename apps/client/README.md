# @pizzaos/client

## Produzione pubblica

Il profilo pubblico richiede `PIZZAOS_RELEASE_TARGET=production`, `PIZZAOS_ENVIRONMENT=production`,
`PIZZAOS_PRODUCTION_MODE=public`, `PIZZAOS_SERVICE_URL=https://api.pizzaos.app`, senza ricevitore privato
o modalità Sandbox. Fornire lo stesso profilo durante build e avvio. Su un host pubblico valido,
`GET /api/deploy-probe` restituisce solo target, modalità, superficie e revisione Git completa
da `PIZZAOS_RELEASE_SHA`. Le proprietà di misurazione del Pilot sono escluse.

Usare `PIZZAOS_APP_ORIGIN=https://client.pizzaos.app`, senza alias legacy o origine rider.
Le sedi usano il sottodominio assegnato. In assenza di sedi pubblicate il menu resta vuoto.
Impostare `PIZZAOS_ORDERING_DOMAIN=pizzaos.app` e un `PIZZAOS_PROXY_SECRET` dedicato di almeno 32 caratteri.
Con `PIZZAOS_PAYMENTS_DISABLED=true` non configurare la chiave pubblicabile Stripe.
Con incassi abilitati deve essere operativa. Le route demo restano chiuse. La build distingue
i dati del browser anche dopo il riuso dello stesso dominio. Le sottoscrizioni push precedenti
vengono confrontate con la chiave pubblica VAPID prima di inviare l’endpoint al servizio.
Solo una richiesta di attivazione dell’utente può rinnovare una sottoscrizione incompatibile.

Il Pilot con `PIZZAOS_PILOT_ALIASES=dedicated` richiede target pilot, ambiente test e lo stesso
schema di indirizzi sotto `pilot.pizzaos.app`, incluso il dominio degli ordini.

## Sandbox operativa

Il profilo operativo usa client.sandbox.pizzaos.app, target sandbox,
ambiente test, PIZZAOS_SANDBOX_MODE=operational, origine Client esatta,
segreto proxy dedicato e API https://api.sandbox.pizzaos.app.
Il cliente apre /invito dal link privato, conferma la maggiore età ed entra.
Una risposta incerta richiede di verificare la sessione prima di riaprire
il link. La sede si sceglie sul dominio generale senza wildcard o dominio
rider. Oltre ai contanti di prova, il checkout individuale ammette Stripe
Elements se la sede ha il proprio conto di prova pronto e la build usa
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY di test della piattaforma dedicata.
La guida mostra i tre numeri ufficiali da inserire nei campi Stripe, Link
è disabilitato. La policy del documento ammette Stripe.js e 3DS solo
nelle pagine operative con sessione verificata. L'invito privato e il
profilo senza chiave restano chiusi a script e frame esterni.
[Configurazione del servizio](../../services/checkout-api/README.md#stripe-di-prova-dedicato).

Gli ordini si aggiornano ogni dieci secondi con pagina visibile e al
ritorno in primo piano, senza invalidare il carrello. Se la verifica
della sessione è temporaneamente indisponibile si può riprovare
sulla stessa pagina senza riscattare di nuovo l’invito.

## Build demo separata

La demo su `client.sandbox.pizzaos.app` richiede target `sandbox`, ambiente
`test`, `PIZZAOS_SANDBOX_MODE=demo`, origine Client esatta, segreto proxy
dedicato e API `https://api.sandbox.pizzaos.app`. Nessun dominio ordini
o origine rider. L'invito della landing apre la simulazione locale.
Senza sessione demo la pagina rimanda alla landing Sandbox, anche da
`/poc` e dai link diretti. Niente ordini persistenti, OAuth, analytics
o push. Il footer ritorna alla stessa landing senza attribuzione.
In Sandbox carrello, ordini, profilo e preferenze restano nella memoria di
sessione della scheda e ripartono dai dati iniziali al nuovo ingresso.

Il client generale del pilota riconosce anche client.pilot.pizzaos.app
con dominio ordini configurato. La sessione resta locale all'host.
I sottodomini delle pizzerie restano invariati. [Ingressi](../../.agents/product-definition/architecture/pilot-deployment.md#ingressi-permanenti-del-pilota-tecnico).

## Verifica telefono

Completamento dopo login e profilo usano `PhoneVerificationApi` con WhatsApp principale e alternativa SMS esplicita dopo il cooldown condiviso, poi confermano il numero tramite il contratto contatto/profilo con prova privata. Contatti preesistenti utilizzabili come legacy; nuovi numeri richiedono verifica. Il widget non salva autonomamente e conserva esiti incerti e bozze. [Flusso](../../.agents/product-definition/flows/platform-integrations.md#verifica-del-numero-cliente); test `phone-verification-fields.test.tsx`, `contact-completion.test.tsx` e contratto profilo.

## Caricamenti operativi

Il [coordinatore nella composizione](src/composition/ordering-data/README.md) condivide sessione, sedi, catalogo e contesto tra route e tema. Revisioni, recupero connessione e cambi di identità invalidano i dati pertinenti; preventivi e pagamenti restano autorevoli nel servizio. Menu/carrello/checkout usano navigazione client anche nei collegamenti principali. La CTA carta mostra una cifra soltanto dal preventivo autorevole; l'icona account attende la verifica della sessione prima di diventare navigabile. [Contratti e piano](../../.agents/design/2026-12-05-client-loading/design.md).

## Promozioni attivabili

La [feature promozioni](src/features/store-promotions/README.md) presenta carosello, elenco e dettaglio in `/ordina/promozioni`, con configuratore del catalogo esistente e attivazione esplicita. Le righe conservano il riferimento server della singola offerta, anche nei carrelli condivisi. Condizioni e prezzi appartengono al servizio; [regole e casi limite](../../.agents/product-definition/flows/promotions-and-loyalty.md#promozioni-attivabili-della-sede).

## Profilo cliente operativo

`/ordina/profilo` presenta dati personali con conferma esplicita, dati fiscali autosalvati, nascita confermata, wallet/coupon, piani e comunicazioni. La [feature](src/features/customer-profile/README.md) consuma contratti pubblici; [regole e casi limite](../../.agents/product-definition/flows/customer-profile.md). Piani acquistati con carta in un flusso separato, con recupero della richiesta originale. Il browser non conserva segreti pagamento. Verifica: `pnpm exec playwright test --config playwright.checkout-profile.config.ts` dalla root; fixture isolate e provider simulati non attestano un rilascio o pagamenti online.

## Purpose

Client app for the PizzaOS mobile-first ordering experience.

Il proxy pilota conserva `x-request-id` generato dal backend, anche su errori 500/503. I payload errore possono includere `requestId` oltre a codice e messaggio; il recupero del tentativo esistente rimane invariato. [Diagnostica backend](../../services/checkout-api/observability.md).

## Ownership

This app owns:

- route structure under `app/`
- client-facing composition and interaction flows
- client feature modules under `src/features`
- app-level local API and demo-state coordination under `src/composition`

This app does not own shared package APIs or admin and landing code paths.

Il flusso operativo predefinito usa i contratti pubblici di `@pizzaos/domain` (`IndividualApi` e le estensioni gruppo/promozioni) tramite adapter HTTP same-origin della composizione. Catalogo, ordini e pagamenti persistenti appartengono al servizio checkout.

Il POC autenticato usa separatamente `ClientApiContract`: `src/composition/api/local-client-api.ts` adatta seed e persistenza locale alla demo deterministica. Non è il repository del flusso operativo. Fonti funzionali e casi limite sono nell'[inventario corrente](../../.agents/product-definition/flow-inventory.md).

## Aggiornamenti operativi

Nel POC la schermata ordini avanza con timer locali deterministici: è intenzionale e rende la demo ripetibile. Il
confine `ClientApiContract` espone comunque `getLiveUpdates`, con cursore riprendibile ed eventi versionati per stato
ordine, disponibilità prodotto, slot e tracking. Il flusso operativo usa invece revisioni Neon Realtime dirette
dal browser e contratti pubblici del dominio, senza polling dati o SSE. La timeline, le revisioni e i conflitti di disponibilità sono server-authoritative:
un checkout che trova uno slot o un prodotto non più disponibile riceve un conflitto tipizzato (`slot_unavailable`,
`product_unavailable` o `inventory_changed`) e deve ricaricare il catalogo prima di un nuovo tentativo.

## Feature Map

- `app/layout.tsx`: root metadata and layout shell
- `app/page.tsx`: client route entry
- `app/menu/page.tsx`: menu browsing route with section preselection support
- `app/group-order/page.tsx`: group order locale con contributi personali, riepilogo partecipanti e checkout unico dell'host
- `app/ordina/gruppo`: carrello condiviso persistente con inviti reali, anticipi per quota e checkout finale del creatore; separato dal POC locale
- `app/product/[id]/page.tsx`: product detail route with guided customization flow
- `app/cart/page.tsx`: cart review route with quantity updates and checkout entry
- `app/checkout/page.tsx`: contatti per ordine, consegna/ritiro, slot, tip, mock payment, and confirmation route
- `app/ordina/ordini/page.tsx`: persistent customer order history, active timeline, order actions and reorder
- `app/orders/page.tsx`: separate demo orders, simulated tracking, notifications and feedback
- `app/rewards/page.tsx`: loyalty, reward, coupon, and subscription overview route
- `src/composition/client-shell.tsx`: mobile-first home shell, reorder prompt, and reset UI
- [`src/features/menu`](src/features/menu/README.md): menu browsing
- [`src/features/customization`](src/features/customization/README.md): product choices
- [`src/features/cart`](src/features/cart/README.md): individual cart
- [`src/features/group-order`](src/features/group-order/README.md): local group cart
- [`src/features/checkout`](src/features/checkout/README.md): checkout flow
- [`src/features/orders`](src/features/orders/README.md): customer order lifecycle
- [`src/features/order-push`](src/features/order-push/README.md): consenso e attivazione delle notifiche push dopo l’invio operativo
- [`src/features/order-confirmation`](src/features/order-confirmation/README.md): pagina di conferma condivisa dopo l'invio riuscito individuale e finale gruppo
- [`src/features/feedback`](src/features/feedback/README.md): post-order ratings
- [`src/features/loyalty`](src/features/loyalty/README.md): points and rewards
- `src/features/products`: extended catalog view using menu and cart behavior
- `src/features/navigation`: bottom navigation
- `src/composition/client-demo-state.ts`: local storage hydration and reset helpers
- `src/composition/api/local-client-api.ts`: local `ClientApiContract` repository for catalog, cart, checkout, orders, loyalty,
  coupons, group order, and tracking
- `src/composition/api/client-api-provider.tsx`: contract provider consumed by client UI features

## Pagamenti reali

La carta è raccolta esclusivamente da Stripe Elements. Configurare `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` nel client e
la [configurazione runtime del servizio](../../services/checkout-api/README.md#environment-and-local-setup), incluse le origini in `PIZZAOS_ALLOWED_ORIGINS`; nessun segreto Stripe o
numero carta deve essere inserito in `localStorage`, props, contratti di dominio o log. Il backend è la source of truth
per tentativi, idempotenza e conferma operativa.

Il carrello operativo è in `/ordina/carrello`, con controlli e riepilogo nello stile del POC; il checkout dedicato è in `/ordina/checkout`. Le due schermate condividono il draft reale e gli adapter HTTP. Il riepilogo del carrello è una stima dei prodotti; il servizio conferma disponibilità, consegna e totale al checkout. Per il pilota sandbox usare `pk_test_…` nel client, `sk_test_…`, webhook test e `PIZZAOS_ENVIRONMENT=test` nel servizio. La demo autenticata continua a simulare i pagamenti. Prova browser isolata: `pnpm exec playwright test --config playwright.individual-cart.config.ts` (porte 3741/3744, `.next-client-cart-e2e`).

## Shared Dependencies

- `@pizzaos/brand`
- `@pizzaos/domain`
- `@pizzaos/mock-data`
- `@pizzaos/ui`

## Commands

From repository root:

- `pnpm --filter @pizzaos/client dev`
- `pnpm --filter @pizzaos/client build`
- `pnpm --filter @pizzaos/client lint`
- `pnpm --filter @pizzaos/client typecheck`
- `pnpm --filter @pizzaos/client test`
- `pnpm architecture:check` from the repository root

## Telemetria del menu nel pilota

`NEXT_PUBLIC_PIZZAOS_MENU_TELEMETRY_ENABLED=true` attiva il raccoglitore del menu individuale solo nella build di collaudo con API telemetria del pilota configurata. L'impostazione è assente per impostazione iniziale. Non costituisce una preferenza del cliente e non autorizza da sola il rilascio commerciale. La demo, il menu del gruppo, la modifica ordine e i cataloghi con prodotti riservati non producono questi eventi.

Una card visibile almeno al 50% nella pagina attiva conta una volta per apertura e posizione. L'apertura della scheda conta il clic sulla card. Il proxy inoltra l'ID del menu, la revisione della griglia, la posizione nella categoria, l'ID prodotto e il tipo evento. Le richieste non trasmettono cookie, referrer, chiavi di rete, ricerca, testo libero o coordinate. I lotti sono best effort e limitati a 30 eventi. [Test del client](src/test/menu-telemetry.test.tsx)

## Environment

- `NEXT_PUBLIC_CLARITY_PROJECT_ID`: optional Microsoft Clarity project ID. When unset, the Clarity tracking script is not rendered.
- `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY` e `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID` abilitano la mappa nel dettaglio Ordini. Abilitare Maps JavaScript API e Routes API con fatturazione e quote, creare un ID mappa JavaScript e limitare la chiave browser alle due API e alle origini di ordinazione. La chiave degli indirizzi del checkout resta nel servizio. [Configurazione Google](https://developers.google.com/maps/documentation/javascript/routes/start)
- Google tag measurement ID is currently configured as `G-VVZ3HVXHX8` in `app/google-tag.tsx`.

## Vercel

- Create a dedicated Vercel project for this app.
- Set `Root Directory` to `apps/client`.
- Keep install and build aligned with the app-level `vercel.json`.
- Use `GET /api/deploy-probe` on any assigned domain to confirm that a request reaches the client app. A Vercel-level
  403 before this route responds points to project/domain protection or DNS routing outside the app code.

Impostare `PIZZAOS_ORDERING_DOMAIN` sul progetto con il wildcard configurato. La composizione risolve il sito tramite il servizio e usa l'origine del dominio assegnato. Menu, ordine individuale e gruppo operano nella sede risolta. Percorsi demo e selezione multisede restano disponibili sull'origine pilota. Gli alias cliente precedenti in `PIZZAOS_CLIENT_LEGACY_HOSTS` usano le regole storiche fino a un'eventuale associazione. [Configurazione per ambiente](../../.agents/product-definition/architecture/pilot-deployment.md#sottodomini-delle-sedi).

## Primo flusso individuale persistente

Pubblicato il 5 novembre 2026 su `https://client.pizzaos.app`, deployment `dpl_CiDb5zmoSTrPnebTdhq3zsGEJmcm`, collegato al backend e database test. Verificati online accesso Google, Stripe Elements con challenge 3DS, ordine fino al completamento rider e tre email operative Delivered. Versioni, evidenze e limiti sono nel [verbale del servizio](../../services/checkout-api/online-client-verification.md); non è ancora un'apertura commerciale e la sede fittizia è richiusa ai nuovi ordini.

Il flusso operativo `/ordina` usa il contratto pubblico `IndividualApi` di `@pizzaos/domain`, fornito dalla composizione attraverso un adapter HTTP same-origin. È l'esperienza predefinita della home. Il POC si apre solo con la sessione demo verificata dal servizio; `PIZZAOS_MODE` non seleziona più la modalità.

Il proxy `/api/pilot/*` raggiunge `services/checkout-api` tramite `PIZZAOS_SERVICE_URL`, `PIZZAOS_PROXY_SECRET` e `PIZZAOS_APP_ORIGIN` server-only. Le credenziali devono corrispondere alla configurazione del servizio. `/accesso` fornisce accesso italiano Google/magic link e logout protetto da CSRF; Auth.js e la persistenza appartengono al servizio. Nessuna identità o integrazione di pagamento simulata è attivabile dal browser nel runtime reale.

La feature `src/features/individual-ordering` gestisce composizione guest, preventivo server, conferma ordine carta/contanti, aggiornamento note, annullamento e riordino, aggiunte con conferma del delta e recupero pagamento. Il draft locale scade sette giorni dopo l'ultima modifica; non conserva contatti o dati pagamento. Per la carta occorre `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`. Le conferme e il 3DS usano Stripe Elements; stato ordine e pagamento provengono dal servizio. Per ordini, quote di gruppo, aggiunte e mance nuove, Elements usa il conto Connect della sede indicato dal servizio. Il preventivo o il contesto del gruppo fornisce la disponibilità carta. La conferma verifica il conto del tentativo prima di passare il client secret a Stripe. Il recupero dei pagamenti di piattaforma usa il contesto originario. La navigazione live rimanda esclusivamente al flusso persistente.

La composizione riceve revisioni Neon Realtime e rilegge soltanto i dati invalidati. Rinnova le autorizzazioni brevi e recupera su rete/focus, senza polling dati o SSE. Draft e note in modifica sono conservati durante gli aggiornamenti remoti. [Lifecycle condiviso](../../packages/realtime/README.md); configurazione, migrazioni e dipendenze esterne nel README del servizio.

## Ordine di gruppo persistente

Da `/ordina` si accede a `/ordina/gruppo`: il carrello corrente diventa automaticamente un **Carrello condiviso**, senza form di creazione o scadenza. Il gruppo riceve un nome alimentare stabile sostantivo–aggettivo; i partecipanti usano il nome account oppure quello generato per ospiti, modificabile soltanto da questi ultimi. La pagina presenta il QR già visibile, il link con condivisione e le persone espandibili; menu, carrello e checkout usano percorsi distinti ma lo stesso gruppo attivo. Entrando da invito con scelte della stessa sede se ne conferma il trasferimento prima dell’ingresso; il retry trasferisce una sola volta. Il servizio conserva roster, contesto attivo e permessi; le capability restano in cookie HttpOnly. Esiste un solo carrello operativo: l’invitato può lasciarlo eliminando le proprie scelte (dopo rimborso riuscito se pagate); l’organizzatore può annullarlo per tutti e richiedere i rimborsi. Dopo uscita/annullamento si riparte individuale vuoto. Non esistono sospensione o selettore di carrelli condivisi.

Ogni partecipante autenticato può pagare anticipatamente la propria quota con carta; prezzo e scelte pagate restano bloccati, con ingredienti riservati dal servizio. Al primo incasso la pizzeria vede **Ordine di gruppo ancora in corso**, senza poter avviare la preparazione. Il creatore modifica le scelte non pagate, accede alla conferma finale e copre il residuo con carta o contanti, con un indirizzo e slot unici. I rimborsi sono richiesti dal pagante o dalla pizzeria: prima dell’invio eliminano quelle scelte e richiedono all’invitato un nuovo ingresso dal link; dopo l’invio sono monetari e conservano la comanda. `GroupOrderingApi` è fornito da `src/composition/api/group-ordering-api.ts`; nessun fallback locale o saldo fidato nel browser. Le richieste di trasferimento originali sono conservate come composizione browser finché il servizio le conferma, senza cancellare successive modifiche locali.

Verifica browser: `pnpm exec playwright test --config playwright.group-ordering.config.ts tests/e2e/persistent-group.spec.ts` (porte 3501/3502/3504, build directory `.next-group-e2e`, output `test-results/group-ordering`). Google/Stripe esterni richiedono le configurazioni descritte sopra; il fixture test non è importato dal runtime produzione. La regressione del checkout individuale corrente usa `playwright.checkout-alignment.config.ts` e `tests/e2e/operational-checkout.spec.ts`; la suite individuale combinata è allineata al checkout e allo storico dedicati nel gate `pnpm verify:web`. [Evidenze e limiti della candidata](../../.agents/design/2026-11-30-neon-realtime/REVIEW.md).

`PIZZAOS_BUILD_DIRECTORY` consente una directory Next isolata per verifiche locali; in assenza usa `.next`. Usare directory diverse tra dev server e build contemporanei. Le directory `.next-*` e i risultati dei test sono artefatti locali ignorati da Git.

## Coupon e fedeltà persistenti

Il checkout individuale e quello dell'organizzatore gruppo ricevono `PromotionsApi` dalla composizione e presentano inserimento coupon e scelta compatta del premio. Saldo, impegni, regole e movimenti sono nel profilo. Il servizio calcola percentuali in sequenza, importi fissi e premio sui prodotti. Il riepilogo distingue lordo, benefici, netto e consegna. Un coupon senza beneficio effettivo non consuma utilizzi; richiede correzione prima dell'invio.

Il browser conserva solo codici/riscatto nella composizione e nel tentativo originale, senza saldi o sconti fidati. Il server impegna coupon/punti con l'ordine, ripristina all'annullamento e accredita una volta al completamento. Il gruppo beneficia solo l'host. A totale zero, conferma esplicita carta senza raccolta dati Stripe; a importo positivo Elements resta obbligatorio.

Verifica: `pnpm exec playwright test --config playwright.promotions-loyalty.config.ts`, porte 3601/3602/3604, build directory `.next-promotions-e2e`, risultati `test-results/promotions-loyalty`; include baseline individuale e gruppo. [Feature e port](src/features/promotions/README.md).

## Demo autenticata

Aprire `/poc` e inserire la password demo. Lo stesso accesso resta disponibile da `/accesso` inserendo `poc@pizzaos.app`. La password è configurata solo nel servizio con `PIZZAOS_DEMO_PASSWORD`. Senza configurazione l'accesso demo è disabilitato. Google e magic link restano i metodi di accesso operativo. La demo mostra la barra identificativa ed `Esci`, con dati locali resettabili e carta interamente simulata senza Stripe.

Il pulsante ricevuto dopo il form della landing apre `/poc` senza chiedere la password. Il proxy inoltra il solo POST di accesso al servizio, che verifica origine e pass prima di rilasciare la sessione demo. [Flusso POC](../../.agents/product-definition/flows/poc-and-interface.md).

La [copertina del menu](src/features/menu/components/ordering-cover.tsx) è condivisa tra POC e ordinazione operativa. Su `/` e `/ordina` sono mostrati il nome e lo stato di apertura della sede restituiti dal servizio, con accesso al menu e al gruppo persistente.

`src/composition/session-mode.ts` verifica la modalità con il servizio usando cookie e credenziali server; errori o cookie falsi non attivano il POC. Il middleware limita i vecchi URL POC alla demo e reindirizza gli altri utenti a `/ordina`. Una sessione demo che apre `/ordina` torna alla home POC. Il servizio blocca ogni API operativa per le sessioni demo. Cookie e carrelli POC restano distinti dal draft reale; logout non cancella il carrello reale.

Eseguire `pnpm exec playwright test --config playwright.session-demo.config.ts` dalla root per accesso, isolamento, checkout carta simulato e logout.

## Identità visiva

I caricamenti usano la [pizza animata condivisa](src/features/loading/README.md), con grafica bold a 115 px, otto tranci che si staccano e ricompaiono e versione statica con movimento ridotto. La pizza è centrata nell'area disponibile; i messaggi esistenti restano soltanto per gli screen reader. Il componente appartiene al client; non modifica le attese API né la logica di ordine/pagamento. [Regole e casi limite](../../.agents/product-definition/flows/poc-and-interface.md#caricamenti-del-client).

L'ordinazione reale e la demo condividono la palette e gli asset ufficiali esposti da `@pizzaos/brand`. La copertina del menu conserva la fotografia decorativa e presenta il logo della sede quando configurato dal Profilo admin. Il logo compare anche nell'accesso sul dominio assegnato. La copertina usa il riquadro 184×63 con cover predefinito. Il ritaglio salvato si applica al menu e all'accesso e il colore scelto riempie lo spazio libero attorno al logo. Nome della pizzeria, logo, stato e contenuti provengono dal servizio. `StoreLogo` usa PizzaOS se il logo manca o non si carica. Accesso generico e demo mantengono il logo ufficiale tramite `BrandLogo` di `@pizzaos/ui`. Tutte le pagine condividono il footer «Powered by PizzaOS» con link alla landing, raggiungibile anche sopra le barre fisse. [Configurazione logo e verifiche](../../.agents/product-definition/flows/store-configuration.md#logo-della-sede).

Il tema client usa Poppins, superfici calde, testo blu, accenti sabbia/arancio e un arancio scuro accessibile per le azioni con testo bianco. Colori di successo, avviso ed errore sono semantici e distinti dal brand. I moduli del client consumano i token condivisi anche nei flussi gruppo, personalizzazione, carrello, checkout e post-ordine. Contratti e verifiche dell'allineamento: [SDD del brand](../../.agents/design/2026-11-24-brand-alignment/design.md).


## Pagina Ordini operativa

La navbar **Ordini** apre `/ordina/ordini`, con UI/UX del POC alimentata dai dati persistenti dell'account. La [feature](src/features/orders/README.md) presenta ordini in corso, storico e dettagli acquistati; la [composizione](src/composition/README.md) collega aggiornamenti, riordino nel draft e aggiunte esistenti. Tracking GPS, feedback e centro notifiche sono esclusi. L'ospite può accedere e tornare alla pagina; conferme individuali/gruppo, vecchie ancore e `/orders` operativo raggiungono la stessa destinazione.

Verifica browser isolata: `pnpm exec playwright test --config playwright.customer-orders.config.ts`, porte 3761/3764, `.next-customer-orders-e2e`, risultati in `test-results/customer-orders`. La suite usa soltanto identità e provider del fixture, senza certificare il deploy online.

## Informazioni del locale

`/ordina/informazioni?sede=<id>` mostra i dati pubblici della sede tramite `IndividualApi`, anche agli ospiti. `store-information-shell.tsx` seleziona la sede e gestisce caricamento/errori; `src/features/store-information` presenta contatti, mappa, calendario settimanale e informazioni configurate nell'admin. `OrderingCover` espone il punto di domanda a sinistra del profilo quando riceve una sede reale. [Comportamento e casi limite](../../.agents/product-definition/flows/store-configuration.md#informazioni-pubbliche-del-locale).

## Informative clienti

I PDF in public/privacy sono accessibili senza autenticazione. Il componente PrivacyLinks associa il documento della sede solo al suo identificativo verificato. Vedi [informative clienti](../../.agents/product-definition/flows/customer-profile.md#informative-clienti).
