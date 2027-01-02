# Ambienti, rilascio e collaudo

[Checkout API](README.md)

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

## Rilascio con migrazione obbligatoria

Il [workflow pilota](../../.github/workflows/pilot-release.yml) coordina API/admin/client/landing della stessa SHA: controlli, migrazione atomica e verifica del database effettivo, staging senza domini, nuova verifica e promozione. Il push su `main` avvia il rilascio automatico dopo verifiche e migrazione riuscite, senza approvazione manuale nell'environment GitHub Production. I manifest Vercel disabilitano i deploy Git automatici. La credenziale owner appartiene soltanto allo step migrazione in GitHub Actions. Configurazione iniziale dei segreti e stato di attivazione restano distinti dal codice: [runbook](pilot-operations.md#rilascio-coordinato-con-github-actions), [contratto schema](src/database-schema/README.md).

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
In assenza del profilo pubblico esplicito, la build di Produzione seleziona
il ricevitore isolato, che richiede PIZZAOS_COPY_RECEIVER=private.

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

## T024 · API di Produzione pubblica

Per la build Nitro e il runtime impostare insieme PIZZAOS_RELEASE_TARGET=production,
PIZZAOS_ENVIRONMENT=production e PIZZAOS_PRODUCTION_MODE=public. Omettere
PIZZAOS_COPY_RECEIVER. Il profilo privato continua a richiedere
PIZZAOS_COPY_RECEIVER=private senza PIZZAOS_PRODUCTION_MODE. Conservare i vincoli
Vercel, database, ruolo, TLS, revisione PIZZAOS_RELEASE_SHA e collegamenti firmati
a Pilot e Sandbox del ricevitore. Il profilo pubblico controlla ruolo, database e
stato dello storage prima di accettare richieste anche quando non esistono sedi.
La lettura iniziale non installa dati di prova. Restano necessari i parametri
ordinari di autenticazione e SMTP. Stripe live è obbligatorio salvo nel profilo
esplicitamente privo di incassi descritto sotto. Il segreto webhook di Connect
deve essere diverso da quello della piattaforma. Nessun cron pubblico automatico.
Le funzioni Workflow restano disponibili per le operazioni applicative.

Usare PIZZAOS_ALLOWED_ORIGINS=https://admin.pizzaos.app,https://rider.pizzaos.app,https://client.pizzaos.app,
PIZZAOS_ORDERING_DOMAIN=pizzaos.app e PIZZAOS_ORDERING_AUTH_ORIGIN=https://client.pizzaos.app.
PIZZAOS_SITE_PROXY_SECRET di almeno 32 caratteri, distinto da AUTH_SECRET e
PIZZAOS_PROXY_SECRET, è condiviso solo con la landing di Produzione. La firma
HMAC del sito consente le tre operazioni anonime senza cookie su origine Admin.
Nessun invio implicito dei contatti all'endpoint del Pilota. Non impostare
variabili demo, Sandbox, alias Pilot, MCP attivo o ANALYTICS_WAREHOUSE_*.

Il controllo GET /health restituisce in Produzione pubblica status ok,
target production, mode public, sha e paymentsDisabled senza cache. Verificare anche la risposta
403 JSON a GET /v1/pilot/session senza autorizzazione proxy. In caso di errore
ripristinare insieme configurazione e artefatto precedenti prima di spostare i domini.

Per pubblicare senza incassi impostare PIZZAOS_PAYMENTS_DISABLED=true solo
nel profilo pubblico. Omettere tutte le variabili Stripe, anche Connect,
prezzo e chiavi pubblicabili. La loro presenza impedisce l'avvio. Verificare
paymentsDisabled=true su /health. La policy del pannello non può riattivare
i pagamenti. Ordini, contanti, checkout, incassi e webhook restano bloccati
anche con una sede configurata. Per l'attivazione occorre un nuovo rilascio
con credenziali operative dedicate e senza il flag.

Per il passaggio alla demo da https://www.pizzaos.app, configurare solo
sull’API Pilot dedicata PIZZAOS_POC_PUBLIC_KEY (Ed25519 SPKI PEM in base64).
La chiave privata rimane sulla landing pubblica. Il pass firmato vale fino
a dieci minuti solo sul relativo host admin o client del Pilot e richiede
che la demo sia abilitata. Gli inviti dalla landing tecnica conservano HMAC.

Per Pilot dopo il passaggio, PIZZAOS_PILOT_ALIASES=dedicated richiede solo
https://admin.pilot.pizzaos.app, https://rider.pilot.pizzaos.app e
https://client.pilot.pizzaos.app, con dominio ordini pilot.pizzaos.app e
origine di accesso del Client dedicato. Allineare origini di onboarding, media,
MCP e demo ai rispettivi indirizzi Pilot prima di abilitare questa modalità.

## Apertura e collaudo sandbox tramite MCP

Il server MCP test verifica il database effettivo prima di abilitare l’apertura e il collaudo. L’apertura revisionata usa il writer della sede e la verifica anonima del catalogo. Il collaudo riusa checkout, riconciliazione Stripe, transizioni di ordine e autorizzazione rider. Le prove SDK usano identità e provider isolati. [Configurazione e prove](mcp-pilot.md#configurazione-del-collaudo-ordini).

Le [mance dopo la consegna](../../.agents/product-definition/flows/customer-ordering-and-payment.md#mancia-dopo-la-consegna) usano le API `/v1/pilot/orders/:id/tip` e `/v1/pilot/stores/:id/tips`, il registro SQL `delivery_tips` e il webhook firmato `/v1/stripe/connect-webhook`. [Proprietà del servizio e prove](src/delivery-tips/README.md) · [Configurazione operativa](pilot-operations.md#attivazione-delle-mance-stripe-connect).

Le aggiunte del cliente sono ammesse fino a `accepted` incluso. Quote e invio verificano lo stato nella transazione autorevole; un delta irrisolto blocca anche `prepare`. I retry idempotenti conservano il recupero dopo il passaggio di stato. [Regole e regressioni](../../.agents/product-definition/flows/customer-ordering-and-payment.md#regole-di-modifica-approvate).

## Bonifica dei gruppi di sviluppo

`pnpm --filter @pizzaos/checkout-api groups:cleanup-development` produce un’anteprima; `--apply` annulla i gruppi non inviati e riusa rimborsi/riconciliazione persistenti. Richiede `PIZZAOS_ENVIRONMENT=test` e un `DATABASE_URL` del solo database `pizzaos_test`. Caricare i valori server tramite un file locale ignorato o l’ambiente del processo; non inserirli negli argomenti del comando o nei log.

Con `STRIPE_SECRET_KEY=sk_test_…` riconcilia i tentativi prima di elaborare gli anticipi. Senza Stripe usa automaticamente `unpaidOnly`: nessuna chiamata al provider e nessuna modifica ai gruppi con pagamenti o checkout pendenti, verificati sotto lock. Il report distingue annullati, bloccati e rimborsi pagati/pendenti/falliti/rimborsati. Ordini inviati, account, catalogo e registro economico restano conservati. La ripetizione non duplica rimborsi. Dopo --apply il codice di uscita è 2 se rimangono gruppi bloccati o rimborsi pendenti/falliti; il report descrive il recupero necessario. [Specifica e bonifica effettiva](../../.agents/design/2026-11-30-single-cart/design.md).

Il comando amministrativo `data:reset-development` prepara/applica un punto zero sul solo database test, conservando una sede con catalogo, configurazione, immagini e accessi staff. Richiede anteprima con impronta e non crea backup né contatta provider. [Perimetro, guardie e procedura](data-zero.md).
