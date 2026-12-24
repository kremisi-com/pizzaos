# Esercizio del pilota test

Runbook aggiornato per l'incremento Realtime del 30 novembre 2026. [Runtime e comandi](README.md), [ultimo stato registrato e cronologia](online-deployment.md), [lavoro residuo](../../.agents/product-definition/roadmap.md). Non sostituisce una procedura di produzione né attesta nuovi controlli cloud.

## Rilascio del collegamento Dot

L'API e il proxy Admin devono essere rilasciati insieme con il workflow pilota coordinato. Questo incremento usa la tabella OAuth già installata e non richiede nuove credenziali o DDL. Il workflow esegue la sua verifica dello schema ordinaria. Il push sul branch di lavoro non avvia il rilascio di `main`.

1. Eseguire i test di `src/mcp` e `src/mcp-oauth.contract.test.ts` con `PIZZAOS_TEST_DATABASE_URL` sul database PostgreSQL dedicato `pizzaos_individual_test`. Verificare anche la decisione di copertura MCP contro la base del branch.
2. Quando è autorizzato il collaudo online, usare una sede e un account di test con ChatGPT. I vecchi collegamenti ChatGPT richiedono un nuovo consenso per selezionare la sede. Collegare la sede e provare `capabilities` prima e oltre i dieci minuti, anche dopo il logout Admin. Verificare il rifiuto di una sede diversa e il distacco in Admin su `/oauth/mcp/connections`. Un eventuale distacco inviato da ChatGPT può essere confermato osservando l'evento `oauth_revocation` e il rifiuto dei token. La documentazione della [piattaforma ChatGPT](https://developers.openai.com/plugins/build/auth#testing-and-rollout) descrive rotazione e riconnessione, senza impegnarsi a inviare il callback al distacco.
3. Per recuperare da un rinnovo committato con risposta incerta, rileggere i collegamenti su Admin. Un riuso revoca la famiglia e richiede un nuovo consenso. In rollback, scollegare prima le famiglie Dot nuove da Admin o con la revoca OAuth. La versione precedente non applica la nuova durata e le nuove concessioni non hanno il binding Auth.js richiesto da quella versione.

Il registro conserva per 30 giorni dal singolo evento gli identificatori di famiglia, account, sede e client, l'evento e l'orario. Gli eventi sono consenso, rinnovo, distacco, revoca OAuth, riuso e perdita di permesso. Le scadenze sono applicate in lettura; la pulizia opportunistica elimina a lotti i record scaduti. Non copiare token, codici, cookie o payload della richiesta nei log. Le prove locali non attestano un nuovo rilascio o la ricezione del distacco da ChatGPT.

## Prima di un rilascio

Il branch autorizzato è `main`. Il progetto Vercel esistente deve essere collegato a `kremisi-com/pizzaos`, con root `services/checkout-api` e accesso ai file esterni; il manifest del servizio definisce installazione, controlli e handler Nitro/Workflow. Il push avvia il workflow coordinato descritto sotto; i deploy Git diretti sono disabilitati. Verificare esito del workflow, SHA dei quattro deployment e alias effettivi. Una build fallita conserva il precedente alias: il push riuscito da solo non prova un rilascio. Non riavviare il vecchio Daemon: l'esecuzione automatica della candidata usa job durevoli.

Identificare commit candidato, progetto backend `pizzaos-api` nel team corretto, database `pizzaos_test`, origini app e chiavi Stripe sandbox. Non usare il nome Vercel Production come prova di un ambiente commerciale: gli alias pubblici del pilota servono test. Il database commerciale separato non va usato dalle prove.

Eseguire `pnpm verify:web` con PostgreSQL18 locale dedicato: lint, tipi, architettura, tutti i test senza skip, build e suite browser esplicite. Il build hosting esegue lint/tipi/build: non tenta di usare il database dedicato locale. Applicare lo schema con la connessione diretta del database corretto. Durante il cutover conservare dump recuperabile, impedire scritture sulla fonte, copiare i dati aggiornati e verificare conteggi/hash; applicare bonifica selettiva e bootstrap prima della promozione. Pubblicare servizio/admin/client coordinati e far rileggere le configurazioni prima del salvataggio. Non aprire una sede durante un disallineamento.

Controllare health e letture via proxy, 403 senza credenziale, cookie/ruoli per host, `x-request-id` su risposte/errori e log sanitizzati. Un health positivo non prova dispatch email o avanzamento delle scadenze.

## Rilascio coordinato con GitHub Actions

