# Benchmark locale del pilota web

`pnpm --filter @pizzaos/checkout-api benchmark:entities --run` misura separatamente il writer canonico per entità su Node24/PostgreSQL18 locali. Richiede `PIZZAOS_ENVIRONMENT=test` e `PIZZAOS_TEST_DATABASE_URL` loopback sul database esatto `pizzaos_individual_test`; crea ed elimina solo schemi propri. I profili sono2sedi/20identità server e100sedi/1000identità server; il secondo offre20checkout contanti/s aggregati,5sulla sede calda. Le altre sedi si dividono il residuo. Non rappresenta1000browser o connessioni Neon.

La storia iniziale totale è1000ordini terminali,100gruppi annullati,5000email inviate, ripetuta ai fattori1e5. Conversione/confronto/attivazione e bootstrap usano i contratti reali; il carico attraversa checkout, outbox, planner e revisioni con admission simulata. Stripe/SMTP/Web Push reali sono vietati. Le prove controllate mantengono sospesa un'ammissione e verificano il commit di una scrittura disgiunta nella stessa sede e fra sedi diverse; una seconda scrittura sulla stessa entità deve attendere.

Il report include versione Git/dirty/Node/PostgreSQL, conteggi iniziali, tutti gli esiti, throughput effettivo, ritardo dello scheduler, massimo lavoro simultaneo, percentili e righe trasferite. Il probe nota target è distinto dalle letture di elenco: aumentando lo storico non deve caricare ordini estranei. `resourcesLockSql` comprende protocollo, attesa e decodifica; `sqlClient` contiene le query di lock ed è separato dalla CPU di serializzazione/clone. Fasi aggregate e sottocategorie annidate non vanno sommate. La prova controllata attesta sovrapposizione di transazioni, il numero di Promise soltanto sovrapposizione di operazioni applicative.

I timing del repository sono partizionati anche per `.initialBurst`, `.duringWrites`, `.checkout` e `.targetNote`. Questi suffissi distinguono la coda del burst iniziale dalle attese delle scritture e delle letture concomitanti: sono gli stessi campioni degli aggregati, non costi aggiuntivi. Le operazioni preparatorie restano soltanto negli aggregati. Nessun identificativo o payload entra nella partizione.

Configurazione: `PIZZAOS_ENTITY_BENCHMARK_PROFILE=baseline|target100|all` (defaultall), `PIZZAOS_ENTITY_BENCHMARK_HISTORY_MULTIPLIERS=1,5`, `PIZZAOS_ENTITY_BENCHMARK_DURATION_SECONDS=10`, `PIZZAOS_ENTITY_BENCHMARK_POOL_SIZE=25`. La durata vale per ogni coppia profilo/fattore e il drenaggio degli esiti resta incluso nel throughput. `completedOfferedLoad` indica che tutte le operazioni offerte sono terminate con successo; throughput e ritardo mostrano se il completamento ha richiesto più della finestra offerta. `certified:false` resta sempre esplicito: questi dati locali non certificano capacità, SLO live, costo cloud o affidabilità di provider reali. Contratti indipendenti in `entity-benchmark.contract.test.ts`.

Il comando seguente `benchmark:runtime` conserva il significato di baseline storica del precedente writer snapshot; i suoi risultati non descrivono il nuovo modello.

`pnpm --filter @pizzaos/checkout-api benchmark:runtime --run` è un esperimento esplicito, non un test di accettazione online. Richiede Node24, `PIZZAOS_ENVIRONMENT=test` e `PIZZAOS_TEST_DATABASE_URL` con host loopback e database esatto `pizzaos_individual_test`. Il processo crea uno schema casuale, applica lo schema reale del servizio e lo elimina in `finally`. Non modifica lo schema `public`. Non passare connessioni cloud o credenziali applicative.

Il dataset tipizzato `createAcceptanceSnapshot()` contiene 1000 ordini terminali, 100 raccolte annullate, 5000 email già inviate e due sedi. `createAcceptanceSessions()` descrive 20 identità indipendenti: due operatori, due rider, dodici clienti e quattro capability ospiti. Usa esclusivamente dati sintetici con indirizzi `example.test`. I provider Stripe/SMTP e le admission Workflow sono bloccati: un loro utilizzo fa fallire l'esperimento. Il dataset non genera job pendenti.

Il carico usa repository PostgreSQL, decoratori email/promozioni/statistiche, servizi ordini/gruppi/rider e proiezioni reali. Misura byte JSON/JSONB, serializzazione e clone, hash proiezioni, letture concorrenti a cache fredda e calda, scritture autorizzate di promozioni, lock e commit. Controlla la proprietà dei risultati e dei grant per le 20 identità. Riporta minimo, mediana e p95; il p95 di dieci campioni coincide con il massimo, quindi questi dati sono diagnostici e non una stima statistica di produzione.

`concurrentRead` usa venti cache backend indipendenti sullo stesso pool ed è uno stress aggiuntivo di caricamento simultaneo dello snapshot. `sharedRuntime` serve le venti identità con un solo servizio e repository, come il runtime condiviso di Fluid. Riporta primo caricamento, letture calde e tempo dalla scrittura autorizzata fino al completamento delle venti letture conseguenti. I due modelli restano separati nei risultati; nessuno misura il trasporto browser o la notifica Neon.

