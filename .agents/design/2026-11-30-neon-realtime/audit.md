# Audit della base bf36bff

## Stato operativo della correzione corrente

Il conteggio iniziale sotto rimane riferito alla base analizzata. La candidata verificata è `f4faf8a3da9940a19c8d5461a63cf549abd78c5d`, con push remoto, quattro deploy/alias corrispondenti e prove economiche native PASS. Il blocco Vercel per quota Fluid del team Hobby è storico: Andrea ha aggiornato il piano e la verifica di controllo conferma Pro attivo, nessun blocco e HTTP200 prima dei nuovi collaudi. [Versione e prove](evidence/candidate-release.json); [blocco precedente conservato](evidence/deployment-block-716dc4e.json).

La regressione aggiuntiva dei campi carta individuali è riprodotta da test indipendente: una snapshot processing durante conferma/3DS o recupero smontava i campi compilati. RED: 2 falliti/1 passato, poi GREEN 3/3 con test immutato; 24 regressioni mirate passate. La correzione conserva la fase locale applicando comunque gli aggiornamenti autorevoli. Questo difetto, come quelli del calendario e della quota personale, non è una decisione provvisoria approvata né aumenta artificialmente il conteggio delle87 decisioni storiche.

Gate locale 2144 test/226 file e 24 configurazioni/102 esecuzioni browser, sul medesimo sorgente congelato: assessment per fasi concluse e nuova matrice operativa completa. Il comando verify:web precedente conserva il FAIL di trasporto locale, di causa non accertata. La nuova prova cloud registra nuova ora SDK continua, 240 campioni e zero errori: segnale p95 1547 ms, rilettura p95 2188 ms, recupero massimo 3507 ms; poi le stesse 20 sessioni nelle app reali, 36 mutazioni e 72 riscontri DOM, p95 1965 ms e massimo 2075 ms. I test precedenti falliti/interrotti restano conservati.

I due debiti strutturali residui del backend sono **snapshot e lock globale sulle mutazioni** e **storico senza paginazione/retention**. Dispositivi fisici, Web Push reale e requisiti commerciali restano limiti separati. Le matrici seguenti distinguono base, implementazione e prove attribuite alle rispettive versioni.

15 rilievi distinti: 3 incoerenze attuali, 1 sottoscelta aperta, 7 limiti/compromessi tecnici-operativi, 4 debiti di verifica/tracciabilità. 87 decisioni numerate (82 decise, 4 rinviate, 1 da validare) non equivalgono a 87 debiti. Sostituzioni esplicite non sono conflitti attuali.

Il conteggio è riconfermato sul registro integrato: 85 righe tabellari e due decisioni mantenute nell'elenco. I quattro rinvii sono D15 (strategia commerciale), D16 (privacy/norme/operatività), D26 (abbonamenti) e D31 (obblighi legali/fiscali/privacy); D32 riguarda input comparativi sui concorrenti e resta da validare. Non bloccano l'ordinazione sandbox già approvata. D16/D31 bloccano invece l'apertura reale finché non vengono risolte. Le conferme successive in prosa hanno fonti e regole correnti esplicite: non si trasformano automaticamente in nuovi debiti né cancellano il contesto della decisione precedente.

| ID | Riscontro | Trattamento |
|---|---|---|
| A01 | AGENTS client vieta draft operativo locale e non riflette port live approvati | allineare istruzioni |
| A02 | flusso mantiene storico/checkout inline insieme a route dedicate | conservare regole correnti |
| A03 | gruppi scelta nascosti admin conservati nel catalogo; 2 occorrenze online | bonifica selettiva |
| A04 | autosave perde coda allo smontaggio | conferma uscita approvata |
| A05 | candidata/puntozero/evidenze datati | nuova matrice prove |
| A06 | approvazioni recenti in prosa e sostituzioni non strutturate | indice regole correnti |
| A07 | worker zero/stopped nell'ultima evidenza | workflow on-demand |
| A08 | nove poller e tre EventSource paralleli | revisioni push |
| A09 | eventi non coprono pubblico/gruppo guest/wallet/email/rider | scope e grant espliciti |
| A10 | snapshot globale/lock anche letture/riscrittura intera | estrazione mirata e benchmark |
| A11 | crescita storico/eventi/outbox non paginata | dataset accettazione/debito residuo |
| A12 | GET gruppi avvia tick globale | letture senza riconciliazione |
| A13 | errori Stripe gruppo assorbiti senza diagnostica | diagnostics esistente |
| A14 | E2E default seleziona host non avviati:9/17 test | selezione esplicita |
| A15 | gate comune frontend non versionato nel repo | gate candidata |