Il rilascio comprende il gate sulle decisioni di copertura MCP. Per l’attivazione dell’endpoint e il collaudo con un client autenticato usare la [procedura MCP del pilota](mcp-pilot.md).

Il workflow `.github/workflows/pilot-release.yml` risponde a push su `main` e avvio manuale soltanto su `main`. Il rilascio procede automaticamente attraverso `verify → migrate → release`, senza approvazione manuale nell'environment GitHub Production: un fallimento delle verifiche o della migrazione impedisce i job successivi. I rilasci sono serializzati senza cancellare quello in corso. I quattro manifest Vercel disabilitano i deploy Git automatici: il push non può pubblicare un frontend aggirando la migrazione.

Il percorso mirato confronta la base con l'ultimo registro GitHub riuscito e gli ID effettivi di Vercel. Ricontrolla schema e permessi runtime prima e dopo la promozione, senza usare l'owner. Prepara e promuove esclusivamente il frontend ammesso, conservando ID, SHA e tentativo degli altri tre progetti. Per discrepanze usare il [recupero](../../docs/testing/pilot-recovery.md). Il percorso completo segue questi passaggi.

1. Verifica locale in CI con Node24, PostgreSQL18 isolato, lint/tipi/test/build del servizio, contratto schema, confini architetturali e test del coordinamento.
2. Controllo SHA corrente e destinazione esplicita: endpoint Neon `ep-twilight-firefly-bge9si4x.c-9.eu-central-1.aws.neon.tech`, database `pizzaos_test`. `release:database` confronta l'URL runtime con questi valori e verifica endpoint/database e identità effettive delle due connessioni, migra con owner diretto e verifica schema/permessi anche con la connessione runtime. DDL, grant e prima verifica committano nella stessa transazione con lock e timeout; un errore annulla la transazione. Nessuna conversione writer.
3. Build remote dei quattro progetti esistenti, stessa SHA e target Production del pilota, con `--skip-domain`. Vercel non esporta le variabili Secret/sensitive: il backend esegue `schema:verify` nella build remota, usando la vera `DATABASE_URL` del progetto e confrontando hostname/database/ambiente/ruolo con le aspettative non segrete della CI. Non vengono modificati i segreti Vercel né usate versioni locali fittizie. Credenziali owner assenti da questo job e da Vercel. Ogni deployment deve essere READY e appartenere a team/progetto/SHA previsti; non si pubblica durante questa fase.
4. Rilettura autorevole di tutti i deployment, verifica che la SHA sia ancora main e nuova verifica read-only di schema/permessi. Solo dopo si promuovono API, admin/rider, client e landing. Il ruolo admin database non è mai aggiunto a Vercel.

Prima dello staging, lo step «Simula le build frontend evitabili» stampa per Admin, Client e Landing la build che salterebbe o il motivo per cui la build sarebbe necessaria. Confronta la candidata con la SHA del deployment Production attivo di ciascun progetto. Include le dipendenze workspace transitive e indica di fare la build quando cambiano lockfile, configurazione globale o migrazioni, oppure quando il confronto è incerto. Il risultato è informativo. Solo il classificatore verificato può selezionare il percorso mirato. Test locali con `node --test scripts/pilot-frontend-build-dry-run.test.mjs`.

### Configurazione iniziale

Nell'environment GitHub esistente [Production](https://github.com/kremisi-com/pizzaos/settings/environments) configurare il solo branch ammesso `main`, senza revisori richiesti né attesa manuale, come autorizzato da Andrea. La protezione del branch per l'environment e le dipendenze tra i job restano obbligatorie. Il nome Production identifica il target Vercel del pilota test, non il database commerciale. Le credenziali si configurano nel provider, direttamente da Andrea o tramite strumento esplicitamente autorizzato, senza incollarle in chat o salvarle nel repository:

| Segreto environment | Valore richiesto |
| --- | --- |
| `PIZZAOS_MIGRATION_DATABASE_URL` | Connessione PostgreSQL diretta owner del database pilota corrente `pizzaos_test`. Nessun endpoint pooled. |
| `PIZZAOS_RUNTIME_DATABASE_URL` | Connessione del ruolo esistente `pizzaos_test_app` allo stesso endpoint/database pilota, ottenibile da Neon senza ruotare la password. La build remota verifica indipendentemente la propria connessione effettiva. |
| `VERCEL_TOKEN` | Token con accesso al team esistente `kremisis-projects` e ai quattro progetti del pilota. |

