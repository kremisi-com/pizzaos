# @pizzaos/admin

## Produzione pubblica

Il profilo pubblico richiede `PIZZAOS_RELEASE_TARGET=production`, `PIZZAOS_ENVIRONMENT=production`,
`PIZZAOS_PRODUCTION_MODE=public`, `PIZZAOS_SERVICE_URL=https://api.pizzaos.app`, senza ricevitore privato
o modalità Sandbox. Fornire lo stesso profilo durante build e avvio. Su un host pubblico valido,
`GET /api/deploy-probe` restituisce solo target, modalità, superficie e revisione Git completa
da `PIZZAOS_RELEASE_SHA`. Le proprietà di misurazione del Pilot sono escluse.

Usare `PIZZAOS_APP_ORIGIN=https://admin.pizzaos.app` e `PIZZAOS_RIDER_ORIGIN=https://rider.pizzaos.app`.
Impostare `PIZZAOS_ORDERING_DOMAIN=pizzaos.app` e un `PIZZAOS_PROXY_SECRET` dedicato di almeno 32 caratteri.
Con `PIZZAOS_PAYMENTS_DISABLED=true` non configurare la chiave pubblicabile Stripe.
Con incassi abilitati deve essere operativa. Le route demo restano chiuse. La build distingue
i dati del browser anche dopo il riuso dello stesso dominio. Le sottoscrizioni push precedenti
vengono confrontate con la chiave pubblica VAPID prima di inviare l’endpoint al servizio.
Solo una richiesta di attivazione dell’utente può rinnovare una sottoscrizione incompatibile.

Il Pilot con `PIZZAOS_PILOT_ALIASES=dedicated` richiede target pilot, ambiente test e lo stesso
schema di indirizzi sotto `pilot.pizzaos.app`, incluso il dominio degli ordini.

Dopo il trasferimento verificato, impostare `NEXT_PUBLIC_PIZZAOS_PRODUCTION_AVAILABLE=true`
nelle build Admin di Pilot e Sandbox. Il selettore del SuperAdmin collega la dashboard di
Produzione senza trasferire la sessione. In Pilot lo stesso valore aggiorna la descrizione
e la conferma in Ambienti e rilasci. Il comando e le autorizzazioni restano invariati.

## Sandbox operativa

Su admin.sandbox.pizzaos.app e rider.sandbox.pizzaos.app il profilo
operativo richiede target sandbox, ambiente test, PIZZAOS_SANDBOX_MODE=operational,
PIZZAOS_APP_ORIGIN e PIZZAOS_RIDER_ORIGIN HTTPS esatti, servizio
https://api.sandbox.pizzaos.app, segreto proxy dedicato e nessun dominio ordini.
Da Pilot il SuperAdmin usa il selettore Sandbox quando copyDestinations
include sandbox. Il POST sandbox-access restituisce un invito personale.
Da Sandbox la voce Pilot apre https://admin.pilot.pizzaos.app/piattaforma
nella stessa scheda. Il Pilot usa la propria sessione o richiede l'accesso.
Nella dashboard Sandbox il SuperAdmin genera gli inviti nominativi per
gestionale, rider e cliente, da condividere privatamente. Un nuovo tentativo
con la stessa bozza nella pagina riusa requestId. I ruoli della sede
restano separati. Il riscatto avviene solo premendo Entra su /invito.
La verifica delle copie verso produzione resta nella sede di origine.

In Sandbox la coda ordini e le consegne si aggiornano ogni dieci secondi
con pagina visibile e al ritorno in primo piano. Il controllo non ricarica
il catalogo in modifica.

## Build demo separata

Su `admin.sandbox.pizzaos.app` la modalità `PIZZAOS_SANDBOX_MODE=demo`
richiede target `sandbox`, ambiente `test`, origine Admin esatta, API
`https://api.sandbox.pizzaos.app` e segreto proxy dedicato. Nessuna origine
rider o dominio ordini. L'invito della landing apre il simulatore locale.
Senza sessione demo valida si ritorna alla landing Sandbox anche da `/poc`.
Il simulatore e il profilo usano solo la memoria di sessione della scheda.
Un nuovo ingresso dal modulo riparte dai dati iniziali.
Registrazione, operazioni, console, OAuth, analytics e push restano esclusi.
Nel SuperAdmin del pilota il collegamento compare soltanto con
`PIZZAOS_SANDBOX_DEMO_AVAILABLE=enabled` e destinazione Pilot confermata.