Fotografia cloud della ricognizione iniziale: PG 17.12/realtime off, autosuspend0, regione aws-eu-central-1. Migrazione PG 18 e suspend300 approvate. Get progetto Vercel404 nella ricognizione: worker cloud allora non riconfermato. Baseline architecture4 test e documentazione3passati; Playwright solo --list. Quella ricognizione non certificava browser/provider; le prove successive sono nella matrice finale. Demo isolate, gruppi senza deadline, rider manuale e capacità commerciali escluse non sono bug del perimetro sandbox.

## Perché esiste lo snapshot JSON

Lo snapshot non è richiesto da Neon. È una scelta del primo backend post-POC: il commit `0e6150b` introduce `createPostgresOrderingRepository` con una transazione e un lock sulla singola riga per serializzare scorte, capienza e idempotenza tra istanze. Il README della stessa revisione dichiara esplicitamente la priorità ad atomicità e verificabilità per un pilota a basso volume, rinviando la normalizzazione senza cambiare i contratti delle app. D80 conserva successivamente il modello nello snapshot per il proprio incremento; non impone di usarlo per sempre.

Questa scelta ha permesso di riusare il confine `OrderingRepository.transact` e comporre gruppi, promozioni, analytics ed email nella stessa transazione. Alla base analizzata anche le letture prendevano il lock e caricavano/serializzavano lo stato quando cambiava la versione. La precedente implementazione riscriveva il documento anche per letture senza modifiche; `24d2360` aveva già ridotto quel traffico tramite versione e cache immutabile. La stabilizzazione corrente aggiunge `read` per letture pure senza lock o journal, verificando comunque la versione nel database. Il lock globale e la serializzazione dell'intero snapshot restano sulle mutazioni.

Nella stabilizzazione approvata si estraggono revisioni, permessi e job in tabelle relazionali. Il resto del dominio rimane nello snapshot per contenere l'incremento. Non è una normalizzazione completa: un benchmark con storico realistico deve misurare attesa del lock, commit e dimensione prima di dichiarare sostenibile il carico. Il risultato determina il debito residuo, non una promessa di scalabilità commerciale.

## Impatto e chiusura dei rilievi

Il conteggio 15 e quello delle 87 decisioni descrivono la base `bf36bff`. Il collaudo dell'integrazione successiva ha inoltre riprodotto regressioni del prodotto: revisione del calendario obsoleta nella coda autosave, voce di Magazzino dell'impasto visibile quando la proiezione pubblica omette la dose e campi carta personali del gruppo rimontati vuoti da una lettura concorrente durante l'invio/3DS. Le correzioni seguono RED indipendenti; per la carta, 2 RED e poi 3 GREEN con test invariato, 67 regressioni mirate passate; successivi gate e primo pagamento online corretti sono verdi. È emersa anche contaminazione tra casi browser menu, ora isolati per caso nella sola fixture. Questi riscontri non sono nuove scelte di prodotto rinviate; le loro prove e lo stato del gate integrato sono nel [riesame](REVIEW.md).