Variabile environment non segreta `PIZZAOS_DATABASE_APPLICATION_ROLE=pizzaos_test_app`. Il segreto owner è referenziato soltanto nello step migrazione e non è presente durante installazione/build/deploy. Nessun environment o `.vercel` viene caricato come artefatto. CLI fissata a `68.6.0`, Actions fissate a SHA. Senza configurazione completa il workflow fallisce senza pubblicare; gli alias già online rimangono serviti.

Le aspettative `PIZZAOS_EXPECTED_DATABASE_HOST`, `PIZZAOS_EXPECTED_DATABASE_NAME` e `PIZZAOS_EXPECTED_ENVIRONMENT` sono dichiarate nel workflow e passate come parametri non segreti alla build API. `schema:verify` richiede queste aspettative anche nell'uso amministrativo manuale; il vecchio comando `migrate` resta disponibile senza questo vincolo di ambiente. Cambiare database del pilota richiede aggiornare le aspettative e i segreti nella stessa revisione.

### Errori e recupero

La ripetizione del rilascio su uno schema già allineato evita `ALTER TABLE` sulle colonne già presenti del controllo storage, della coda push e dell'onboarding dei ristoranti. Il controllo nel catalogo precede il DDL: `ADD COLUMN IF NOT EXISTS`, da solo, prende comunque un lock esclusivo fino al commit e può bloccare tutte le letture canoniche durante le verifiche di schema e grant. Le colonne realmente mancanti continuano a essere aggiunte atomicamente, sotto il lock delle migrazioni. Regressioni su PostgreSQL18 in `src/database-schema.contract.test.ts`: lettura runtime aperta durante la migrazione ripetuta, aggiornamento dello schema precedente e migrazioni concorrenti. Queste prove locali non sostituiscono il controllo di richieste e Sentry durante il rilascio online.

Schema incompatibile, permessi insufficienti, timeout o migrazione fallita impediscono lo staging e la pubblicazione. Build/staging falliti lasciano gli alias precedenti; eventuali candidate non pubblicate restano consultabili. Una nuova SHA su main prima della promozione rende obsoleta la candidata. Ripartire sulla SHA corrente, dopo aver corretto la causa.

Le assegnazioni di domini fra progetti Vercel distinti non sono atomiche: un guasto durante la promozione ferma i progetti restanti e può lasciare un rilascio parziale. Prima di riprendere leggere i target Production e gli alias dei quattro progetti, distinguere una risposta persa da un mancato commit e confrontare SHA/manifest. Nessun retry cieco, force promote o rollback automatico del database. La pipeline non verifica invii provider, pagamenti, dispositivi fisici o conversioni strutturali del writer; restano i collaudi del rilascio.

Verifiche locali: `src/database-schema.contract.test.ts` (PostgreSQL), `node --test scripts/pilot-release.test.mjs` (coordinamento) e `schema:contract:check`. Il [riesame](../../.agents/design/2026-12-04-release-schema-gate/REVIEW.md) separa test e configurazione cloud.

## Job durevoli e apertura controllata

Verificare URL e secret Realtime abbinati al database18, origini esatte e capability rinnovate. Prima di attivare un nuovo sottodominio della sede, verificare la sua origine nella allowlist Realtime dell'ambiente oltre al mapping del dominio nelle app: il collaudo a due sedi non certifica automaticamente nuove origini. Registrare la configurazione e provare la sottoscrizione dal nuovo host. Il bootstrap parte in dry-run; `--apply` richiede un World Workflow attivo per il deployment esplicito. Nessun pending job deve essere lasciato senza dispatcher ammesso. Durante il collaudo verificare stato delle operazioni pendenti, modalità email/destinatari e costo/quote disponibili sull'account attuale. Non riattivare vecchi ordini o invii senza riesaminarli.

Aprire solo la sede di prova con capacità controllata e dati validati. Provare ordine contanti e carta/3DS, coda, ritiro/consegna, email e scadenza con viste chiuse; controllare ordini, scorte, riserve, punti e rimborsi dopo riavvio. Provare revoche, logout e recupero rete nelle sottoscrizioni private. Registrare data, commit di ogni superficie, ID ordine/pagamento/invio, dispositivi e limiti. Lasciare espliciti lo stato finale di sede e job.

## Misura del traffico

Annotare piano corrente, contatori disponibili e ritardo di aggiornamento mostrato dalla piattaforma. Confrontare finestre equivalenti con20sessioni e2sedi: aggiornamenti UI in quiete prima/dopo, poi attività controllata. Registrare separatamente GB-ore Fluid Memory Vercel, invocazioni e durata, CU/tempo compute e traffico Neon; distinguere attività estranee e aggregazioni di progetto. I rinnovi di capability restano richieste brevi e le sottoscrizioni possono mantenere Neon sveglio. La misura su [PostgreSQL locale](../../.agents/design/2026-11-20-snapshot-traffic/REVIEW.md) verifica l'ottimizzazione ma non il traffico fatturabile o le GB-ore.