In `/piattaforma` il selettore mostra la destinazione restituita dal
servizio e i domini previsti. Gli ambienti inattivi sono consultabili
senza navigazione. Gli [ingressi Pilot](../../.agents/product-definition/architecture/pilot-deployment.md#ingressi-permanenti-del-pilota-tecnico)
usano sessioni separate e associano anteprima e rider alla stessa famiglia di host.

## Agenti AI

Esecuzione autonoma separa il consenso per incarico dal rapporto giornaliero.
Autorizza e Attività nell’ultimo rapporto usano la stessa coda del pilota.
Il filtro Delegabili ora esclude prerequisiti di avvio aperti e attività già autorizzate.
Per una task mista il comando riguarda solo il criterio locale dell’agente.
Per T017, T052 e T055 la conferma umana ricevuta permette di preparare
la verifica in modo indipendente. Le dipendenze di chiusura restano valide.
Il pannello mostra pausa, budget, attese e cronologia del pilota. Vision e
Roadmap separano proposte e decisioni dagli incarichi importati. Il titolare
del mandato regola avvii, revisioni, interventi, proposte e categorie automatiche.
La voce riservata in /piattaforma/agenti richiede il permesso restituito dal servizio.
Il [flusso](../../.agents/product-definition/flows/restaurant-onboarding.md#agenti-ai)
distingue rapporti e attività da esecuzioni. Sul pilota il pannello PC Andrea
gestisce orari, preavviso e deroga notturna, con conferme separate del server e del PC.

## Integrazioni della piattaforma

Il superadmin gestisce `/piattaforma/integrazioni`: registro estendibile, modalità per ambiente, destinatari di collaudo e limiti di verifica telefono. Le credenziali restano sul server. Controllo comune di preparazione, salvataggi espliciti e riconciliazione degli esiti incerti nella [feature](src/features/platform-integrations/README.md). [Regole e collaudo](../../.agents/product-definition/flows/platform-integrations.md).

## Promozioni della sede

Marketing include la [gestione delle promozioni](src/features/store-promotions/README.md): elenco, bozza autosalvata e pubblicazione esplicita, collegamento prodotto/Menu/Box, condizioni economiche, visibilità e ordine in home. L’editor mostra l’anteprima mobile di banner/dettaglio e riusa la generazione AI delle foto con applicazione esplicita. Nessuna offerta commerciale viene inserita nel template.

## Clienti, campagne e piani

Le schede [Clienti e Marketing](src/features/customer-marketing/README.md) condividono la directory della sede. Clienti gestisce tag, Blacklist, Goldenlist, correzione della nascita e coupon personali. Marketing gestisce campagne e automazioni, coupon pubblici, piani e rimborsi assistiti. [Flusso proprietario](../../.agents/product-definition/flows/customer-profile.md).

## Purpose

Il proxy pilota conserva `x-request-id` generato dal backend, anche su errori 500/503. I payload errore possono includere `requestId`; i problemi operativi restano negli stati ordine/rimborso/email esistenti, mentre i dettagli tecnici si consultano nei log e in Sentry. [Diagnostica backend](../../services/checkout-api/observability.md).

Admin app for PizzaOS operations and insight-oriented workflows.

## Ownership

This app owns:

- route structure under `app/`
- admin composition and operational UX patterns
- admin feature modules under `src/features`
- application coordination under `src/composition`

This app does not own shared package internals or other app surfaces.

## Feature Map POC

La mappa seguente riguarda le feature della demo autenticata. Le superfici operative predefinite sono descritte nelle sezioni pilota di questo README; il [README della composizione](src/composition/README.md) ne descrive l'ownership. Specifiche e casi limite sono nell'[inventario corrente](../../.agents/product-definition/flow-inventory.md).

- `app/layout.tsx`: root metadata and layout shell
- `app/page.tsx`: admin route entry
- `src/composition/admin-shell.tsx`: shell composition, top-level KPIs, marketing opportunity cards, store reset, and coordination of operational features
- `src/features/store-switch`: multi-store selector with deterministic local dataset switching
- [`src/features/orders`](src/features/orders/README.md): operational orders
- [`src/features/catalog`](src/features/catalog/README.md): menu and product editing
- [`src/features/inventory`](src/features/inventory/README.md): ingredient stock
- [`src/features/marketing`](src/features/marketing/README.md): coupons and growth controls
- [`src/features/analytics`](src/features/analytics/README.md): analytics and AI presentation
- [`src/features/delivery`](src/features/delivery/README.md): delivery overview
- `src/features/integrations`: supported-only placeholder integrations for the POC scope
- [`src/features/profile`](src/features/profile/README.md): operator profile and mock billing

## Onboarding pizzerie e amministrazione PizzaOS

Nella console di produzione, Pizzerie distingue le [demo sandbox e le registrazioni dirette](../../.agents/product-definition/flows/restaurant-onboarding.md#conversione-demo-commerciale). I parametri demo e pizzeria selezionano dettagli separati. Il pilota non espone trasferimenti.

Da **Profilo → Onboarding** il gestore può avviare la [guida manuale alla configurazione della sede](../../.agents/product-definition/flows/restaurant-onboarding.md#onboarding-manuale-nel-profilo). Il percorso riusa Profilo e Regole della bacheca. L’accesso e la registrazione non lo avviano.

Il link diretto `/registrazione` apre la verifica email e il salvataggio dei dati della pizzeria. Il titolare sceglie il piano della nuova sede e avvia la prova senza carta. Alla scadenza può usare Stripe Checkout o il bonifico mensile con conferma del super admin. La registrazione permette anche di aggiungere una sede distinta. In «Integrazioni» trova stato e azioni di Stripe per gli ordini. Dalla scheda «Abbonamento» gestisce il rinnovo, la carta di rinnovo e i dati di fatturazione, consulta le fatture e salda quelle aperte e pagabili. Durante la tolleranza o la sospensione per rinnovo non riuscito, il titolare vede l’avviso e il collegamento al pagamento anche nelle altre schede operative. Il modulo carta usa `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` dello stesso account Stripe test di Checkout API.

La sidebar della console super admin collega Dashboard (`/piattaforma`), Pizzerie (`/piattaforma/pizzerie`) e Canoni PizzaOS (`/piattaforma/canoni`). La dashboard mostra indicatori e anteprima delle sedi. Nell'elenco, ricerca e filtri restano utilizzabili con il dettaglio aperto. Il dettaglio riporta i requisiti mancanti per pubblicare la sede e offre le azioni disponibili. «Entra nella pizzeria» apre l’area operativa con la sede esplicita nell’URL e una fascia persistente per tornare alla dashboard PizzaOS. Le sedi pilota compaiono nell’elenco.

La pagina Canoni mostra le fatture di tutte le pizzerie per data di emissione. Gli incassi seguono la data di pagamento. Il dettaglio della singola sede conserva lo storico. Le tre pagine si verificano nell'harness locale di `playwright.operational-domains.config.ts`.

Dal dettaglio di una sede già creata il superadmin può oscurare e riattivare il sito. La Dashboard mostra il consumo AI rilevato nel mese corrente e collega la fatturazione OpenAI. [Flussi della console](../../.agents/product-definition/flows/restaurant-onboarding.md#oscuramento-del-sito-di-una-sede).

## Shared Dependencies

- `@pizzaos/brand`
- `@pizzaos/mock-data`
- `@pizzaos/ui`

## Identità visiva

Admin, demo e area rider usano logo e pittogramma ufficiali da `@pizzaos/brand` e il componente accessibile `BrandLogo` di `@pizzaos/ui`. La palette condivisa è blu #0A384F, sabbia #DDB785 e arancio #CF5430; le azioni con testo bianco usano la variante accessibile #B74424. I moduli CSS consumano token condivisi, distinguendo errori, avvisi e successi. Il pannello mantiene densità desktop e il rider il layout mobile. Poppins è distribuito localmente con l'icona browser ufficiale, senza richieste a Google Fonts.

## Feedback nell'interfaccia

Gli esiti temporanei delle azioni (errori, successi e informazioni) vengono mostrati dal provider condiviso `src/composition/admin-toast.tsx` come toast ancorati in basso, accessibili da tastiera e con annunci screen reader. Le feature richiedono notifiche tramite il contratto pubblico di [`src/features/notifications`](src/features/notifications/README.md), senza dipendere dalla composizione. Stati di caricamento e dati operativi persistenti restano nel contesto della schermata.

## Analytics e consegne del pilota

La composizione operativa collega le [analytics reali](src/features/pilot-analytics/README.md), il [pannello assegnazioni](src/features/delivery-assignment-panel/README.md) e l'[area rider](src/features/rider-deliveries/README.md) ai port pubblici del dominio. Il rider accede da `/rider` o dal relativo host operativo, usa l'identità Google/magic link e vede esclusivamente le proprie consegne. Le appartenenze rider non concedono permessi operatore.

L'operatore abilita i rider per email, attiva/disattiva gli accessi e assegna manualmente gli ordini pronti. Un problema di consegna resta aperto e può essere risolto riassegnando, anche allo stesso rider per riprovare, oppure annullando dalla gestione ordini. L'abilitazione non invia un'email di invito: il rider apre l'indirizzo dell'area e richiede il normale accesso.

Le cinque metriche sono calcolate dal journal transazionale del servizio; il fuso IANA è configurabile nella sede. Ordini storici già terminali prima dell'attivazione del journal non vengono retrodatati usando la data di creazione. I filtri restano selezionati durante gli aggiornamenti operativi.

Verifica browser estensioni: `pnpm exec playwright test --config playwright.pilot-extensions.config.ts`, con lo stesso harness isolato dell'ordinazione individuale. Il comando non verifica DNS o credenziali esterne.

## Coupon e fedeltà live

La sezione Marketing apre «Coupon e fedeltà», che gestisce programma, premio e coupon sul servizio persistente. L'operatore autorizzato può creare, modificare e disattivare coupon, scegliere prodotti ammessi, validità, minimo e limiti. Il programma iniziale e le modifiche sono configurazioni server: nessun valore commerciale nel template. [Feature pubblica](src/features/promotions/README.md).

L'ordine mostra un riepilogo dei benefici quando presenti, con prodotti lordi/netti e totale dovuto, mantenendo le righe attribuite del gruppo. Completamento e annullamento canonici aggiornano punti e utilizzi nel medesimo repository condiviso con rider e worker. Il ruolo rider non concede accesso alla configurazione commerciale.

Verifica browser: `pnpm exec playwright test --config playwright.promotions-loyalty.config.ts`, porte 3601/3602/3604, directory Next `.next-promotions-e2e`, output `test-results/promotions-loyalty`. Le identità simulate appartengono soltanto al fixture di test.

## Clienti, campagne e abbonamenti

In [Clienti](src/features/customer-marketing/README.md) il gestore consulta la directory autorizzata per sede, dopo la ricerca può assegnare tag, Blacklist, Goldenlist e coupon personali. In Marketing i tag e la Goldenlist filtrano i destinatari delle campagne manuali. Il servizio verifica le preferenze email/push. I coupon esplicitamente pubblici sono visibili nel profilo cliente.

Nella stessa sezione, «Richiesta recensione Google» permette di salvare il link Google della sede e attivare/disattivare l’email automatica con testo fisso consultabile. Dopo consegna o ritiro il servizio programma l’orario recensione configurato (inizialmente 10:00) del giorno seguente, verifica il consenso email promozionali e limita gli invii a uno ogni 180 giorni per cliente/sede. La disattivazione ferma soltanto nuove programmazioni; le pendenti mantengono il proprio link. L’editor salva link al blur e interruttore immediatamente, con precondizioni per campo e recupero degli esiti incerti. I test locali non attestano invii reali.

Le offerte card/abbonamento hanno bozze con autosalvataggio e pubblicazione esplicita, prezzo/durata, sconto percentuale/fisso e limite ordini opzionale. I periodi acquistati si consultano nella stessa sezione, con rimborso assistito e successo solo dopo conferma del servizio. Le condizioni già acquistate restano separate dalle modifiche all'offerta.

Verifiche locali: `src/test/customer-marketing.contract.test.tsx`; browser isolato `pnpm exec playwright test --config playwright.customer-marketing.config.ts` (porte 4052/4054, `.next-customer-marketing-e2e`). Il fixture usa identità e provider in memoria; non attesta invii o addebiti esterni.

## Email operative

La coda Ordini mostra i gruppi dal primo incasso come «Ordine di gruppo ancora in corso» nella tabella unificata. La Dashboard li sintetizza nel conteggio «Gruppi aperti» di Ordini Live, senza schede estese. Gli operatori consultano persone/scelte e rimborsano quote o intero gruppo; preparazione e accettazione iniziano soltanto dopo la conferma finale. Il dettaglio dell'ordine definitivo mantiene il registro pagamenti/rimborsi e i contanti realmente dovuti. [Flusso carrello condiviso](../../.agents/product-definition/flows/group-ordering.md).

In Integrazioni, «Email operative» mostra invii in attesa, in corso, riusciti, bloccati o in retry, con destinatario, tentativi, date ed errori sanitizzati. Il pannello si aggiorna automaticamente e offre «Aggiorna invii» per riprendere una lettura. La configurazione SMTP resta server-only e i retry sono gestiti dal servizio; il guasto email non blocca la gestione dell'ordine. [Feature e port](src/features/operational-emails/README.md).

I messaggi riguardano ricevuta dopo invio, accettazione, pronto al ritiro/in consegna, annullamento ed esiti reali del rimborso. Nel gruppo riceve soltanto l'host pagante. Lo stato aggiornato resta sempre nell'app; WhatsApp rimane manuale. Le suite locali usano provider iniettati e sink SMTP con destinatari `.test`; le tre consegne email riuscite nel pilota online test sono registrate separatamente nel [verbale online](../../services/checkout-api/online-client-verification.md).

Verifica browser: `pnpm exec playwright test --config playwright.operational-emails.config.ts`, porte 3701/3702/3704, directory Next `.next-emails-e2e`, output `test-results/operational-emails`.

## Comandi

From repository root:

- `pnpm --filter @pizzaos/admin dev`
- `pnpm --filter @pizzaos/admin build`
- `pnpm --filter @pizzaos/admin lint`
- `pnpm --filter @pizzaos/admin typecheck`
- `pnpm --filter @pizzaos/admin test`
- `pnpm architecture:check` from the repository root

## Environment

- `NEXT_PUBLIC_CLARITY_PROJECT_ID`: optional Microsoft Clarity project ID. When unset, the Clarity tracking script is not rendered.
- Google tag measurement ID is currently configured as `G-CSKKSEV8MG` in `app/google-tag.tsx`.

## Vercel

- Create a dedicated Vercel project for this app.
- Set `Root Directory` to `apps/admin`.
- Keep install and build aligned with the app-level `vercel.json`.

## Domini operativi: scelta approvata

La decisione [D71](../../.agents/product-definition/decisions.md) prevede `admin.pizzaos.app` per gli operatori e `rider.pizzaos.app` per i rider, entrambi nello stesso progetto e deploy di `apps/admin` per ambiente. Il rider ha un'esperienza mobile dedicata; le applicazioni frontend restano tre.

L'app seleziona ingresso e login dall'host configurato: home operatore su `PIZZAOS_APP_ORIGIN`, home rider su `PIZZAOS_RIDER_ORIGIN`. I percorsi `/operazioni` e `/rider` restano nell'app; sugli host distinti il percorso dell'altra area torna alla home locale. `/accesso` mostra il login dedicato e fissa il ritorno nella propria area, anche in presenza di parametri URL diversi. La navigazione rider mostra solo l'area consegne e il logout.

Il collegamento «Area rider» nel pannello consegne usa l'origine rider passata dalle pagine server alla composizione. In locale senza secondo host conserva `/rider`.

Le pagine verificano la sessione sul server prima di rendere la shell riservata: appartenenza operatore/superadmin per admin, appartenenza rider attiva per rider. Un errore del servizio non concede accesso. Le API continuano a verificare ruoli, sede e assegnazioni a ogni azione. Il proxy del dominio rider inoltra solo autenticazione e API `/v1/pilot/rider/*`; rifiuta le API amministrative. Le mutazioni richiedono Origin uguale all'host corrente, senza fidarsi di header identità o forwarded inviati dal browser. Cookie e logout restano sul rispettivo host.

Configurare entrambe le origini HTTPS esatte nello stesso progetto Vercel e aggiungerle a `PIZZAOS_ALLOWED_ORIGINS` del servizio. Servono due callback Google: `https://admin.pizzaos.app/api/pilot/auth/callback/google` e `https://rider.pizzaos.app/api/pilot/auth/callback/google`. Condividere `PIZZAOS_SERVICE_URL` e `PIZZAOS_PROXY_SECRET` nello stesso ambiente. La modalità demo resta sul dominio admin e non dà accesso al rider reale.

Lasciando vuoto `PIZZAOS_RIDER_ORIGIN`, il solo host configurato mantiene entrambi i percorsi per sviluppo/anteprima; `/accesso?area=rider` conserva il ritorno rider. Nessun dominio di anteprima è autorizzato per wildcard: impostare le origini specifiche dell'ambiente e il relativo backend di test.

Cliente, admin e rider usano lo stesso backend e database all'interno dell'ambiente; test e produzione hanno database e credenziali separati. Stato di domini, DNS e hosting: [architettura del deploy pilota](../../.agents/product-definition/architecture/pilot-deployment.md).

Verifica dei due host: `pnpm exec vitest run tests/operational-domains.test.ts` e `pnpm exec playwright test --config playwright.operational-domains.config.ts` dalla root. Quest'ultima usa un servizio isolato senza account/provider reali e due host `.localhost` sullo stesso processo Next. `PIZZAOS_BUILD_DIRECTORY` permette di isolare gli artefatti Next dai processi di sviluppo già aperti; il test usa `.next-operational-tests`, il default resta `.next`.

## Primo flusso individuale persistente

Il flusso operativo `/operazioni` usa il contratto pubblico `IndividualApi` di `@pizzaos/domain`, fornito dalla composizione attraverso un adapter HTTP same-origin. Le superfici operative sono l'esperienza predefinita della home. Il POC si apre solo con la sessione demo verificata dal servizio; `PIZZAOS_MODE` non seleziona più la modalità.

L'admin operativo condivide con il POC la sidebar, il selettore sede e la struttura della dashboard. Ogni sezione ha un URL `/operazioni/<sezione>` (demo: `/poc/<sezione>`), ripristinato al ricaricamento e navigabile con la cronologia. La sede attiva è ricordata in localStorage e riutilizzata soltanto se ancora autorizzata. [Navigazione e persistenza](src/composition/README.md#navigazione-e-sede-attiva). **Ordini** mostra la coda persistente della sede con elenco e dettaglio. **Menu** gestisce bozze e pubblicazione per sede. **Magazzino** gestisce scorte e schede allergeni degli ingredienti. **Profilo** raccoglie indirizzo, contatti, apertura ordini, fasce orarie e zone di consegna. Il Profilo salva automaticamente testi e numeri all'uscita dal campo, selezioni e azioni subito; l'indirizzo viene salvato solo dopo la conferma della corrispondenza. Il superadmin trova in Profilo anche la creazione sede e l'invito operatore.

Con `PIZZAOS_ORDERING_DOMAIN` configurata, il superadmin può assegnare **Sottodominio ordini** dal Profilo con **Salva e conferma**. Dopo la conferma il Profilo mostra il link pubblico della sede. [Flusso e regole](../../.agents/product-definition/flows/customer-ordering-and-payment.md#sottodomini-delle-sedi) · [Configurazione hosting](../../.agents/product-definition/architecture/pilot-deployment.md#sottodomini-delle-sedi).

Il proxy `/api/pilot/*` raggiunge `services/checkout-api` tramite `PIZZAOS_SERVICE_URL`, `PIZZAOS_PROXY_SECRET` e `PIZZAOS_APP_ORIGIN` server-only. Le credenziali devono corrispondere alla configurazione del servizio. `/accesso` fornisce accesso italiano Google/magic link e logout protetto da CSRF; Auth.js e la persistenza appartengono al servizio. Nessuna identità o integrazione di pagamento simulata è attivabile dal browser nel runtime reale.

La [feature catalogo](src/features/catalog/README.md) espone menu, ricette, gruppi di scelta, foto e formule per gli extra. La feature `src/features/individual-ordering` gestisce ingredienti, scorte, fasce, capacità e bande di consegna. Il superadmin crea sedi e autorizza email operatori; gli operatori agiscono solo sulla propria sede. La coda gestisce accettazione, attesa cliente, annullamento, preparazione, ritiro/consegna, incasso contanti e ritentativo rimborsi. I contatti per concordare alternative via email/WhatsApp sono manuali; le email del lifecycle sono automatiche come descritto sopra.

Il lifecycle dei salvataggi del Profilo e del Magazzino è condiviso tramite [`autosave`](src/features/autosave/README.md), con adapter per i contratti proprietari e recupero esplicito degli esiti incerti.

La composizione riceve revisioni Neon Realtime e rilegge soltanto i dati invalidati. Rinnova le autorizzazioni brevi e recupera su rete/focus, senza polling dati o SSE. Gli aggiornamenti remoti conservano i form in modifica e i normali controlli di revisione. [Lifecycle condiviso](../../packages/realtime/README.md); configurazione, migrazioni e dipendenze esterne nel README del servizio.

## Demo autenticata

Aprire `/poc` sul dominio admin e inserire la password demo. L'accesso da `/accesso` con l'email riservata `poc@pizzaos.app` resta disponibile. Configurare `PIZZAOS_DEMO_PASSWORD` solo nel servizio. Dopo accesso `AdminShell` mostra dati fittizi, simulazioni e reset, con la barra `Modalità demo` e `Esci`. Gli accessi operativi usano Google o magic link e i ruoli della sede. Il dominio rider restituisce 404 su `/poc`.

Il pulsante ricevuto dopo il form della landing apre `/poc` senza chiedere la password. Il proxy admin inoltra il POST al servizio, che verifica origine e pass. Il proxy rider rifiuta il percorso di accesso demo. [Flusso POC](../../.agents/product-definition/flows/poc-and-interface.md).

`src/composition/session-mode.ts` verifica la sessione con il servizio; il middleware riporta alla home demo chi apre `/operazioni` o `/rider` con quella sessione. Tutte le API operative rifiutano le sessioni demo, anche con URL diretti. Client e admin richiedono login distinti sui rispettivi host. `PIZZAOS_MODE` non abilita il POC.

Verifica dalla root: `pnpm exec playwright test --config playwright.session-demo.config.ts`.

## Informazioni pubbliche della sede

Il Profilo operativo salva anche `IndividualStore.publicInformation`: avviso, sito, Facebook, Instagram, testo allergeni, servizi e metodi di pagamento descrittivi. Usa autosalvataggio, revisione e gestione errori della configurazione esistente. Orari e contatti provengono dai campi già presenti. [Flusso](../../.agents/product-definition/flows/store-configuration.md#informazioni-pubbliche-del-locale).

## Coupon automatici e orari promozionali

Marketing configura recupero inattività (30/60/90 giorni), coupon facoltativo con richiesta recensione e orari distinti per inattività, compleanno e recensione. Modelli dai coupon esistenti, pubblici oppure nascosti; ogni beneficio è personale e a uso singolo. Editor, anteprima e registro esiti nella [feature clienti/campagne](src/features/customer-marketing/README.md). [Regole e limiti](../../.agents/product-definition/flows/customer-profile.md#coupon-automatici-per-inattività-e-dopo-ordine); verifiche locali distinte da attivazione e provider reali.

## Sito e marketing

Nel super admin, [Sito e marketing](src/features/site-cms/README.md) apre `/piattaforma/sito-e-marketing`. L’editor separa salvataggio, confronto con il pubblicato, pubblicazione e ripristino nella bozza. Configurare `NEXT_PUBLIC_SITE_URL` con l’origine pubblica della landing e `LINK_ADMIN` sulla landing con l’origine amministrativa per l’anteprima. Usare origini dello stesso ambiente.

I contatti commerciali si filtrano ed esportano in CSV. I collegamenti per email, telefono e WhatsApp aprono le applicazioni dell’operatore. I risultati A/B sono cumulativi, con intervallo di Wilson indicativo sul rapporto contatti/visite. Le visite non identificano utenti unici. La scelta del vincitore è manuale. Test locali in `src/test/site-cms.test.tsx`.

In Agenti, Sentry è disponibile con il grant privato sul pilota. Il livello e
l'approvazione per PR e SHA richiedono conferma del servizio.
[Flusso](../../.agents/product-definition/flows/backend-observability.md#sentry-nel-pilota).