| Priorità / ID | Evidenza e conseguenza | Chiusura richiesta / limite residuo |
|---|---|---|
| Alta A07 | Il processo continuo è distinto dalle Functions; con worker fermo le scadenze e gli invii non progrediscono a browser chiusi | Job durevoli e prova cloud con browser chiusi; build e dispatcher locali non bastano |
| Alta A08–A09 | Gli aggiornamenti periodici ripetono letture/lock anche in quiete; gli eventi precedenti non coprono tutte le audience | Proiezioni atomiche e consumer push per catalogo, contesto, gruppi, wallet, email, rider; rinnovi autorizzazione ammessi; confronto GB-ore Vercel concluso e attribuito alla versione misurata |
| Alta A10 | Un lock per tutte le sedi; il documento cresce con storico ed estensioni | Tabelle minime per push/job, query in batch e dataset 1000/100/5000; normalizzazione del resto resta eventuale intervento distinto |
| Alta A12 | Una GET gruppo riconcilia Stripe e altri gruppi, aggiungendo effetti e durata a una lettura | GET senza tick, webhook/job mirati; regressioni sulle quote e sul contante |
| Alta A04 | Smontare un editor può perdere la coda di autosalvataggio | Conferma uscita per dirty/saving/failed; rifiutare conserva la vista e la coda. Nessuna promessa di salvataggio dopo uscita confermata |
| Alta A14–A15 | Il comando browser predefinito seleziona test senza i server richiesti; una build verde non certifica tutti i flussi | Elenco esplicito di suite, gate comune con PG 18 e zero skip/flaky, artefatto identificato e collaudo online distinto |
| Media A03 | Due gruppi obsoleti rimangono nei dati ma erano nascosti dall'editor | Bonifica selettiva dry-run/apply, seconda applicazione vuota, ordini acquistati immutati. Non sostituire contenuti commerciali dal codice |
| Media A11 | Storico, eventi ed email non hanno ancora paginazione/retention organica | Misurare dataset e durata; non cancellare storico per far passare il benchmark. Limite mantenuto esplicitamente nel pilota |
| Media A13 | Eccezioni Stripe assorbite nel gruppo nascondono il motivo di un retry | Diagnostica esistente con ID e codice sicuro, niente segreti o contatti; esiti economici autorevoli separati dall'alert |
| Media A01–A02 | Istruzioni client e testo inline non descrivono più draft live e route dedicate | Allineare le fonti correnti ai contratti approvati, senza reintrodurre il vecchio percorso |
| Media A05–A06 | Verbali e punto zero hanno date/versioni diverse; conferme successive in prosa possono sembrare conflitti | Indice delle sostituzioni e matrice di evidenze con versione/ambiente; un vecchio riesame resta storico |
| Configurazione cloud | `suspend_timeout_seconds=0` usa il default300s, mentre -1 disabilita la sospensione. La precedente interpretazione come sempre attivo era errata; fonte e vecchia production osservate idle alle 19:48 UTC | Nuovo PG 18 con 300s espliciti, senza attribuire risparmio al passaggio0→300. Verificare separatamente CU/egress Neon e Fluid Memory Vercel. Sottoscrizioni aperte e rinnovi possono tenere attivo il database |

Le 15 voci sono deduplicate per causa, non un conteggio delle righe di codice o delle decisioni. A08 e A09 richiedono una stessa migrazione ma descrivono rispettivamente consumo e completezza. Gli 87 ID sono il conteggio alla base analizzata: le conferme successive non vengono sommate come se fossero altrettanti compromessi. Il rinvio di privacy/esercizio D16/D31 resta un blocco dell'apertura reale, non un errore del pilota sandbox.

## Stato dopo l'implementazione

Verifica aggiuntiva A05/A13 del 30 novembre alle 21:13 UTC, tramite sole API di controllo Vercel: `PIZZAOS_RELEASE` forza `pizzaos-observability-20261120`, mentre il progetto espone già `VERCEL_GIT_COMMIT_SHA` e il reporter lo supporta come fallback. Gli errori della candidata possono quindi essere attribuiti alla vecchia release. Andrea ha approvato la rimozione del solo override, senza cambiare DSN o codice, dopo costi/soak e collaudi. L'applicazione è stata poi completata alle 11:07 UTC del 1 dicembre; il nuovo deploy e l'invarianza delle altre variabili sono verificati alle 12:24 UTC. È un ulteriore riscontro della tracciabilità A05/A13, non un'altra decisione commerciale o una nuova causa aggiunta al conteggio della base.

La prima candidata comune è `0cfb9546f037c96c4e4f4146ac4203fd6131c76b`. Le sue misure restano attribuite a quella versione. Il collaudo del 1 dicembre ha inoltre trovato e corretto tre difetti: smontaggio dei campi carta del gruppo durante una lettura concorrente; riconciliazioni automatiche ripetute ogni 15 minuti per un intento già confermato annullato; idratazione del carrello con uno stato iniziale diverso fra server e browser. Non richiedono nuove scelte di prodotto: sono violazioni dei contratti approvati, coperte da RED/GREEN indipendenti. La conferma privata dell'annullamento riguarda l'esatto intento Stripe, non cambia lo stato pubblico dell'ordine e viene invalidata da un nuovo esito autorevole non annullato. La riconciliazione esplicita autorizzata continua a poter rileggere il provider.

Il primo gate integrato successivo ha avuto un timeout POC di causa non dimostrata; le ripetizioni diagnostiche sono passate. L'errore di idratazione del carrello è stato riprodotto separatamente e non viene presentato come causa accertata di quel timeout. Le build POC sono ora isolate e la traccia del primo fallimento è conservata. Il nuovo gate e i collaudi cloud della candidata corretta sono distinti dai risultati storici sotto e registrati nel riesame.

