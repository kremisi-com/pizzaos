# Backend pilota online

## Integrazione dei branch — 10 dicembre 2026

Il [run 48608107870](https://github.com/kremisi-com/pizzaos/actions/runs/48608107870) pubblica `8d5ab105e9c1b630dba340bfa3e8c2d6342f0925`: verify, migrazione/verifica del solo `pizzaos_test` e promozione coordinata dei quattro progetti riusciti. Frontend riletti READY per hostname sulla stessa SHA; API verificata dal coordinamento CI e health 200. Anche gli ingressi admin, rider, client e www rispondono 200; l’host dedicato `rider.pizzaos.app` serve il deployment admin. Nessun nuovo ordine, pagamento o invio creato dal controllo. [Verbale, evidenze e limiti](../../.agents/design/2026-12-10-integrazione-pilota/REVIEW.md).

Il nuovo OAuth duraturo richiede ai collegamenti ChatGPT precedenti di ricollegarsi e scegliere la sede. Il collegamento Primary precedente non completa `capabilities`; la lettura aggregata trova soltanto i vecchi binding, senza nuovi collegamenti con sede. Nessun consenso modificato automaticamente e nessuna nuova chiamata MCP autenticata attestata online. Le prove locali comprendono 3889 test e 30 configurazioni browser; non sostituiscono il nuovo consenso né i collaudi reali dei provider.

Il 4 dicembre 2026, su richiesta esplicita di Andrea, rimossa nell'environment GitHub `Production` la regola `required_reviewers`. La rilettura API conferma la sola protezione branch e la policy esistente limitata a `main`; segreti e variabili non modificati. La sequenza `verify → migrate → release` del workflow resta invariata e procede senza approvazione manuale. Test locali del coordinamento: 84 passati, zero fallimenti o skip. Questa verifica attesta la configurazione GitHub, non un nuovo deployment completato.

## Migrazione e schema obbligatori nel rilascio — 4 dicembre 2026

Il [run GitHub Actions 47412837320](https://github.com/kremisi-com/pizzaos/actions/runs/47412837320), SHA `024a5d64a85c3f83806300b598d9e41386ef8a12`, conclude con successo verify, migrate e release dopo le approvazioni Production autorizzate da Andrea. Migrazione e verifica del solo `pizzaos_test` precedono la pubblicazione; anche la build API verifica lo schema con le vere credenziali runtime Vercel. Un fallimento blocca i passaggi successivi. Credenziale owner limitata al passo di migrazione CI; i deploy Git automatici dei quattro progetti sono disabilitati.

Target Production riletti dopo il rilascio: API `dpl_4Ejk5qacAvHDKw9otSzVqUFy1m1d`, admin/rider `dpl_XFCCPuHBXc2BeMepShQoEyYvoZAS`, client `dpl_5pbtuMRgSgvajx9QxkqJNJ6BMTdh`, landing `dpl_AfmNGpABcW8rbcuDPw3iEWEFTFZ3`, tutti READY/PROMOTED sulla stessa SHA. Health API e ingressi admin, rider, client e www HTTP 200. Nessun nuovo ordine, pagamento o invio effettuato da queste verifiche. La chiusura documentale successiva non modifica i sorgenti del runtime. [Riesame del gate e limiti](../../.agents/design/2026-12-04-release-schema-gate/REVIEW.md).

## Ripristino del caricamento Marketing — 4 dicembre 2026

Sul runtime `5a9111b09ae9e49e34dd88919f13e7edc26abdef`, i log Vercel del pilota test mostrano HTTP 500 con PostgreSQL `42P01` su clienti, campagne, compleanno e richiesta recensione. Verificata sul target corrente `calm-glitter-31577798` / `br-rough-butterfly-bgla1pdz` / `pizzaos_test` l'assenza di `customer_profiles`, `customer_profile_audit` e `customer_engagement_documents`.

Applicati in un'unica transazione soltanto gli schemi additivi `customerProfileSchemaSql` e `engagementSchemaSql` del repository, con i relativi indici e i grant già previsti da `src/migrate.ts` per `pizzaos_test_app`. Nessuna migrazione generale, conversione dello storage o modifica a dati e configurazioni commerciali. Tabelle e privilegi verificati dopo il commit. La pagina Marketing autenticata di `admin.pizzaos.app`, per la sede attiva, mostra poi directory clienti, campagne, compleanno e recensioni senza banner di errore. Nessuna creazione campagna, attivazione automazione o prova di invio email/push effettuata.

## Generazione delle foto del catalogo — 4 dicembre 2026

Commit `a162159ab242564394a9a193148a535950a850b8` rilasciato sugli alias: API `dpl_GKjQZtmPfTGAuqFYsnYbncRLMBF9` e admin/rider `dpl_HwtmjiXvmHJ42fwRk8yMcCjPGEQo`, Ready e SHA corrispondente. Migrazione additiva delle richieste immagini applicata al solo database pilota test, privilegi applicativi SELECT/INSERT/UPDATE verificati. Nessuna modifica al catalogo nella migrazione.

Dal browser admin autenticato, due generazioni reali Coca-Cola concluse tramite Workflow cloud e OpenAI: dati prodotto in 7,837 secondi e foto attuale in 8,684 secondi; anteprime WebP private rispettivamente 74.874 e 110.278 byte, renderizzate nella UI. Chiusura/riapertura del pannello durante la prima elaborazione con recupero del risultato. Nessuna applicazione delle anteprime alla bozza né pubblicazione del menu durante questa prova. Il caricamento di un nuovo file e l'applicazione con controllo revisione sono verificati localmente; client, landing e altri provider non sono ricollaudati da questo rilascio. Gate locale: 2.990 test del gate integrato, completamento separato di 138 scenari browser e successivi 55 test mirati; il primo fallimento della fixture gruppi resta distinto dal completamento. [Riesame, richieste e limiti](../../.agents/design/2026-12-04-menu-image-generation/REVIEW.md).

## Punto zero dati test — 3 dicembre 2026

Alle 18:01:38 UTC è stato azzerato il solo `pizzaos_test` sul branch `br-rough-butterfly-bgla1pdz` del progetto `calm-glitter-31577798`, senza nuova copia di recupero, su richiesta di Andrea. Rimane La Pizza Speciale con configurazione, 51 prodotti pubblicati, 122 ingredienti, bozze, 46 immagini e due account staff; Napo Pizza eliminata. Ordini 22→0, gruppi 11→0, sessioni 8→0; storico cliente/economico, code, notifiche e copia congelata ripuliti. Conservazione integrale verificata prima del commit; storage entities aperto e proiezioni ricostruite. Produzione ancora senza tabelle applicative, locale/demo e provider esterni esclusi.

Catalogo e immagine pubblica HTTP 200, sede eliminata 404; sessioni tecniche dei due account staff e storico vuoto verificati via proxy admin, poi sessioni rimosse. Nessun nuovo ordine o accesso Google/magic link reale. [Procedura](data-zero.md), [verifica e limiti](../../.agents/design/2026-12-03-data-zero/REVIEW.md). Questo intervento sui dati non attesta un nuovo deploy; le prove precedenti restano storiche della versione indicata.

## Ultimo stato registrato

Il 3 dicembre 2026 è pubblicato il runtime `0ac78890562f6785611e617fe4c66027d02e0fb9`, dopo l’integrazione dei lavori concorrenti e il consolidamento sui requisiti correnti. API `dpl_DfPLmu9t6YLUEG6wySp8T7xwqGsi`, client `dpl_BhjXkB1AgPvNbyDzuKic79WFFD7n`, admin/rider `dpl_EdY36far8EcWcKwbCaHFjyY4qftC`, landing `dpl_Cm1DkhbXYxcCDT3aTXhPFih95TQg`: Ready sulla stessa SHA, con alias corrispondenti e rider verificato sul deploy admin. La chiusura documentale successiva mantiene identici i sorgenti di runtime; gli alias vengono ricontrollati dopo il push finale.

Gate finale locale: 2902 test in 280 file e 135 esecuzioni browser su 28 configurazioni, zero skip o flaky, più lint/tipi/fixture/architettura/build. Migrazione idempotente del solo database test riuscita: entities aperto e privilegi corretti; 133 record con impronta invariata, 46 immagini e zero ordini/gruppi/job prima e dopo. Online health, ingressi pubblici e catalogo/immagine rispondono 200; accesso superadmin e storico vuoto verificati con una sessione tecnica poi rimossa. Client mobile e Magazzino/Menu/Profilo admin renderizzati senza errori JavaScript. Rider POC404 e API diretta senza credenziale403 sono gli esiti previsti. Nessun error/fatal nei log dei quattro deployment nella finestra di 15 minuti osservata.

Nessun nuovo ordine, pagamento o invio email; nessuna modifica a menu, prezzi o configurazioni commerciali. Google OAuth, Stripe/3DS, SMTP e Web Push su dispositivi fisici non sono stati rieseguiti. [Audit, prove e limiti del punto zero](../../.agents/design/2026-12-03-current-requirements/REVIEW.md). La precedente prova delle scritture mirate e della ricerca Google su `61d95db` resta nel [verbale proprietario](../../.agents/design/2026-12-03-save-consistency/02-inventory-writes/REVIEW.md#stato-delle-prove-online).

## Attivazione del writer per entità del 3 dicembre

Il 3 dicembre 2026 il pilota test passa al writer per entità del runtime `4d327bbcebf7cdd619b3d268c7f910ea5810714a`. API `dpl_CKFA9QHpsfUH9gcy1ySS735P7gSx`; tutti quattro gli alias Ready sulla stessa SHA. Conversione lossless584record, copia recuperabile confrontata su15tabelle, ritorno pre-uso verificato e resume dopo bootstrap51revisioni/68grant/0job. Modalità finale entities con mutazioni aperte e vecchio writer respinto; nessun intervento sul branch di produzione separato. Si tratta dello storage nello stesso PG18, non del vecchio trasferimento PG17→18.

Gate locale per fasi:2663test e24configurazioni browser/118esecuzioni, zero skip/flaky; profilo telefono separato1/1. Sul pilota: concorrenza disgiunta fra due pool, stato completo conservato dopo cleanup, HTTP/proxy, Workflow mirato e SDK20contesti con rinnovo/riconnessione passati. Letture UI autenticate cliente/admin verificate. Sospensione circa10minuti; nessun lavoro precedente pendente. Il nuovo checkout contanti con doppio invio e completamento è provato sulla copia cloud. Le prove Stripe/3DS/SMTP e l'ora di carico del1dicembre sotto restano della versione indicata; non certificano questo rilascio. [Verbale e limiti](../../.agents/design/2026-12-02-entity-persistence/REVIEW.md), [dati aggregati](../../.agents/design/2026-12-02-entity-persistence/acceptance/pilot-cutover.json).

## Evidenza del runtime del 1 dicembre

Runtime `f4faf8a3da9940a19c8d5461a63cf549abd78c5d`, verificato il 1 dicembre2026 nel sandbox pubblico con Stripe test. Il successivo commit di sola documentazione/evidenze mantiene identici i sorgenti del runtime; gli alias vengono ricontrollati sul commit finale dopo il suo push. Ready o health da soli non sostituiscono le prove operative sotto.

| Superficie | Deployment del runtime verificato | Riscontro |
|---|---|---|
| api | `dpl_HKmY9tSzh4h2CCiqmxSiAUVHs3Kz` | Ready e alias `api.pizzaos.app` corrispondente |
| client | `dpl_8VCw5TqvwuqdkBVWpMgUaVs6nuSU` | Ready e alias `client.pizzaos.app` corrispondente |
| admin | `dpl_CrbgLj6ULdr6kb3G1sdJ4hqCuGNM` | Ready e alias `admin.pizzaos.app` corrispondente |
| landing | `dpl_APQCudyvGs9DyGaKFyM9gA1Q6YGH` | Ready e alias `www.pizzaos.app` corrispondente |

Rider coincide con admin. HTTP e Workflow nello stesso servizio Node24/fra1. Target autorevole Neon `calm-glitter-31577798`/`br-rough-butterfly-bgla1pdz`, PG18.7/Francoforte, database pizzaos_test, ruolo applicativo pooled/TLS completo. Fonte PG17 congelata e produzione separata. Il cutover già applicato non è ripetuto e le correzioni non richiedono DDL.

Gate locale 2144 test/226 file e 24 configurazioni/102 esecuzioni browser, zero skip/flaky. 3600009 ms continui, 240 campioni, zero errori: segnale p95 1547 ms, rilettura autorevole p95 2188 ms, recupero massimo 3507 ms. Dopo l'ora, le stesse 20 sessioni montano le app reali: 36 mutazioni e 72 osservazioni DOM, p95 1965 ms, massimo 2075 ms. Cleanup sintetico0; nessun riuso dell'ora0cf. Contanti `a5affd64-a281-40e7-8771-842a60e93ce4` completed/cash_paid, aggiornamento DOM remoto e tre email sent. Carta `6e609480-95fb-48ad-a8d4-06c4ea6ecc28` con primo invio Elements/3DS reale, quindi cancelled/refunded, rimborso `re_3UhsFDAPiFV6wt8h2ulcBnJQ`. Gruppo `b0996c1f-8c99-4a17-aa81-d342a31d8092`, ordine `cc32316b-b55a-4a59-aca1-ac1e5a857fdd`: primo anticipo carta 150 centesimi, residuo contanti 150, totale 300 centesimi; completamento e rimborso misto Stripe/contanti di 150 centesimi ciascuno, comanda e totale conservati, nessun importo pending/failed o contante dovuto. Tutte le sessioni tecniche sono rimosse e la storia economica rimane. SMTP sent attesta accettazione del provider, non recapito inbox. Le transizioni già concluse prima di chiudere il browser non vengono descritte come avvenute dopo.

Workflow cloud PASS, API/pagine/proxy PASS e x-request-id sulle sessioni client/admin/rider. SHA diagnostico automatico verificato per configurazione e deploy, altre variabili/DSN invariati; nuovo recapito alert non attestato. [Evidenze del runtime](../../.agents/design/2026-11-30-neon-realtime/evidence/candidate-release.json), [riesame completo](../../.agents/design/2026-11-30-neon-realtime/REVIEW.md), [limiti e residui](../../.agents/product-definition/roadmap.md). VAPID configurato; ricezione Web Push fisica distinta e non verificata.

## Fotografia storica della prima candidata 0cf

Rilascio coordinato del 30 novembre2026 da `0cfb9546f037c96c4e4f4146ac4203fd6131c76b`, con prove SDK/UI e lettura finale consumi completate il 1 dicembre. Ambiente pubblico: **test**, con dati fittizi e Stripe sandbox. Rider appartiene ad admin; API e Workflow condividono lo stesso backend. I quattro progetti pubblicati sono API, client, admin/rider e landing. Il nuovo commerce individuale e del gruppo misto è in corso: Ready, health200 e prove realtime non ne attestano l'esito finale.

| Risorsa | Ultima evidenza disponibile | Stato registrato |
|---|---|---|
| API `api.pizzaos.app` | 30 novembre, `0cfb954`, `dpl_CMJMTmgHqXoRTBJn2McZ8u24fbsE` | Ready, alias corrispondente; Node 24/fra1, health200 e Workflow cloud verificato |
| Admin/rider | 30 novembre, `0cfb954`, `dpl_FGum7vkCd429xJSnRmKr98sHZsRj` | Ready, alias corrispondente; appartenenze e sessioni rider sul proprio host |
| Client | 30 novembre, `0cfb954`, `dpl_6KvQPt3ZavR1dx6N5padBv1fK7qm` | Ready, alias corrispondente; consumer Neon diretti verificati nelle app |
| Landing | 30 novembre, `0cfb954`, `dpl_8RhV9n1asg7SHg1FUMzPM9FgoYth` | Pubblicata nella candidata integrata; il verbale D74 del 23 novembre resta storico. Raccolta/report GA4 online distinti dal deploy |
| Workflow | 30 novembre, smoke e bootstrap cloud | Dispatcher orfano/committato e child conclusi; 8 job di bootstrap ammessi, 3 scadenze ordini ed email avanzate con browser chiusi. Daemon rimosso dalla candidata |
| Neon test | Cutover19:38–19:40 UTC del 30 novembre | Progetto `calm-glitter-31577798`, PG 18.7/Francoforte, branch `br-rough-butterfly-bgla1pdz`, database `pizzaos_test`, ruolo limitato pooled/TLS completo |
| Fonte precedente | Verifica privilegi dopo cutover | Progetto `dawn-base-64314765`, branch `br-tiny-art-baqa23dy`, ruolo app in sola lettura; conteggi/hash9 tabelle uguali prima delle migrazioni successive |
| Produzione distinta | Nuovo progetto30 novembre | Branch `br-little-moon-bglobwsq`, database `pizzaos_production`, separato e non usato dagli alias pilota |
| Email operative / Web Push | 30 novembre | `test_open` conservato; 21 email sent e nessuna pending dopo bootstrap. VAPID configurato; ricezione push su dispositivi fisici da verificare |

Le modifiche delle altre chat sono integrate come autorizzato da Andrea. Menu compilato in bozza, menu pubblicato dal gestore e versione del codice restano stati distinti. La bonifica rimuove soltanto strutture obsolete non correggibili dal pannello e conserva gli acquisti storici; seconda applicazione senza modifiche. Il primo preflight commerce si era fermato per un gruppo preesistente aperto. Il 1 dicembre, dopo autorizzazione esplicita e verifica degli invarianti, il gruppo è stato annullato tramite API: risposta200, stato cancelled, nessun pagamento/ordine, storia economica conservata e sessione temporanea rimossa. Il nuovo commerce individuale e di gruppo misto è in corso, senza esiti ancora attestati. [Evidenze e limiti della candidata](../../.agents/design/2026-11-30-neon-realtime/REVIEW.md), [punto zero](../../.agents/product-definition/current-state.md), [runbook corrente](pilot-operations.md).

## Verifiche della candidata del 1 dicembre 2026

La nuova ora SDK è stata eseguita dall'inizio sulla candidata `0cfb954`, con dataset sintetico di 1000 ordini terminali, 100 gruppi, 5000 email, due sedi e 20 identità. Durata 3.600.013 ms, 240 campioni, zero campioni falliti; segnale p95 1639 ms, rilettura autorevole p95 2325 ms e recupero massimo 3355 ms. L'ora interrotta su richiesta di Andrea il 30 novembre resta una prova incompleta e non è stata sommata a questa.

La fase UI è una prova distinta e completa con 20 nuovi contesti sulle app reali, 36 mutazioni e 72 riscontri DOM cliente/operatore: p95 2028 ms, massimo 2127 ms, zero errori. Il primo tentativo UI aveva fallito per un helper `tsx` non disponibile nel callback DOM serializzato; è conservato come fallimento della procedura di prova, senza riclassificarlo o eliminare campioni lenti. Il recupero UI non ripete né estende artificialmente l'ora SDK già completa. Cleanup selettivo concluso con zero residui del namespace e delle sessioni sintetiche; dati economici reali del sandbox conservati. [Riesame ed evidenze](../../.agents/design/2026-11-30-neon-realtime/REVIEW.md).

Le finestre comparabili del 30 novembre 18:00–19:00 UTC e 21:00–22:00 UTC usano 20 contesti su due sedi, con la stessa pausa/riapertura. La lettura finale del 1 dicembre conferma per API/client/admin **19,4→0,23 GB-ore visualizzate** di Fluid Provisioned Memory, circa **−98,8%**; Neon registra 1114→909 CU-secondi e 83.784.867→24.153.408 byte di egress. Le tre letture Vercel conservano gli stessi GB-ore arrotondati; le percentuali finali coincidono con la seconda. Sono aggregati per progetto con attività di sfondo, non importi di fattura né consumi totali del team; landing è esclusa da entrambe le somme. Il primo segmento AFTER comprende riletture compatibili con il confine calendario; nei circa 52 minuti finali non si osservano GET periodiche dei dati. [Contatori, finestre e limiti della misura](../../.agents/design/2026-11-30-neon-realtime/evidence/cost-comparison.json).

Commerce individuale e gruppo misto, verifica fisica Web Push e scelta dello SHA diagnostico restano separati da questi PASS. La rimozione dell'override `PIZZAOS_RELEASE` e la verifica del relativo nuovo rilascio non sono ancora attestate da questo registro.


## Backend e preparazione deploy Git del 26 novembre 2026

- Su richiesta esplicita pubblicato subito il backend corrente da `8bb1ee0`: `dpl_FRpN2bsbhAK4EPe6u6xZQb4UGs8U`, Ready e assegnato a `api.pizzaos.app`. Verificati `/health` 200, sessione anonima dal proxy admin 200 con `x-request-id` e destinazione dell'alias tramite API Vercel. Nessuna migrazione o pubblicazione del menu. Il manifest del rilascio conserva `reconciliation` a `fra1=0`; non è una prova di attività del worker.
- Il rilascio include la validazione delle bozze con nomi prodotto/opzione incompleti del commit `70bdd85`. La suite HTTP `product-types.acceptance.test.ts` verifica il salvataggio del nome vuoto e il rifiuto della pubblicazione incompleta. Controlli locali: lint, typecheck, build e 702 test servizio passati, 22 test PostgreSQL/Auth saltati per assenza del database di test; confini architetturali e test documentazione passati. Non è stata eseguita una nuova scrittura nel menu online.
- Preparazione Git su `main` nel commit `6297027`: handler TypeScript, build con controlli, Dockerfile worker e manifest versionati. Impostazioni cloud aggiornate sul progetto esistente: root `services/checkout-api`, file esterni inclusi, Other e Node 24. Dopo che Andrea ha completato la Login Connection GitHub, il repository `kremisi-com/pizzaos` è stato collegato il 26 novembre al progetto esistente. La lettura API conferma `productionBranch=main` e assegnazione automatica degli alias abilitata. Il manifest abilita `main` ed esclude gli altri branch, anche con barre nel nome. Il successivo push è stato verificato come descritto sotto.
- Prova del sorgente `6297027` senza assegnare alias: i controlli passavano, ma il compilatore NodeNext di Vercel segnalava import TypeScript incompatibili e la funzione rispondeva 500. Il candidato non è stato promosso. Correzione `2e55ee1`: il build Git genera lo stesso bundle esbuild del rilascio manuale e l'entry ESM lo importa da `dist`; il Dockerfile include anche la configurazione TypeScript della root. Secondo candidato `dpl_3y3cZwUKtTTD7mqnGWFCSeUWBoip`: lint, typecheck, 702 test (22 saltati), build, bundle API e immagine worker riusciti su Vercel; health 200 e accesso diretto senza credenziale proxy 403, con `x-request-id`. Dopo la promozione, alias verificato su questo deployment e sessione anonima via proxy admin/client 200. Worker configurato a zero istanze; nessuna nuova prova di ordine, email o salvataggio online. Questa prova precedeva il collegamento GitHub, completato successivamente.

- Attivazione verificata dopo il collegamento GitHub: il push `d6c80d8` su `main` ha generato `dpl_Dto6uaztTQiB9RfNEHNuFpzbnEGH`, con `source=git`, commit e branch corrispondenti e target Production. La build ha eseguito lint, typecheck, 702 test passati/22 saltati, compilazione e preparazione API/worker ed è diventata Ready. `api.pizzaos.app` è stato assegnato automaticamente al deployment senza comandi CLI di deploy o promozione; health e sessione anonima tramite proxy admin/client rispondono 200 con `x-request-id`. Non servono ulteriori collegamenti o interventi manuali per i push su `main`. Il worker resta configurato a `fra1=0`; migrazioni e pubblicazione menu restano esplicite.

## Allineamento catalogo e rilascio del 25 novembre 2026

- Causa verificata: API pubblica ancora al sorgente `63baf1e`; la validazione precedente rifiutava il campo `inventoryMode` introdotto dal catalogo impasti/formati. L'editor aggiornato e il backend precedente producevano «Catalogo pizza non valido». Non è stato necessario cambiare la validazione corrente né i contenuti del menu.
- API, admin/rider e client sono stati compilati dal candidato consolidato e promossi ai rispettivi alias. Nessuna migrazione richiesta; nessuna pubblicazione del menu cliente, modifica di piano o riattivazione volontaria del worker. Manifest di caricamento con istanze worker a zero; la lettura piattaforma registra comunque desired 1, ready/total 0 e stopped. I log riportano quota Hobby Daemons di 5 CPU ore mensili esaurita: l'avanzamento automatico non è certificato.
- Verifica online autenticata: il retry dalla scheda precedente riceve correttamente 409 perché la revisione è cambiata durante gli altri lavori; le modifiche locali rimangono nella scheda. Una nuova scheda legge la bozza corrente; una modifica annullata prima del blur conserva esattamente il nome e invia il normale salvataggio. Risposta PUT 200 alle 11:14:45 UTC, stato e toast «Bozza salvata.». La scelta su conservazione/scarto delle vecchie modifiche locali resta all'utente.
- Health 200; sessione anonima 200 dai proxy admin e client con `x-request-id`. I runtime log esaminati riportano l'arresto del daemon per quota e warning del driver sulla semantica futura SSL; non attestano un errore applicativo nel salvataggio riuscito. La verifica degli URL temporanei protetti non è riuscita con il collegamento Vercel; il collaudo sopra usa i domini canonici dopo la promozione.
- Verifica locale dal candidato: 1.242 test passati, 22 PostgreSQL/Auth saltati; lint, build di tutti i workspace, typecheck servizio e architettura passati. Suite browser menu: 2 scenari passati, incluso `dough-stock.spec.ts` (bozza → pubblicazione → cliente e consumo impasto/formato); 3 falliti su percorsi/asserzioni precedenti, inclusi i comandi rimossi «Salva bozza» e «Impasti, basi e formati». La suite completa menu non viene dichiarata verde: l'aggiornamento di questi scenari rimane distinto dalla correzione del deploy.

## Cronologia delle evidenze

Le sezioni successive conservano risultati e configurazioni **alla data del titolo**. In caso di differenza, per l'ultimo stato documentato usare la tabella sopra; per lo stato effettivo occorre una nuova lettura della piattaforma.

## Salvataggio menu al blur del 24 novembre 2026

- Correzione admin `63baf1e`: campi testuali e numerici salvati alla perdita del focus, toast dopo risposta positiva, azioni immediate e richieste sequenziali. Admin/rider `dpl_CqAbxzGw18CYtn2bw8CmrKGZire1` Ready sugli alias operativi.
- Il backend online era ancora `6a872c5`: la validazione dell’intestazione rifiutava `pizzaCatalog`, causando lo stesso errore generico sia aggiungendo un impasto sia rinominandolo. Pubblicato il servizio dal sorgente `63baf1e`, deployment `dpl_Bxad278mEfoBnjYGtKmsQva1HzAT`, Ready su `api.pizzaos.app`; health HTTP 200. Worker verificato stopped, zero istanze totali/pronte. Nessuna pubblicazione del menu cliente.
- Verifiche locali: 129 test admin, lint, typecheck e build; 611 test servizio passati e 22 test PostgreSQL saltati in assenza dei database di test, typecheck/build servizio e controllo architettura passati. La suite autosave verifica nessuna richiesta durante la digitazione, toast dopo salvataggio al blur, aggiunta di impasti/basi/formati e gestione degli errori.
- Evidenza online: pagina autenticata riletta dopo i deploy con stato **Bozza salvata** e senza errore. La bozza risultava nel frattempo modificata dall’operatore; non sono state aggiunte scritture di prova concorrenti. Il comportamento dettagliato del blur e del toast è verificato localmente, non con una nuova modifica browser online.

## Importazione menu e magazzino del 24 novembre 2026

- Sorgente `6a872c5`: backend `dpl_2AN5ZoTg79YDspBequ64zV1awT9p` e admin/rider `dpl_GSVH4gQFfKGJpkBvaVUoSTC1ZVK6` compilati, Ready e promossi al pilota. Health API 200. Worker lasciato stopped, zero istanze ready. Il client mantiene il proprio deploy esistente.
- Analisi e backfill sul solo `pizzaos_test`, branch `br-tiny-art-baqa23dy`: 37 ingredienti creati senza inventare dosi/giacenze, 90 ricette collegate nelle due bozze. Pubblicato e dati operativi conservati. Ripetizione e reimportazione con ID rigenerati senza modifiche allo snapshot.
- Verificati online selettore completo con 38 ID distinti, sei riferimenti della ricetta signature, nuove descrizioni e campi Da verificare. Dosi, giacenze, allergeni e composizioni incomplete richiedono verifica del gestore prima della pubblicazione. [Analisi, ingredienti ed evidenze](../../.agents/design/2026-11-24-menu-import/REVIEW.md).

## Menu operativo del 23 novembre 2026

- D79 pubblicata sul pilota test dal sorgente `d29be4d`. Backend `dpl_8tUisMi9HQ8MB1zRgADkWb8z5vhP`, admin/rider `dpl_CUUsUrQHLbGBdSCJzmcvi5f15cL1`, client `dpl_94LPMRvFEQro4UkUZUBiMtLieVUQ`. Sul database `pizzaos_test` il ruolo proprietario ha creato `ordering_menu_images` e assegnato SELECT e INSERT al ruolo applicativo esistente.
- Verificati health del nuovo backend e accesso alle app. Dal pannello autenticato è stata compilata e riletta la bozza della sede pilota con cinque sezioni e quattordici voci. Sul sottodominio pubblico il catalogo continua a servire il menu precedente. La validazione da parte del gestore precede la pubblicazione della bozza.
- I totali e la conferma end-to-end di un ordine configurato sono stati provati nel fixture browser locale. [Verifiche](../../.agents/design/2026-11-23-menu-ordering/REVIEW.md).

## Apertura delle email operative del pilota del 23 novembre 2026

- Su richiesta dell'utente, `OPERATIONAL_EMAIL_MODE=test_open` è attivo solo sul pilota. Le email operative seguono l'indirizzo dell'account che effettua l'ordine. Per ripristinare la lista di prova, impostare `OPERATIONAL_EMAIL_MODE=test` e ripubblicare API e worker.
- Backend da `a612d89`, deployment `dpl_9UgPUXaVmpjgnXi75QdRTdHdULYM` Ready su `api.pizzaos.app`. Worker `reconciliation` con una istanza pronta e attiva in `fra1`. Health, sessione anonima e provider di accesso del client rispondono 200. L'accesso via email è disponibile.
- Verifica locale: test di un ordine al ritiro con destinatario fuori lista, recupero della ricevuta bloccata e invio di accettazione e «Ordine pronto». Suite backend con 525 test passati e 22 PostgreSQL saltati, typecheck, build e lint passati.
- Prima del rilascio la coda del pilota non conteneva invii in sospeso. La verifica online del rilascio ha coperto configurazione e disponibilità del servizio. Il recapito a un nuovo destinatario resta da verificare con un ordine del pilota.

## Ricerca della sede con Geoapify del 23 novembre 2026

- D78 pubblicata nel pilota test dal commit `88be963`. Backend `dpl_8kqhZrtpHL4wpF2585BmxgsxUz4H` e admin/rider `dpl_DVMHmpwXwR4YPKczWBqpgw44btxW` sono Ready sui domini canonici. Il servizio riusa la variabile Secret `GEOAPIFY_API_KEY`; il worker resta pronto in una sola istanza `fra1`.
- La geocodifica con la chiave di test ha restituito Via della Tessitura 30 a Cavaria con Premezzo. I test browser locali hanno verificato scelta, salvataggio e rilettura con il servizio di test. La prova online ha verificato health e sessione anonima (200), rifiuto della ricerca sede senza sessione (401) e restituzione del civico dall'API pubblica dei suggerimenti di consegna (200).
- Il collaudo del salvataggio online richiede la conferma dell'indirizzo dal Profilo di un operatore.

## Sottodomini delle sedi del 23 novembre 2026

- Pilota test D76 pubblicato nel team `kremisis-projects` dal sorgente `2e40052` con le modifiche dei sottodomini. Backend `dpl_7rA21YdUcULUvEacmVsjDHXaBtzu`, client `dpl_GXuFnzn9839udrFjm3JrGKVdcPTc`, admin/rider `dpl_CpW3xWZMiCYD386efzeEbkdRRe8j`. L'autocompletamento indirizzi D77 segue il proprio rilascio.
- Il wildcard `*.pizzaos.app` è verificato sul progetto `pizzaos-client`. `lapizzaspeciale.pizzaos.app` risponde in HTTPS con la pagina di sito non configurato e il servizio risponde 404 alla ricerca della sede. `client.pizzaos.app` e `bella-napoli.pizzaos.app` restituiscono la lista pilota.
- Health API 200, accesso diretto senza credenziale 403, sessione anonima via proxy client 200. Worker `reconciliation` pronto, una istanza in `fra1`. Il primo deploy backend era privo del pacchetto workspace `@pizzaos/domain` e ha restituito 500. Dopo il ripristino del deploy precedente, il bundle corretto è stato caricato fuori dal monorepo con Node 24 e pubblicato.
- Assegnazione dal superadmin, menu della sede e gruppo sono stati provati localmente. Nessuna nuova sede è stata salvata nel pilota per il collaudo. Il login Google sul nuovo tipo di host ha una prova locale della callback con provider simulato.

## Risorse registrate prima degli aggiornamenti menu del 23–24 novembre

Elenco storico: deployment e numero istanze sono stati successivamente superati dai verbali sopra. Gli ID dei progetti restano riferimenti di identificazione, non attestazioni di attività.

- Landing: [www.pizzaos.app](https://www.pizzaos.app/), progetto `pizzaos-landing` (`prj_yyR1GmNDbfdtbR6ssqOgqUB15Te8`), deployment `dpl_4QWPXgyvGo32WkGRfgPoHspspMHr`.
- Frontend operativo: [admin.pizzaos.app](https://admin.pizzaos.app) e [rider.pizzaos.app](https://rider.pizzaos.app), progetto Vercel `pizzaos-admin` (`prj_KzbNoKFKlPO2c8VhzHi5pfDCxDuO`), deployment `dpl_DVMHmpwXwR4YPKczWBqpgw44btxW`.
- Client: [client.pizzaos.app](https://client.pizzaos.app), progetto `pizzaos-client` (`prj_0qkFSagSHGAOMNrtRIRdRlQb1GmE`), deployment `dpl_GXuFnzn9839udrFjm3JrGKVdcPTc` con wildcard `*.pizzaos.app`, collegato allo stesso backend test.
- Backend: [api.pizzaos.app](https://api.pizzaos.app/health), progetto `pizzaos-api` (`prj_01XINfSPgNT78cwfwq34z62SyDbg`), deployment `dpl_9UgPUXaVmpjgnXi75QdRTdHdULYM`. API Node 24 e daemon `reconciliation` separati. Il daemon da 1 GiB è pronto con una istanza in `fra1`.
- Team Vercel `kremisis-projects`, piano Hobby. Il nome dell'ambiente Vercel Production identifica gli alias pubblici del pilota, con `PIZZAOS_ENVIRONMENT=test`, database test e chiavi Stripe test. L'organizzazione Neon è passata a Launch il 23 novembre.
- Il backend usa `test_open` per le email operative. La configurazione Secret conserva la lista dei destinatari per la modalità `test`. Client e admin usano il backend HTTPS e il relativo segreto proxy server-only; le origini canoniche di admin/rider sono configurate nello stesso progetto. Landing e backend condividono la chiave Secret dei pass demo. Nessun segreto nei sorgenti o nel pacchetto caricato.
- Neon, account Andrea: progetto `pizzaos` (`dawn-base-64314765`), PostgreSQL 17, `aws-eu-central-1`. Branch test `br-tiny-art-baqa23dy`, database `pizzaos_test`, migrazione idempotente. Ruolo `pizzaos_test_app` con lettura/scrittura, senza superuser o CREATE nello schema pubblico.
- Produzione isolata: branch `br-sweet-recipe-baucjxbe`, database `pizzaos_production`, vuoto e non migrato. Nessuna credenziale applicativa di produzione pubblicata. La copia iniziale di questo database nel branch test è inutilizzata.

## Autenticazione e provider: configurazione iniziale del 5 novembre

Le modalità email sono state aggiornate il 23 novembre a `test_open`; le restrizioni iniziali sotto non descrivono l'ultima configurazione registrata.

Google OAuth usa l'account scelto dall'utente e il progetto `pizzaos-pilota-2026`, client `PizzaOS Pilota Web`, pubblico esterno in modalità test, con i due superadmin come utenti di prova. Callback esatte: ciascuna origine admin/rider/client + `/api/pilot/auth/callback/google`. Gli scope sono soltanto openid, profilo ed email. Entrambe le email comunicate sono configurate come superadmin; l'accesso rider richiede comunque l'abilitazione nella sede.

Resend è sul piano gratuito verificato nel pannello ($0/mese, 3.000 email transazionali), con `pizzaos.app` verificato in Irlanda e mittente `PizzaOS <accesso@pizzaos.app>`. La chiave dedicata permette soltanto invio da questo dominio. SMTP TLS 465 autenticato. Aggiunti TXT `resend._domainkey` e CNAME `rsend`/`send` richiesti dal provider; nessuna modifica ai nameserver o alla posta in ingresso. Termini e creazione delle credenziali approvati esplicitamente dall'utente. Inviato un solo magic link di prova a `andrea.napolitano@kremisi.com`, con autorizzazione specifica: Resend conferma **Delivered**, email `01a1ab8d-b2df-7c62-9264-aadef5e46e14`. Il link non è stato consumato durante quella verifica. Nella successiva prova cliente, autorizzata dall'utente, le email operative sono rimaste in modalità test con allowlist limitata all'account di prova `napolitanoandrea00@gmail.com`: ricevuta, accettazione e avvio consegna del nuovo ordine risultano Delivered. ID ed evidenze nel [verbale client](online-client-verification.md); le altre destinazioni restano bloccate.

Stripe usa la sandbox dell'utente. Webhook `we_1UYORKAPiFV6wt8hBrXIYBh6` su `https://api.pizzaos.app/v1/stripe/webhook`, per stati PaymentIntent e rimborsi; segreto protetto su Vercel. Le chiavi Stripe esistenti non sono state create o ruotate.

## Verifiche online iniziali (prima del rilascio client)

- HTTPS e health del backend; API senza segreto proxy rifiutate; sessione e provider corretti per entrambi gli host; callback OAuth sul proprio dominio.
- Google reale su admin e rider, due sessioni Auth.js persistenti e distinte. Rider inizialmente anonimo dopo il login admin; autenticato ma non abilitato prima della relativa appartenenza; autorizzato dopo l'abilitazione attraverso il pannello admin.
- Cookie Secure/HttpOnly senza Domain, risposte auth no-store, mutazioni da origine diversa negate. Percorsi dell'altra area ricondotti alla home locale, API amministrative e demo vietate sull'host rider. DTO rider senza email cliente o dettagli Stripe.
- Sede fittizia `verifica-online`: ordine contanti `d19533cd-1e58-4154-85e2-48b420152021`, retry idempotente sullo stesso ordine, accettazione/preparazione/pronto nel pannello admin, assegnazione, avvio e completamento nel pannello rider. Esito `completed/cash_paid`; scorta da 10 a 9.
- Ordine carta `b8d18990-f4e1-4b93-8773-3e5b91dd20ec`: pagamento sandbox da 100 centesimi EUR confermato con Visa di test tramite API Stripe, rilevato automaticamente; evento Stripe con zero consegne webhook pendenti. Annullamento e rimborso reale in sandbox da 100 centesimi riuscito: `cancelled/refunded`. Nessun addebito live. La prova non copre Stripe Elements/3DS nel browser cliente.
- Firma webhook valida accettata, payload alterato rifiutato. Riconciliazione eseguita anche senza le viste ordini aperte.
- Worker arrestato e riavviato: nuova istanza Alive a `fra1`, stessi ordini, incasso, rimborso e stock dopo il riavvio. Nessuna identità o sessione sintetica creata in SQL: le prove HTTP autenticate hanno usato le sessioni prodotte dai login Google reali.
- Corretto il collegamento «Area rider» del pannello consegne: usa l'origine rider fornita dalle pagine server; fallback locale `/rider`.
- Corretta la conferma «Controlla la tua email» per i metadati email aggiunti da Auth.js all'URL di verifica; regressioni per flag locale, metadati standard e URL combinato. La stessa correzione è presente e verificata nei sorgenti client, senza pubblicare quel frontend.
- Sede di prova lasciata **chiusa ai nuovi ordini**. I due ordini fittizi restano consultabili nel database test; nessun dato commerciale di produzione.

Verifiche repository: 425 test backend inclusi PostgreSQL reale e SMTP locale, 97 test admin e 116 test client; TypeScript/lint/build delle app e controllo architettura superati. Artefatto backend Node 24 installabile con npm ci, audit senza vulnerabilità note. Evidenze locali e riepilogo senza segreti in `.codex/evidence/`.

## Verifica successiva con il client pubblicato

Il [verbale del 5 novembre](online-client-verification.md) documenta il percorso completo dal browser cliente con login Google reale, ordine `30d3f817-4f14-44fb-82ac-d0b67a67530d` da 1,00 €, Stripe Elements e challenge 3DS autenticata, accettazione/preparazione admin, assegnazione/partenza/completamento rider e tre email operative Delivered. Stato finale `completed/paid`, scorta 9 → 8 e punti 1 → 2; sede richiusa. Client lint/typecheck, 116 test e build rieseguiti con successo. Restano prova da dispositivi fisici distinti e gli altri scenari online elencati nel verbale, incluso il limite delle bozze di configurazione obsolete.

## Ripristino e collaudo del 23 novembre 2026

- Connessione diretta a `pizzaos_test` su Neon verificata. La migrazione additiva dello snapshot è stata applicata sul branch test con il ruolo proprietario. Il ruolo applicativo ha letto la versione dopo la migrazione e il trigger risulta abilitato. Typecheck e build superati. Riesecuzione locale del backend con 477 test passati e 22 saltati per indisponibilità del PostgreSQL locale. Le prove PostgreSQL del 20 novembre restano documentate nel [benchmark](../../.agents/design/2026-11-20-snapshot-traffic/REVIEW.md).
- Artefatto API/worker ricostruito da `24d2360` e pubblicato su `api.pizzaos.app` come `dpl_FCG6eQss3GTSH1HwR6d4GQ8xJZqG`. Deploy Ready, build 36 secondi. Health, sessione anonima, sedi e catalogo rispondono 200. La chiamata diretta senza credenziale proxy risponde 403, con `x-request-id` coerente con il payload. Il proxy client usato in quel collaudo non esponeva lo stesso header.
- Il worker del nuovo deploy è stato verificato con una sola istanza Ready in `fra1`. Con le tre sessioni esistenti nel browser desktop, la sede fittizia è stata aperta per una fascia con capacità 1. L'ordine `8948014a-c682-480a-9c10-ba66f77e89a1` da 1,00 € è stato accettato, preparato, assegnato e completato dalla vista rider. Client dopo ricarica e admin hanno mostrato il completamento. Stripe ha confermato `livemode=false`, `succeeded` e challenge 3DS autenticata sul PaymentIntent `pi_3UetvgAPiFV6wt8h34TQaUqA`.
- Ricevuta, accettazione e avvio consegna risultano inviati al primo tentativo nel servizio e ricevuti nella casella Gmail di prova. La sede fittizia è stata richiusa e il worker riportato a `fra1=0`, con zero istanze desiderate, pronte o presenti.
- Durante gli ultimi 152 secondi con worker attivo, `updated_at` dello snapshot è rimasto invariato. La pagina del piano Launch mostrava 0,00 USD e le metriche di consumo erano ancora a zero con ritardo dichiarato fino a un'ora. Resta la misura del traffico fatturabile Neon con finestre comparabili. Nei log Vercel sono comparsi avvisi SSL di node-postgres su stderr e due timeout di `/v1/pilot/stream` al limite di 300 secondi. La prova ha usato un unico dispositivo fisico. Recapito dell'alert tecnico e retention del provider richiedono ancora una verifica dedicata.

## Ingressi POC del 23 novembre 2026

Configurata una password demo Secret sul backend dell'ambiente test. Pubblicati i tre artefatti dagli aggiornamenti locali su `24d2360`. Su [client](https://client.pizzaos.app/poc) e [admin](https://admin.pizzaos.app/poc) sono stati verificati online form, password errata, sessione valida, rendering della demo e rifiuto 403 delle API operative con quella sessione. Su rider, `/poc` restituisce 404 e l'ingresso ordinario 200.

Il client ordinario mostra la copertina del POC e le azioni verso menu e gruppo. Catalogo e health rispondono 200. Il proxy client inoltra ora `x-request-id` nella lettura del catalogo e i due proxy lo inoltrano nel rifiuto demo verificato. Per le schermate e i servizi ancora da collegare vedere [accesso POC e interfaccia operativa](../../.agents/product-definition/flows/poc-and-interface.md).

Verifiche locali: 6 scenari browser demo e 6 scenari browser ordinazione individuale/gruppo passati, 116 test client, 97 admin, 478 servizio con 22 skip PostgreSQL locale. Lint, typecheck, build e confini architetturali verificati. Le prove online di questo rilascio coprono accesso, isolamento e letture pubbliche.

## Accesso dalla landing del 23 novembre 2026

I form demo e prova gratuita mostrano dopo l'invio due pulsanti verso `https://client.pizzaos.app/poc` e `https://admin.pizzaos.app/poc`. Ogni pulsante invia un pass firmato per la sua destinazione tramite POST. Il backend accetta l'origine canonica `https://www.pizzaos.app`; il pass scade dopo dieci minuti. Vercel conserva la chiave di firma come Secret su landing e API.

Playwright ha verificato l'invio con il servizio email simulato e l'apertura di entrambi i POC da browser. Online sono stati verificati i link canonici, il rifiuto di un form incompleto e i POST con pass firmati sulle due destinazioni. Entrambe mostrano la demo, rifiutano l'accesso alle API operative e respingono pass invalidi, scaduti o per l'altro dominio. Su rider `/poc` risponde 404 e il POST è rifiutato. La verifica online non ha inviato email.

## Limiti e gestione successiva

### Ispezione del 20 novembre 2026

Prima di qualsiasi deploy dell'osservabilità, `/health` ha risposto HTTP 500 con `FUNCTION_INVOCATION_FAILED`. Dopo il login corretto, i log del deployment `dpl_74ZKgDk81HKFv7oUtnggxiTdiWQP` hanno mostrato PostgreSQL 53000: quota superata. Neon conferma 5.533.768.020 byte di egress nel periodo novembre, oltre i 5 GB Free, ed endpoint test sospeso dal 9 novembre. Il nuovo periodo inizia il 1 dicembre alle 01:00 italiane. Le prove del 5 novembre sopra restano evidenze per quella versione/data e non attestano disponibilità corrente.

L'utente ha scelto di restare sul gratuito: worker `reconciliation` sospeso con override fra1=0, verificati desired/total/ready=0. Nessun nuovo deploy. Sul progetto corretto sono predisposti SENTRY_DSN Secret, PIZZAOS_RELEASE/NODE_OPTIONS Config e Node 24.x; nessuna altra credenziale modificata. Sentry è collegato, alert dedicato attivo e prova risolta; il vero errore quota è registrato in PIZZAOS-BACKEND-2. [Verbale Sentry](../../.agents/design/2026-11-20-backend-observability/SENTRY_VERIFICATION.md), [pacchetto e procedura di ripristino](../../.agents/archive/2026-11-20-restore-test-after-quota.md). Il reset e la riduzione/verifica del traffico sono precondizioni del ripristino; nessun upgrade o riavvio automatico eseguito.

### Limiti registrati nel pilota del 5 novembre

La quota gratuita Daemon Hobby è condivisa dal team: 420 GB-ore di memoria al mese permettono al massimo 17,5 giorni a 1 GiB; la quota CPU o altri Daemon possono ridurre tale durata. Al raggiungimento del limite Vercel arresta i Daemon. Non è un servizio continuo mensile illimitato. [Limiti ufficiali](https://vercel.com/docs/daemons/limits).

Anche Neon Free ha una quota: 100 CU-ore mensili per progetto. Con il compute fissato a 0,25 CU e il worker che interroga il database ogni 5 secondi, equivale a circa 400 ore (16,7 giorni) di database attivo, prima di altri utilizzi. La durata effettiva del pilota gratuito dipende quindi da entrambe le quote, senza upgrade automatici. [Piano Neon](https://neon.com/pricing).

Il plugin Vercel collegato a Development Kremisi legge il progetto backend, ma la scrittura delle sue variabili risponde ancora Project not found: allowlist email e redeploy backend sono stati applicati dal pannello. Admin/rider e il successivo client sono stati pubblicati tramite il plugin esistente. La landing non è stata aggiornata. Le callback dei tre host applicativi sono configurate; il login Google del client è ora verificato.

L'attivazione commerciale con database, utenti e pagamenti live richiede un rilascio distinto; restano le decisioni D16/D31 del progetto.

## Annullamento e uscita sul sottodominio del 30 novembre 2026

Correzione `7d4d465fd9fa000f342d141799475f684f62593c`, pubblicata dal deploy automatico backend `dpl_AAJB1AJT38GX1GER1DvKN82uDy9q`, concluso con successo. Il filtro delle route cliente ammette `cancel` e `leave` verificando la sede del gruppo; permessi personali e transizioni restano di competenza del servizio gruppo.

Verifica HTTP online attraverso il proxy pubblico di `https://lapizzaspeciale.pizzaos.app`, sede test `verifica-online`, con due sessioni ospite distinte e cookie HttpOnly. Creato un gruppo vuoto `5a1f59c1-b611-48fc-8031-23dbdaed54c7`, eseguiti ingresso e uscita dell'invitato: `leave` risponde 200 (`requestId` `444b86be-e0c3-4553-851d-d9f8d5431b9d`), il suo contesto torna vuoto e il gruppo resta aperto con il solo organizzatore. L'organizzatore annulla: `cancel` risponde 200 (`requestId` `c95dca17-8f5e-47dc-8b3e-1e67f8e6646c`), il suo contesto torna vuoto e una nuova lettura conserva `cancelled`. Nessun ordine, pagamento o rimborso creato; nessun gruppo preesistente modificato.

Verifiche locali sulla versione Git con la sola correzione: 12 test HTTP sottodomini passati, inclusi account/ospite, permessi contrari e isolamento tra sedi; suite backend 836 passati e 22 saltati; lint, typecheck, build e architettura passati. Le regressioni client hanno contato 57 passati su 58 nel primo giro; il caso preesistente sulla modifica delle scelte altrui è passato nella riesecuzione isolata. La prima esecuzione nel checkout con altre modifiche in corso aveva prodotto timeout anche su casi preesistenti, senza fornire evidenza sulla correzione.

Questa prova attesta il flusso HTTP sul sottodominio con quote non pagate. Non attesta click o conferme nel browser: Computer Use è stato interrotto perché non poteva determinare con sufficiente certezza l'URL corrente. Il check Vercel del client sullo stesso commit ha segnalato un errore di build; il client non è stato modificato da questa correzione e la prova ha usato il frontend già online. Rimborsi reali e dispositivi fisici restano fuori da questa verifica. Evidenze locali prive di credenziali: `.codex/checks/group-subdomain-online-evidence.json` e `.codex/checks/group-subdomain-local-evidence.json`.


## Ripristino tabella contatti cliente — 3 dicembre 2026

Sul solo database test corrente `calm-glitter-31577798` / `br-rough-butterfly-bgla1pdz` / `pizzaos_test`, una query di sola lettura ha rilevato l'assenza di `public.customer_ordering_contacts`, già prevista da `src/schema.sql`. Questo impediva la lettura/scrittura del contatto account richiesta dal checkout. Applicato soltanto il `CREATE TABLE IF NOT EXISTS` del repository, con chiave `customer_id` e telefono non vuoto di massimo 100 caratteri. Non sono state eseguite la migrazione generale, la conversione della persistenza per entità o modifiche ai contatti storici.

Verifica successiva: tabella presente e privilegi `SELECT`, `INSERT`, `UPDATE` effettivi per `pizzaos_test_app`. Nessun dato personale letto o inserito per la diagnosi. Questa evidenza attesta schema e permessi; non equivale a una conferma d'ordine online né al rilascio del nuovo passaggio telefono dopo accesso.


## Extra e ordinamento dal Magazzino — 3 dicembre 2026

Commit `bfd5f6cae9ff764127fa78ccfc4c73b1f303d8ab`, inviato e verificato su origin/main. Rilasci automatici Production osservati Ready nel pannello Vercel: [admin](https://vercel.com/kremisis-projects/pizzaos-admin/6Lu3kBDuAe8ELSKmgeozQXkdq2zn), [servizio](https://vercel.com/kremisis-projects/pizzaos-api/93QG8AssMg1EK4Yn22SXTqmL8p4H), entrambi sul commit indicato.

Sul dominio admin il pulsante **Imposta ordine extra** apre il dialog con l’elenco degli ingredienti Possibile extra e i controlli su/giù; chiusura e focus verificati. L’ordine commerciale corrente non è stato modificato nella prova online. La persistenza via drag/drop e l’ordine nella scheda cliente senza pubblicazione sono verificati localmente dalla suite Playwright, tre casi passati. La mozzarella senza lattosio a 130 centesimi e la rimozione del gruppo Varianti dal menu della sede sono [aggiornamenti di contenuti verificati separatamente](data/menu-extras-2026-12-03.md). Nessun ordine o pagamento inviato.

Controlli e limiti delle suite complete sono nel [riesame](../../.agents/design/2026-12-03-inventory-extra-order/REVIEW.md); la prova non attesta il lavoro concorrente sulla persistenza per entità, escluso dal commit.