Il vecchio piano di attesa del reset Free è [archiviato](../../.agents/archive/2026-11-20-restore-test-after-quota.md), superato dal ripristino su Launch. Non usarlo come azione pendente. Quote/prezzi e piani vanno letti sulla piattaforma al momento dell'azione, non dedotti da verbali precedenti.

## Guasti e limiti

Correlare errori con la [diagnostica](observability.md). Un pagamento incerto si recupera sullo stesso tentativo; un rimborso fallito si ritenta dalla gestione ordine; email e job automatici non autorizzano duplicazioni manuali. Un conflitto configurazione richiede rilettura e revisione della bozza.

### T023

Procedura per il collaudo. Il referente di turno della pizzeria gestisce
il cliente per prodotti, ritiro, consegna e rimborsi. Per accesso e problemi
tecnici il contatto è info@pizzaos.app. Andrea segue gli alert via email
durante il servizio. Prima dell'uso reale concordare con la sede referente,
sostituto, copertura e canale urgente. Nessun invio o rimborso reale in prova.

1. Registrare ora, ambiente e identificativi tecnici senza dati personali.
   In caso di ordini o incassi incerti il referente sospende Accetta nuovi
   ordini in Profilo, Identità e contatti. Controllare il salvataggio e
   l'effetto sul client. Senza conferma considerare incerto anche lo stop.
2. Verificare ordine, quote, aggiunte e tentativo originale sul conto corretto.
   Se manca la risposta, rileggere prima di riprendere lo stesso tentativo.
   Evitare preparazioni, addebiti, rimborsi o incassi alternativi duplicati.
   Solo dopo rifiuto definitivo si può riprovare o passare ai contanti se previsti.
3. Per rifiuto, annullamento o scadenza verificare separatamente il rimborso
   degli importi incassati. Se fallito, ritentare dalla gestione ordine senza
   riaprirlo. Restituire ogni quota a chi l'ha pagata. Per i contanti
   attestare solo restituzioni effettuate. In caso di consegna fallita
   il gestore decide se riassegnare o annullare.
4. Andrea verifica il percorso coinvolto. Riconciliare ordini, incassi,
   rimborsi, scorte e notifiche. Solo dopo tale verifica il referente della sede
   riapre e verifica dal client. Registrare tempi, impatto e anomalie residue.

### T021 e T022

Andrea è il referente tecnico per il primo servizio. Riceve regolarmente le email Sentry del team Kremisi. Restano le regole esistenti per errori nuovi, regressioni e alta priorità. La finestra di 30 minuti della regola per nuovi errori e regressioni limita le ripetizioni. Nessun nuovo monitor o controllo periodico su Neon. Un fermo totale o un ordine bloccato senza eccezioni possono passare inosservati.

**Prima del servizio (T021)**. Confermare con la sede chi contattare, la copertura del turno e come fermare e riaprire gli ordini online. Verificare che Andrea possa consultare posta, Sentry, log e workflow Vercel dell’API e consumi Neon. Controllare ambiente, versione, destinatari, soglie e quote, inclusi i limiti di spesa e i periodi di attività inattesa del database dai contatori del provider. Verificare i 30 giorni previsti per la diagnostica e i metadati raccolti. Annotare le verifiche mancanti prima dell’apertura.

**Durante il servizio**

1. Prendere in carico anche le segnalazioni della sede senza attendere un’email. Annotare ora, ambiente e funzione coinvolta. Aprire l’evento Sentry se presente, controllare release, operazione e codice. Cercare nei log API per orario e `requestId` quando disponibile. Per un job consultare anche il relativo run. Tenere separati test e produzione.
2. Verificare dal client e dall’admin cosa funziona e quali ordini la sede vede. Se ordini o incassi sono incerti, chiamare subito la sede, concordare la sospensione dei nuovi ordini online e confermarne l’effetto prima di accettare richieste alternative. Controllare gli ordini già acquisiti prima di trascriverli o prepararli di nuovo.
3. Per indisponibilità controllare il rilascio Vercel, lo stato e le quote Neon. Un `/health` positivo da solo non prova l’accesso agli ordini. Per i pagamenti confrontare l’ordine con lo stesso tentativo nel conto Stripe corretto. Evitare nuovi addebiti o rimborsi finché l’esito è incerto. Per notifiche o job fermi verificare coda, scadenza, tentativi e stato canonico con la sede. Non rilanciare alla cieca né modificare il database a mano.
4. Se il problema persiste, mantenere la sede informata e coinvolgere il supporto del servizio interessato con i soli riferimenti tecnici necessari. Prima della riapertura verificare il percorso coinvolto, riconciliare ordini, incassi e invii pendenti e ottenere conferma dalla sede. Registrare orari, impatto, intervento, esito e attività residue, senza contatti, note, dati di pagamento, credenziali o payload. Chiudere la segnalazione solo dopo la verifica.

