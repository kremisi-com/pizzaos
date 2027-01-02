# Deploy del pilota: domini operativi e ambienti

Architettura consolidata il 25 novembre 2026; nessuna nuova verifica cloud implicita. Client, admin/rider e backend condividono il database di test all'interno dell'ambiente. `admin.pizzaos.app` e `rider.pizzaos.app` servono lo stesso deploy di `apps/admin`; il client usa `api.pizzaos.app`. Produzione separata e non attivata secondo l'ultima evidenza. Versioni, runtime automatico e prove effettive sono nell'[ultimo stato registrato](../../../services/checkout-api/online-deployment.md), senza estenderle a HEAD. [Criteri residui](../roadmap.md).

## Applicazioni e indirizzi

| Superficie | Indirizzo | Responsabilità |
|---|---|---|
| Landing | `www.pizzaos.app` | Presentazione PizzaOS e accesso alle demo |
| Client | `client.pizzaos.app` (pubblicato e verificato sul pilota test) | Menu, carrello, ordini e stato cliente |
| Admin | `admin.pizzaos.app` (D71) | Configurazione sede e gestione ordini |
| Rider | `rider.pizzaos.app` (D71) | Sole consegne assegnate all'identità collegata |
| Backend | `api.pizzaos.app` | Servizio condiviso per identità, ordini, pagamenti e persistenza; nessun quarto frontend |

Rider è una vista mobile essenziale di `apps/admin`. I due sottodomini operativi puntano allo stesso progetto e deploy frontend per ambiente: si mantengono le tre applicazioni `landing`, `client` e `admin`, senza un quarto deploy frontend. Il backend ha un proprio progetto di servizio. La composizione di `apps/admin` seleziona ingresso e navigazione in base all'host: esperienza operatore su `PIZZAOS_APP_ORIGIN`, esperienza rider su `PIZZAOS_RIDER_ORIGIN`. Le pagine verificano la sessione lato server prima di rendere le shell. I percorsi `/operazioni` e `/rider` restano responsabilità di `apps/admin`; sull'host distinto dell'altra area tornano alla home locale. Comportamento verificato sia sui due host locali sia online.

Gli attuali host operativi pubblici ospitano il pilota test. L'ambiente Vercel denominato Production identifica gli alias, ma usa soltanto database e provider test. La futura produzione e le anteprime richiedono host e credenziali propri; nessun segreto o database di produzione viene riutilizzato automaticamente nelle anteprime.

## Configurazione hosting e riferimenti