L'observer opzionale `observePhase` del repository separa acquisizione connessione, SQL iniziale, lettura/lock/decodifica, JSON prima/dopo, callback con decoratori, clone del risultato, aggiornamento snapshot, hook e commit. Non riceve documenti, query o parametri. Un campione SQL comprende anche scheduling del processo e protocollo; la durata della callback include tutti i journal che la avvolgono. Le letture concorrenti sono riportate anche per cache fredda e calda, per evitare che il primo caricamento venga mascherato dalla media dei round successivi.

`PIZZAOS_BENCHMARK_ROUNDS` varia i round concorrenti (default3, massimo100). Il probe da250000byte viene inviato come parametro SQL senza persisterlo in stato o sessioni. L'opzione `PIZZAOS_BENCHMARK_DOCKER_CONTAINER=codex-pizzaos-realtime-pg18` confronta100 query seriali dell'host con100 query via socket Unix nel container, escludendo dal tempo SQL l'avvio di Docker/PowerShell. Il confronto individua overhead del percorso host; non distingue da solo scheduling Windows, bridge Docker e carico concorrente. I tempi del lock includono protocollo, decodifica e attesa, non il solo tempo interno di attesa PostgreSQL.

Questa prova non dimostra venti browser/WebSocket online, il limite aggiornamenti3s, il recupero5s, il throughput di job attivi, la durata di un'ora o la riduzione90% dei GB-hour Vercel. Questi restano verifiche distinte del gate `pnpm verify:web` e del soak del provider. Le soglie prodotto e admission3s non vengono modificate per ottenere un risultato favorevole.

## Traffico delle letture e delle foto

Il [contratto PostgreSQL](../entity-ordering.contract.test.ts) usa due sedi, ciascuna con 100 prodotti, 60 ingredienti e due bozze, un gruppo attivo e immagini sintetiche. Con Node 24, dipendenze installate e PostgreSQL 18 locale, dalla radice impostare `PIZZAOS_TEST_DATABASE_URL` sul solo database loopback `pizzaos_individual_test` e `PIZZAOS_REPORT_TRAFFIC=1`. Eseguire `pnpm --filter @pizzaos/checkout-api exec vitest run --config ../../vitest.config.ts src/entity-ordering.contract.test.ts -t "traffico PostgreSQL"`. Per ripetere la base usare la stessa fixture su `b046ba7e` con i medesimi dati e chiamate fino alla conferma della revisione MCP, escludendo le due asserzioni sui limiti massimi e i controlli successivi che richiedono il nuovo metodo ownsAll. Gli ID e il nome casuale del gruppo possono variare di qualche byte.

Misure con Node 24.24 e PostgreSQL 18.7. Ogni riga rappresenta una sola operazione su connessione già aperta. I byte sono quelli ricevuti dallo stream di pg, inclusi i messaggi di protocollo. Le query sono contate tramite ReadyForQuery, compresi BEGIN, SET e COMMIT. Un comando con più istruzioni conterebbe come un solo scambio. I primi sette casi usano direttamente i servizi. Gli ultimi tre includono ciascuno una richiesta Fastify locale con identità simulata, senza provider remoti.

| Operazione | Byte prima | Byte dopo | Scambi SQL prima | Scambi SQL dopo | HTTP prima e dopo |
|---|---:|---:|---:|---:|---:|
| Sessione superadmin | 110242 | 333 | 7 | 5 | 0 |
| Elenco sedi | 247162 | 114018 | 27 | 25 | 0 |
| Catalogo | 123802 | 57230 | 16 | 15 | 0 |
| Contesto con gruppo attivo | 835382 | 100188 | 143 | 27 | 0 |
| Lettura gruppo | 166698 | 100130 | 27 | 26 | 0 |
| Menu operatore | 124152 | 97621 | 18 | 7 | 0 |
| Autorizzazione foto | 124152 | 8702 | 18 | 7 | 0 |
| Sottoscrizione pubblica | 247604 | 992 | 32 | 7 | 1 |
| Salvataggio bozza con 100 foto | 380526 | 125694 | 157 | 33 | 1 |
| MCP menu_photo_apply | 601013 | 223426 | 171 | 44 | 1 |
| Totale | 2960733 | 828334 | 616 | 196 | 3 |

La riduzione del 72% vale per questa combinazione senza pesi. Restano esclusi TLS, download dei binari, generazione AI, WebSocket, autenticazione reale e hook di pubblicazione del runtime. Le proiezioni JSONB richiedono comunque elaborazione PostgreSQL. Il risultato non stima il risparmio Neon o il costo di una singola query online. Le letture continuano a usare uno snapshot per operazione. Una cache tra richieste richiederebbe invalidazione coerente tra istanze, ruoli, disponibilità e scadenze. Il controllo delle foto è in blocco, mentre più associazioni in una sola mutazione cambierebbero il contratto di revisione e recupero.

Dopo un eventuale rilascio confrontare finestre UTC equivalenti per giorno, durata e attività sullo stesso branch. Registrare SHA, delta di `public_network_transfer_bytes`, volumi HTTP per route e operazioni MCP, distinguendo import, rigenerazioni e rinnovi live. Confrontare anche byte aggregati per richiesta a parità di mix, errori, latenze e carico del database. Separare le finestre con processi in background. Per indagare picchi verificare sequenze ripetute per sessione e sede a revisione invariata, distinguendo focus, rinnovi, riconnessioni e modifiche reali. I log proxy da soli non attribuiscono i byte alle query.