**Prova ancora da eseguire (T022)**. In test con dati fittizi seguire la [prova controllata](observability.md) e verificare che l’evento possa attivare la regola (nuovo errore o regressione fuori dalla finestra di deduplica). Andrea verifica email, ambiente e versione, ritrova l’errore nei log del processo che lo ha generato e simula con la sede presa in carico, intervento e ripristino. La prova locale da sola non verifica i log Vercel. Registrare SHA, orari di emissione, ricezione, presa in carico e recupero, verifica di assenza di dati personali ed eventuali lacune. Se manca un passaggio, lasciare aperta la prova. Il recapito abituale e le prove storiche non attestano questa esercitazione.

Backup con ripristino provato, retention, prova di intervento, supporto e D16/D31 restano criteri aperti prima dell'uso commerciale. Il ripristino della connessione dopo una quota non è una prova di ripristino da backup.

## Writer per entità

Per conversione, pausa, recupero dei Workflow e riapertura usare il [runbook del cambio writer](entity-storage-cutover.md). È una migrazione di struttura nello stesso PostgreSQL18 test; non ripetere il precedente trasferimento tra progetti. Il gate della candidata e il verbale online restano obbligatori.

## Attivazione delle mance Stripe Connect

Il collegamento si gestisce da **Integrazioni → Stripe**. Lo stesso conto dell’esercente riceve gli addebiti diretti di ordini individuali, aggiunte, quote e saldi dei gruppi e mance. Il locale usa il proprio Stripe Dashboard, sostiene le commissioni Stripe e gestisce gli accrediti. PizzaOS applica zero commissioni sui pagamenti. La configurazione è per ambiente.

1. Applicare schema e verifica del database con il [rilascio coordinato](#rilascio-coordinato-con-github-actions).
2. Usare chiave Stripe server e chiave pubblicabile client della stessa piattaforma e modalità. Le mance riusano il collegamento canonico dell’onboarding ristoranti; il gestore completa il collegamento Stripe in Integrazioni. Non esiste una seconda mappa di conti per le mance. La carta richiede un conto pronto, abilitato agli incassi e agli accrediti, con commissioni e Dashboard dell’esercente.
3. Configurare una destinazione per gli eventi dei conti connessi all'URL del servizio `/v1/stripe/connect-webhook` e salvare `PIZZAOS_STRIPE_CONNECT_WEBHOOK_SECRET`. Includere `account.updated`, `payment_intent.succeeded`, `payment_intent.processing`, `payment_intent.payment_failed`, `payment_intent.canceled`, `charge.refunded`, gli eventi di rimborso e gli eventi di apertura, aggiornamento e chiusura delle contestazioni. Il webhook della piattaforma continua a gestire gli eventi di sua competenza, inclusi gli ordini storici incassati prima di Connect.
4. Prima di abilitare una sede, risolvere eventuali tentativi e quote aperte del flusso precedente. Un pagamento storico con intento già registrato usa il proprio conto per il recupero e il rimborso. Se manca un riferimento e il tentativo potrebbe essere arrivato al provider, verificare l’esito sul vecchio conto prima di chiudere il caso.
5. Collaudare in sandbox con due sedi e due conti. Nel verbale includere pagamenti individuali con 3DS, quote e saldi di gruppo, aggiunte, mance, rimborsi e verifica del saldo piattaforma. Registrare ambiente, versione e prove prima di abilitare l’incasso commerciale.

La restrizione o revoca del conto, riletta dal collegamento canonico in **Integrazioni → Stripe**, impedisce nuove mance. I tentativi esistenti conservano il conto registrato e rimangono riconciliabili. Filtrare e verificare i movimenti da **Consegne → Mance** e usare il Dashboard del conto connesso per rimborsi e contestazioni.

[Addebiti diretti](https://docs.stripe.com/connect/direct-charges?platform=web&ui=elements) · [Webhook Connect](https://docs.stripe.com/connect/webhooks).