Andrea ha autorizzato il 26 novembre 2026 i deploy automatici del backend dal solo branch `main`, per ora unico branch di rilascio. Il progetto esistente `pizzaos-api` usa il repository `kremisi-com/pizzaos`, root `services/checkout-api`, con i file esterni alla root inclusi. Configurazione e controlli appartengono al servizio: [runtime e deploy](../../../services/checkout-api/README.md#runtime-e-artefatto-vercel). La stabilizzazione approvata del 30 novembre sostituisce il Daemon con Vercel Workflow e Nitro nella stessa revisione dell'API; la precedente evidenza del worker fermo (`fra1=0`) resta storica. Migrazioni, bootstrap e pubblicazione dei menu non sono conseguenze del push. La verifica effettiva del collegamento e dei rilasci è distinta dalla scelta ed è registrata nel [verbale online](../../../services/checkout-api/online-deployment.md).

Le associazioni sotto derivano dai verbali del pilota. Non attestano disponibilità o numero istanze al momento della lettura; prima di un rilascio applicare il [runbook](../../../services/checkout-api/pilot-operations.md).

- Progetto corretto: [`kremisis-projects/pizzaos-admin`](https://vercel.com/kremisis-projects/pizzaos-admin), ID `prj_KzbNoKFKlPO2c8VhzHi5pfDCxDuO`. `admin.pizzaos.app` era già associato; `rider.pizzaos.app` è stato aggiunto allo stesso progetto senza redirect.
- Zona `pizzaos.app` verificata nel medesimo team, delegata a `ns1.vercel-dns.com` e `ns2.vercel-dns.com`. Il record wildcard ALIAS è gestito da Vercel; la configurazione rider risulta corretta senza nuovi record manuali. Nessuna modifica ai nameserver OVH o ai record della posta in ingresso.
- Variabili dell'alias operativo: `PIZZAOS_APP_ORIGIN=https://admin.pizzaos.app`, `PIZZAOS_RIDER_ORIGIN=https://rider.pizzaos.app`, `PIZZAOS_SERVICE_URL=https://api.pizzaos.app` e segreto proxy protetto. Backend `pizzaos-api` nello stesso team; dalla candidata del 30 novembre HTTP e job durevoli condividono l'artefatto Nitro/Workflow, senza processo `reconciliation` separato. Neon è passato a Launch il23 novembre per azione dell'utente; il cutover test del 30 novembre usa il nuovo progetto PG 18 con produzione separata. Non assumere un vincolo Free o nuove autorizzazioni di spesa dai vecchi piani.
- Resend gratuito con `pizzaos.app` verificato: aggiunti soltanto il TXT DKIM e i CNAME di invio richiesti, senza cambiare nameserver o posta in ingresso. OAuth Google in test con callback esatte dei tre host applicativi e due utenti di prova.
- Durante l'individuazione dell'account, su indicazione iniziale dell'utente era stato creato anche un progetto vuoto omonimo in `benjanapos-projects`, ID `prj_hHutfpU79G6C5fQvDtdOaGuW1AJz`, con richieste dominio non verificate. Non ha deployment e non serve i domini; non usarlo per i rilasci PizzaOS.

## Sottodomini delle sedi

Per D76, collegare `*.pizzaos.app` al progetto `pizzaos-client` e verificare DNS, HTTPS e la pagina per un host ancora senza sede. La zona usa già i nameserver Vercel. Gli indirizzi espliciti delle altre superfici restano associati ai rispettivi progetti.

Impostare `PIZZAOS_ORDERING_DOMAIN=pizzaos.app` per servizio, client e admin nell'ambiente del pilota. Sul servizio, impostare `PIZZAOS_ORDERING_AUTH_ORIGIN=https://client.pizzaos.app`, già presente tra le origini esatte consentite e registrata come callback Google. Pubblicare nell'ordine servizio, client, collegamento wildcard, admin. Con l'admin aggiornato il superadmin può assegnare i sottodomini senza interventi DNS per sede.

Il servizio rifiuta richieste a host dinamici privi di associazione e applica l'isolamento anche alle API. Le sessioni delle sedi sono specifiche del singolo host. Ogni ambiente usa il proprio dominio e la propria origine OAuth se attiva questa funzione.

È possibile conservare gli indirizzi cliente già in uso in `PIZZAOS_CLIENT_LEGACY_HOSTS`. Per un alias sotto il dominio ordini il fallback al pilota vale fino all'assegnazione a una sede. Gli altri host privi di associazione mostrano il messaggio di sito non configurato.

## Identità e autorizzazioni

Auth.js gestisce le identità Google/magic link secondo D04. La medesima identità può avere appartenenze diverse: gli operatori accedono alle sedi autorizzate, il rider alle proprie assegnazioni. Un login riuscito non concede automaticamente un ruolo.

Il superadmin invita gli operatori (D07/D55); l'operatore gestisce l'elenco e l'accesso dei rider della propria sede (D57). Il ruolo rider è distinto dagli operatori equiparati di D05. Il servizio controlla ogni lettura e azione; la separazione non dipende dal sottodominio, dal percorso URL o dalla visibilità dei pulsanti. Il rider non riceve configurazioni, analytics, pagamenti del provider o ordini assegnati ad altri.

Le sessioni browser restano sul rispettivo host; condividere Auth.js e il database non richiede cookie estesi a tutti i sottodomini. Admin e rider hanno ingressi di accesso distinti sui rispettivi host, con destinazioni consentite dal ruolo. La configurazione di origini, callback OAuth, magic link e proxy deve supportare e verificare entrambi gli host operativi, mantenendo separati test e produzione.

## Dati e backend

Client, admin e rider consumano le API del medesimo servizio autorevole `services/checkout-api`. Il servizio possiede PostgreSQL, pagamenti e transizioni. I browser ricevono revisioni tramite Neon Realtime con query sigillate dal backend; non ricevono credenziali PostgreSQL, SQL modificabile o segreti server. I dati operativi e tutte le mutazioni passano dalle API. Nessuna app importa l'implementazione di un'altra app.

Un database PostgreSQL per ambiente conserva identità, sedi, configurazioni, ordini, assegnazioni e analytics. Le sedi restano isolate dalle autorizzazioni lato servizio; rider e clienti ricevono soltanto i dati pertinenti. Un database per ogni frontend creerebbe copie da sincronizzare e non è previsto.

Test e futura produzione usano database e credenziali distinti, incluse chiavi Stripe, segreti sessione/proxy e configurazioni email/OAuth. I deploy di anteprima non devono usare il database di produzione.

Il backend usa Fastify in Nitro con route Vercel Workflow generate prima del catch-all. Ogni transazione che produce lavoro automatico ottiene l'ammissione durevole di un dispatcher prima del commit; un'ammissione fallita restituisce503 e annulla la mutazione. Job mirati gestiscono scadenze, pagamenti, gruppi e invii; non esiste una scansione globale ogni5 secondi. Revisioni, grant e intenti job committano nello stesso PostgreSQL delle entità canoniche, dei ledger e degli snapshot economici locali a ordine/quota. Il writer per entità usa lock ordinati sulle risorse coinvolte; lo snapshot globale precedente è congelato come evidenza di conversione, senza fallback operativo o secondo writer. [Storage e cambio verificato nel pilota](../../../services/checkout-api/entity-storage-cutover.md). I browser rinnovano capability brevi, senza polling dati. Disponibilità, piani, quote e costi si verificano sulla piattaforma al momento del rilascio, conservando le misure nel registro online; build locale e vecchi verbali non certificano la nuova topologia.

## Verifiche di rilascio e prossimi ambienti

Per una modifica soltanto documentale con base verificata il job
`documentation` registra il salto del rilascio. La [strategia di verifica](../../../docs/testing/strategy.md#verifiche-mirate)
mantiene separati i controlli in coda e il rilascio effettivo.

Dopo una pubblicazione effettiva il [registro versioni](../../../.github/workflows/release-registry.yml)
controlla sul repository di origine il ramo, il run, il tentativo e il job
`release`. Verifica il registro di quel tentativo, con ID, revisioni e
provenienza di ciascun deployment riusato. Il servizio Pilot riceve i dati
di versione all'endpoint privato con PIZZAOS_RELEASE_MONITOR_AUTH del profilo
Production di GitHub. Se la conferma manca, controllare la versione dal
SuperAdmin e ripetere soltanto l'ingestione con
`gh workflow run release-registry.yml --ref main -f source_run=<ID_RUN_PILOT>`.
L'artefatto deve essere disponibile e la versione deve avere profilo e
contratto di schema. Non reinviare una pubblicazione per recuperare un
inserimento nel registro. Prove in `scripts/release-registry.test.mjs`.

Il [workflow di rilascio](../../../.github/workflows/pilot-release.yml) richiede sulla stessa revisione sia la verifica del servizio sia la [verifica web del pilota](../../../docs/testing/strategy.md#verifica-del-pilota). Nel percorso completo entrambe precedono la migrazione del database del pilota. Nel [percorso mirato](../../../docs/testing/strategy.md#verifiche-mirate) i job possono confermare prove GitHub già superate sullo stesso albero. Il rilascio riconcilia la base, prepara e promuove soltanto la superficie cambiata e conserva le verifiche di schema e dei cinque domini. I job Production installano le dipendenze senza ripristinare lo store pnpm dei controlli. Se una fallisce o viene saltata, migrazione e pubblicazione restano bloccate. Le pull request eseguono la verifica web accanto al contratto MCP senza accesso all'ambiente di rilascio. Una verifica automatica superata attesta solo la candidata provata.

Le verifiche online sono registrate nel documento del servizio, inclusi mapping degli host, Google, cookie e permessi, flusso contanti/consegna, Stripe sandbox e riavvio. Il [verbale client](../../../services/checkout-api/online-client-verification.md) documenta Stripe Elements/3DS e tre email Delivered per quella prova. Il 23 novembre le email operative sono passate a `test_open` nel solo pilota: l'allowlist iniziale non è l'ultima modalità registrata. Prima dell'attivazione commerciale completare prove su dispositivi fisici distinti e controlli tra sedi e ambienti della versione candidata. D16/D31 e i criteri della roadmap restano aperti.

Fonti tecniche: README delle applicazioni e del servizio; [Vercel monorepos](https://vercel.com/docs/monorepos) per i progetti frontend separati. Le scelte di prodotto sono registrate in [decisions.md](../decisions.md).

## T024 — contratto di separazione

### Ingressi permanenti del pilota tecnico

Andrea ha approvato cinque indirizzi aggiuntivi, senza spostare gli
indirizzi precedenti. Entrambe le colonne appartengono allo **stesso**
rilascio di test. Lo stato DNS e le prove online si verificano separatamente.

| Progetto | Ingresso storico | Ingresso aggiuntivo |
|---|---|---|
| pizzaos-landing | www.pizzaos.app | pilot.pizzaos.app |
| pizzaos-admin | admin.pizzaos.app | admin.pilot.pizzaos.app |
| pizzaos-admin | rider.pizzaos.app | rider.pilot.pizzaos.app |
| pizzaos-client | client.pizzaos.app | client.pilot.pizzaos.app |
| pizzaos-api | api.pizzaos.app | api.pilot.pizzaos.app |

L'assegnazione riguarda solo questi nomi esatti, senza redirect. Le sedi
restano sotto pizzaos.app. Le etichette pilot e sandbox sono riservate.
Cookie e login appartengono al singolo host. Google usa la callback
registrata della stessa superficie e Auth.js torna all'host iniziale.
Link email di accesso e demo usano la propria origine. Gli issuer MCP,
il collegamento Stripe e gli indirizzi in uscita della sede mantengono
i riferimenti storici. Il ritorno Stripe può richiedere l'accesso sull'Admin
storico e la ripresa del collegamento da lì.

Prima dell'assegnazione verificare nomi liberi, progetto e rilascio del
pilota. Collegare la landing per ultima. Dopo il controllo dei certificati
e dei cinque progetti/host, eseguire `node scripts/pilot-online.mjs` con
`PIZZAOS_PILOT_ALIASES=enabled`. Attivare lo stesso valore nelle variabili
del repository dopo il primo controllo positivo. I rilasci successivi
confrontano anche i cinque nuovi binding prima e dopo la promozione.
Lo storico precedente conserva le nove associazioni originarie.
Se una nuova associazione è errata, sospendere le promozioni e riconciliare
solo quell'indirizzo con il progetto già verificato. Non spostare gli host
storici né promuovere i progetti commerciali.

### Pubblicazione manuale delle sole demo simulate

Questo percorso è distinto dal runtime commerciale completo. Su
sandbox.pizzaos.app il modulo attuale registra esclusivamente il contatto
su pizzaos_sandbox e solo dopo la conferma apre le due demo. Inviti,
sessioni e proxy sono dedicati. Admin e Client non hanno alcun accesso
alle API operative. Nessun Rider, registrazione, CMS, invio, servizio di
pagamento o processo pianificato. Non importare dati o chiavi del pilota.
Il database contiene dati di contatto, da trattare come tali anche se gli
ordini sono simulati. Il pannello lead del pilota non legge questi dati.

1. Verificare su main il rilascio pilota e il registro per SHA e tentativo.
   Eseguire commercial-schema.yml con source_run e source_attempt del pilota, target sandbox
   e operation verify. In presenza di migrazioni revisionate e autorizzate,
   prepare applica lo schema esclusivamente ai database commerciali
   predisposti e ancora vuoti, un ambiente per esecuzione. Il controllo
   delle tabelle, incluso lo snapshot storico, è nella stessa transazione del DDL. Nessun dato viene
   copiato dal pilota. Dopo esito incerto usare prima verify, senza segreto
   di migrazione. Non è una prova di pubblicazione.
2. Per la sola pubblicazione simulata generare 32 byte casuali in memoria,
   codificarli in esadecimale minuscolo e conservare il valore solo nel
   processo locale dell'operatore. Avviare commercial-schema.yml con
   operation demo, target sandbox, source_run e source_attempt del Pilot e
   operator_id pari all'impronta SHA-256 esadecimale della stringa.
   La concorrenza per ambiente resta acquisita dal controllo database
   fino alla verifica online. Attendere il passo Attendi demo Sandbox.
   Iniettare il valore locale in PIZZAOS_DEMO_OPERATOR_SESSION solo per
   `node scripts/sandbox-demo.mjs plan <run-pilot> <run-demo>` sulla
   revisione selezionata. Non passarlo ai deploy. Ripetere il piano prima
   di ciascuna scrittura. Interrompere su cambio di revisione o tentativo,
   timeout, perdita di esclusività o job terminato.
   L'operatore autenticato controlla il profilo dei quattro progetti con
   checkProject, inclusi ID, origini, assenza di credenziali operative e
   separazione dei segreti. Profili sandbox/test/demo, con PIZZAOS_SANDBOX_MODE=demo.
   I valori sensibili della firma inviti e del proxy sito devono essere
   indipendenti e condivisi solo tra landing e API. Il proxy delle due app
   è separato. Non includere segreti in output, bundle o registro.
3. Eseguire da un archivio pulito del commit verificato lo staging remoto
   Vercel con --prod --skip-domain sui soli progetti del piano. In Vercel
   questo target indica il deployment principale del progetto Sandbox.
   Metadati githubCommitSha e pizzaosDemo (ID e tentativo del job demo uniti
   da trattino). Fornire lo stesso ID-tentativo in PIZZAOS_SANDBOX_RELEASE_ID
   in build e a runtime. Controllare i quattro ID READY tramite checkDeployment.
   Una promozione già in corso, versione cambiata o binding incerto blocca
   il passaggio. Rileggere i target e gli alias prima e dopo ogni promozione,
   API, Admin, Client, landing per ultima. Al primo rilascio assegnare solo i
   quattro nomi esatti liberi, senza spostare alias o wildcard. In caso di
   errore fermarsi e riconciliare il singolo progetto col registro precedente.
4. Verificare TLS, `node scripts/sandbox-demo.mjs smoke` (senza nuovi
   contatti), i dieci ingressi Pilot e le due sessioni. Il job verifica
   anche l'identità di pubblicazione su tutti e quattro gli host. Solo dopo l'esito
   positivo attivare PIZZAOS_SANDBOX_DEMO_AVAILABLE=enabled sull'Admin
   pilota e ripubblicare con il normale workflow Pilot. Il flag serve solo
   alla navigazione. Nessun passaggio di sessioni o dati.

Il piano, lo smoke e le prove schema non sono sandbox-release.yml.
Non costituiscono alcuna autorizzazione al rilascio di produzione.

### Destinazioni approvate e risorse predisposte

| Destinazione | Dominio a regime | GitHub | Database | Rilascio |
|---|---|---|---|---|
| Pilota tecnico | pilot.pizzaos.app | Production | pizzaos_test | Automatico da main |
| Sandbox commerciale | sandbox.pizzaos.app | pizzaos-sandbox | pizzaos_sandbox | Manuale dopo pilota |
| Produzione | pizzaos.app | pizzaos-production | pizzaos_production | Manuale dopo sandbox |

Andrea ha autorizzato il trasferimento degli ingressi storici e del wildcard
delle sedi dopo le verifiche. La piattaforma può aprire senza pizzerie pronte.
La pubblicazione delle singole sedi resta distinta. Nessuna copia automatica.
La [copia selettiva](../flows/restaurant-onboarding.md#copia-selettiva-fra-ambienti-operativi)
è separata dalla conversione commerciale. Si applica solo ai runtime operativi.
Richiede collegamenti privati reciproci, chiavi distinte e versione identica.
Non abilita i rilasci commerciali. Nessuna sede è selezionata automaticamente.

Nel team Vercel del pilota sono stati predisposti quattro progetti per ogni
nuovo ambiente, con Node 24, radici distinte e nessuna assegnazione automatica
dei domini. Gli identificativi non segreti sono nel [controllo di provenienza](../../../scripts/commercial-preflight.mjs).
I due ambienti GitHub accettano solo main. Gli schemi Neon PostgreSQL 18 sono
stati installati e verificati con ruoli applicativi distinti. Sandbox usa un
nuovo progetto europeo, produzione il ramo production del progetto 18.
I due bucket R2 UE per backup sono separati. La loro presenza non attesta
l’esecuzione di un backup o una prova di ripristino.

Il [preflight manuale](../../../.github/workflows/commercial-preflight.yml)
confronta PIZZAOS_RELEASE_BINDING con le risorse attese e verifica il run
precedente sullo stesso repository, ramo, revisione e tentativo, compreso il
job release. Il run identifica la versione anche quando main è avanzato.
Il controllo è di sola lettura, non certifica i provider e non crea deployment.
Il controllo di provenienza isolato non pubblica artefatti. Il percorso
operativo è documentato nel [controllo rilasci](../../../services/checkout-api/src/release-control/README.md).

### Prima apertura pubblica senza incassi

Il nome dell'ambiente GitHub Production identifica il contesto tecnico
del Pilot. I dati della piattaforma pubblica usano pizzaos-production.
Il profilo esplicito richiede PIZZAOS_RELEASE_TARGET=production,
PIZZAOS_ENVIRONMENT=production, PIZZAOS_PRODUCTION_MODE=public e
PIZZAOS_PAYMENTS_DISABLED=true in build e a runtime. Nessuna chiave Stripe,
credenziale simulata o configurazione di ricevitore nel profilo pubblico.
Il classificatore generico non abilita automaticamente il commercio.

1. Prima del passaggio registrare proprietari, alias, certificati, ID dei
   deployment, revisioni, versione del database, backup e prova di recupero.
   Verificare su main il rilascio Pilot, la Sandbox operativa, l'accesso
   nominativo alla Sandbox e lo schema di Produzione. Verificare che il
   modulo della landing scriva il contatto in Produzione prima di aprire il
   POC. PIZZAOS_POC_PRIVATE_KEY resta sulla landing pubblica e solo la
   chiave di verifica PIZZAOS_POC_PUBLIC_KEY arriva al servizio Pilot. Ripubblicare
   Admin Sandbox per indirizzare il ritorno al Pilot dedicato. Preparare
   le callback Google dei tre host applicativi in ciascun progetto distinto.
2. Configurare il wildcard delle sedi Pilot sul Client tecnico e verificare
   i cinque host Pilot espliciti. Conservare il ricevitore privato attivo e
   il suo deployment per il recupero. Predisporre i segreti applicativi
   dedicati e PIZZAOS_SITE_PROXY_SECRET soltanto su API e landing. Il passaggio
   alla build pubblica richiede l'assenza di PIZZAOS_COPY_RECEIVER, anche vuoto.
   Sospendere promozioni concorrenti durante il cambio.
3. Il primo set di quattro deployment è una procedura operatore distinta
   dai successivi aggiornamenti. Usare l'archivio della stessa revisione
   verificata e gli argomenti stageArguments di scripts/release-provider.mjs
   con publicMode attivo sui projectsFor("production", true). Conservare
   --skip-domain e il metadato pizzaosProfile=public. Controllare identità
   dei progetti, SHA, build senza cron, avvio senza sedi e prove HTTP degli
   artefatti prima del trasferimento. La sola build non prova la disponibilità.
4. Per il passaggio portare il Pilot sul profilo dedicated con rilascio
   completo. Allineare le variabili GitHub PIZZAOS_PILOT_ALIASES=dedicated
   e PIZZAOS_PRODUCTION_MODE=public. Verificare la continuità del Pilot
   sui domini tecnici. Promuovere gli ID verificati e trasferire api, admin,
   rider, client e wildcard delle sedi, infine www. Verificare proprietà
   e TLS dopo ogni cambiamento. Non riutilizzare cookie, carrelli, tracker
   o sottoscrizioni push del Pilot. Con un esito incerto rileggere alias
   e revisioni prima di altre azioni.
5. Confrontare i probe pubblici, provare accesso SuperAdmin, CMS, ritorno
   Google, isolamento delle sessioni e assenza di ordini e incassi. Eseguire
   monitor e verifica dal pannello. In caso di discordanza fermare le promozioni,
   ripristinare solo le associazioni cambiate e i deployment registrati,
   compreso il profilo Pilot e il ricevitore privato, e ripetere le verifiche.
   Nessun ripristino automatico del database. Il blocco di Stripe rimane
   finché non sarà autorizzata una configurazione dedicata. L'apertura a
   zero sedi non attribuisce permessi per i contanti. Per una sede pronta
   il SuperAdmin può [abilitarli separatamente](../flows/restaurant-onboarding.md#ordini-in-contanti-in-produzione).
   Verificare [T025](../../../docs/stripe-production-preflight.md) prima di preparare un rilascio con incassi elettronici.

### Verifiche di accesso e recapito T027

Controllare le callback Google dei tre host definitivi e il rientro sulla
sede selezionata. Provare account autorizzati, sessioni separate, uscita,
ruoli, accesso negato alle altre sedi e conferma indirizzo. Per gli invii
operativi verificare SMTP e mittente, OPERATIONAL_EMAIL_MODE e la policy
effettiva nel pannello. Per le push servono ORDER_PUSH_ENABLED=true e le
tre impostazioni ORDER_PUSH_VAPID_PUBLIC_KEY, ORDER_PUSH_VAPID_PRIVATE_KEY
e ORDER_PUSH_VAPID_SUBJECT dedicate. Verificare il recapito email e push
a pagina chiusa solo con destinatari autorizzati. Le prove anonime e locali
non certificano il recapito o la verifica del telefono.

### Preflight commerciale offline

Usare Node 24 dalla radice con un target esplicito e lo SHA completo. Esempio locale
con input JSON su stdin, senza URL di connessione, token o segreti.

    node scripts/commercial-release.mjs sandbox <sha>
    node scripts/commercial-release.mjs production <sha>

Lo schema eseguibile e i casi sintetici sono in scripts/release-isolation.test.mjs.
inventory contiene pilot, sandbox e production con host DNS canonici, ID fisici
delle risorse e impronte SHA-256 di credenziali ad alta entropia. Usare ID stabili
dei provider, non alias o nomi delle variabili. observed descrive la candidata
redatta, inclusi profilo effettivo, modalità dei provider, origini e cookie host-only.
Il piano descrive gli ingressi finali. Pilot usa pilot.pizzaos.app, Sandbox
sandbox.pizzaos.app e Produzione www.pizzaos.app per la landing e i quattro
host storici per API, admin, rider e client. Gli alias attuali rimangono invariati.
Anche se la rilevazione concorda, il comando rifiuta progetti Vercel, host Neon,
ambienti e code GitHub diversi dalle destinazioni predisposte. Gli altri ID,
inclusi media e provider, richiedono riscontro esterno.
L’inventario approvato e la rilevazione devono provenire da fonti indipendenti.
La CLI confronta i dati forniti, non certifica la loro provenienza. Un errore
blocca il piano. Anche un confronto riuscito restituisce enabled=false.
Nessuna migrazione, pubblicazione, invio o chiamata remota.

Prima di attivare occorrono binding approvati e verifiche reali per ciascun progetto,
ruoli database e migrazioni limitati al branch, bucket e CDN separati, sessioni e OAuth
vincolati all’host, chiavi e webhook Stripe della modalità corretta, notifiche sandbox
disabilitate, analytics e tag separati. La modalità Stripe test indica il solo
provider ammesso per l’integrazione facoltativa, non abilita Stripe nelle demo.
Sostituire i tag pilota e separare il segreto CMS dalla firma demo prima di aprire
la landing operativa. Verificare anche la configurazione effettiva dei runtime,
le autorizzazioni della pipeline, il recupero del ledger e gli smoke per target.
Nessuna di queste verifiche cloud è sostituita dal confronto offline.

Per evitare il guasto osservato nel run 50505427158 il comando fornisce le origini
pubbliche canoniche del pilota alla build e al runtime della landing. La [landing](../../../apps/landing/src/features/showcase/README.md)
verifica in build lo stesso profilo incorporato per registrazione, CMS e firma
dei pass demo. La build si interrompe con valori incongruenti. Lo smoke sui
domini pubblici resta necessario dopo la promozione. Nessun segreto va incorporato
nella build. Il controllo della candidata protetta con accesso HTTP diretto
resta fuori dal percorso automatico.