Il solo override `PIZZAOS_RELEASE` è stato rimosso il 1 dicembre alle 11:07 UTC, dopo la misura dei consumi: le nuove distribuzioni usano lo SHA Git automatico già supportato. DSN e altre variabili sono invariati; la configurazione delle distribuzioni precedenti resta immutabile.

Questa matrice descrive ciò che è corretto e ciò che resta da dimostrare; non converte le 15 voci iniziali in 15 problemi interamente chiusi.

| ID | Implementazione e verifica osservata | Residuo |
|---|---|---|
| A01 | Istruzioni client allineate a draft operativo e port live | Nessuna ulteriore scelta richiesta per questo punto |
| A02 | Fonte proprietaria allineata alle route dedicate correnti | Le vecchie descrizioni restano soltanto nei verbali storici |
| A03 | Bonifica selettiva applicata sul nuovo test; seconda applicazione vuota, dati acquistati conservati | Gestore responsabile della validità commerciale di prezzi/ricette, distinta dalla bonifica |
| A04 | Conferma uscita dirty/saving/failed e coda autosave corretta dopo RED indipendente | Uscita confermata non garantisce il completamento del salvataggio |
| A05 | Gate locale completo, versione comune identificata, costi e nuovo soak/UI hosted passati; registro online aggiornato | Nuovi acquisti, ora SDK/UI e verifica coordinata dei deploy del runtime completati; rilascio documentale finale verificato separatamente |
| A06 | Indice delle sostituzioni nel registro canonico; approvazioni successive collegate ai flussi | 87 decisioni storiche non costituiscono 87 debiti aperti |
| A07 | Daemon rimosso dal runtime; smoke Workflow e bootstrap reali passati, scadenze/email avanzate con browser chiusi | Nuovi contanti, 3DS e rimborsi PASS separatamente; helper del vecchio worker resta usato soltanto da test, senza avvio nel runtime |
| A08 | Nove poller e tre SSE sostituiti; 20 app hosted con 20 socket diretti e zero GET dati in quiete. Due ore comparabili: 19,4→0,23 GB-ore visualizzate sui tre progetti operativi, circa −98,8% | Contatori arrotondati, non totale del team o importi esatti di fattura; rinnovi autorizzazione ancora previsti |
| A09 | Scope, grant e revoche atomici; contratti locali, prova provider, nuova ora hosted con 20 identità e UI reale passati | Il carico provato delimita il pilota; non certifica dispositivi fisici o tutte le condizioni di rete |
| A10 | Revisioni/ACL/job relazionali, letture senza lock/journal, query in batch e cache committata; benchmark locale completo | Lock globale e serializzazione dello snapshot restano sulle mutazioni; nessuna normalizzazione completa dichiarata |
| A11 | Dataset1000/100/5000; sul runtime `f4faf8a` nuova ora SDK continua, 240 campioni e zero errori: segnale p95 1547 ms, rilettura p95 2188 ms, recupero massimo 3507 ms; poi le stesse 20 sessioni nelle app reali, 36 mutazioni e 72 riscontri DOM, p95 1965 ms e massimo 2075 ms | Paginazione/retention ancora assenti; primo soak lento e tentativi falliti/interrotti restano conservati |
| A12 | GET senza riconciliazione globale/provider, transizioni tramite mutazioni/webhook/job | Regresso delle quote contanti corretto e verificato; nuova prova economica hosted PASS, distinta dai test locali |
| A13 | Diagnostica sanitizzata e regressioni pertinenti nel gate locale | Recapito/retention degli alert e gestione presidiata restano debiti di esercizio |
| A14 | Selezione esplicita di 24 configurazioni browser; 102 esecuzioni passate, 92 scenari unici, zero skip/flaky | La suite locale usa provider sostituiti |
| A15 | `pnpm verify:web` versionato; 2144 test/226 file con PG18 e Node24, lint/tipi/build/architettura passati | La build cloud da sola non sostituisce questo gate né le prove online |

Oltre questi rilievi restano le condizioni di apertura commerciale già elencate nella [roadmap](../../product-definition/roadmap.md): D16/D31, backup con ripristino provato, monitoraggio e supporto. La configurazione VAPID è completata nel sandbox, ma ricezione Web Push a pagina chiusa su dispositivi fisici non attestata. Sono limiti distinti dalla sostituzione del polling.

