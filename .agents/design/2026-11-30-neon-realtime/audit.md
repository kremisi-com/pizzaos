# Audit della base bf36bff

15rilievi distinti: 3incoerenze attuali,1sottoscelta aperta,7limiti/compromessi tecnici-operativi,4debiti di verifica/tracciabilità. 87decisioni numerate (82decise,4rinviate,1da validare) non equivalgono a87debiti. Sostituzioni esplicite non sono conflitti attuali.

| ID | Riscontro | Trattamento |
|---|---|---|
| A01 | AGENTS client vieta draft operativo locale e non riflette port live approvati | allineare istruzioni |
| A02 | flusso mantiene storico/checkout inline insieme a route dedicate | conservare regole correnti |
| A03 | gruppi scelta nascosti admin conservati nel catalogo;2occorrenze online | bonifica selettiva |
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
| A14 | E2E default seleziona host non avviati:9/17test | selezione esplicita |
| A15 | gate comune frontend non versionato nel repo | gate candidata |

Cloud: PG17.12/realtime off, autosuspend0, regione aws-eu-central-1. Migrazione PG18 e suspend300 approvate. Get progetto Vercel404 nella ricognizione: worker cloud corrente non riconfermato. Baseline architecture4test e documentazione3passati; Playwright solo --list. Nessuna nuova certificazione browser/provider. Demo isolate, gruppi senza deadline, rider manuale e capacità commerciali escluse non sono bug del perimetro sandbox.

## Perché esiste lo snapshot JSON

Lo snapshot non è richiesto da Neon. È una scelta del primo backend post-POC: il commit `0e6150b` introduce `createPostgresOrderingRepository` con una transazione e un lock sulla singola riga per serializzare scorte, capienza e idempotenza tra istanze. Il README della stessa revisione dichiara esplicitamente la priorità ad atomicità e verificabilità per un pilota a basso volume, rinviando la normalizzazione senza cambiare i contratti delle app. D80 conserva successivamente il modello nello snapshot per il proprio incremento; non impone di usarlo per sempre.

Questa scelta ha permesso di riusare il confine `OrderingRepository.transact` e comporre gruppi, promozioni, analytics ed email nella stessa transazione. Alla base analizzata anche le letture prendevano il lock e caricavano/serializzavano lo stato quando cambiava la versione. La precedente implementazione riscriveva il documento anche per letture senza modifiche; `24d2360` aveva già ridotto quel traffico tramite versione e cache immutabile. La stabilizzazione corrente aggiunge `read` per letture pure senza lock o journal, verificando comunque la versione nel database. Il lock globale e la serializzazione dell'intero snapshot restano sulle mutazioni.

Nella stabilizzazione approvata si estraggono revisioni, permessi e job in tabelle relazionali. Il resto del dominio rimane nello snapshot per contenere l'incremento. Non è una normalizzazione completa: un benchmark con storico realistico deve misurare attesa del lock, commit e dimensione prima di dichiarare sostenibile il carico. Il risultato determina il debito residuo, non una promessa di scalabilità commerciale.

## Impatto e chiusura dei rilievi

Il conteggio15 e quello delle87decisioni descrivono la base `bf36bff`. Il collaudo dell'integrazione successiva ha inoltre riprodotto due regressioni del prodotto: revisione del calendario obsoleta nella coda autosave e voce di Magazzino dell'impasto visibile quando la proiezione pubblica omette la dose. Entrambe sono corrette dopo RED indipendente. È emersa anche contaminazione tra casi browser menu, ora isolati per caso nella sola fixture. Questi riscontri non sono nuove scelte di prodotto rinviate; le loro prove e lo stato del gate integrato sono nel [riesame](REVIEW.md).

| Priorità / ID | Evidenza e conseguenza | Chiusura richiesta / limite residuo |
|---|---|---|
| Alta A07 | Il processo continuo è distinto dalle Functions; con worker fermo le scadenze e gli invii non progrediscono a browser chiusi | Job durevoli e prova cloud con browser chiusi; build e dispatcher locali non bastano |
| Alta A08–A09 | Gli aggiornamenti periodici ripetono letture/lock anche in quiete; gli eventi precedenti non coprono tutte le audience | Proiezioni atomiche e consumer push per catalogo, contesto, gruppi, wallet, email, rider; rinnovi autorizzazione ammessi; confronto GB-ore Vercel ancora necessario |
| Alta A10 | Un lock per tutte le sedi; il documento cresce con storico ed estensioni | Tabelle minime per push/job, query in batch e dataset 1000/100/5000; normalizzazione del resto resta eventuale intervento distinto |
| Alta A12 | Una GET gruppo riconcilia Stripe e altri gruppi, aggiungendo effetti e durata a una lettura | GET senza tick, webhook/job mirati; regressioni sulle quote e sul contante |
| Alta A04 | Smontare un editor può perdere la coda di autosalvataggio | Conferma uscita per dirty/saving/failed; rifiutare conserva la vista e la coda. Nessuna promessa di salvataggio dopo uscita confermata |
| Alta A14–A15 | Il comando browser predefinito seleziona test senza i server richiesti; una build verde non certifica tutti i flussi | Elenco esplicito di suite, gate comune con PG18 e zero skip/flaky, artefatto identificato e collaudo online distinto |
| Media A03 | Due gruppi obsoleti rimangono nei dati ma erano nascosti dall'editor | Bonifica selettiva dry-run/apply, seconda applicazione vuota, ordini acquistati immutati. Non sostituire contenuti commerciali dal codice |
| Media A11 | Storico, eventi ed email non hanno ancora paginazione/retention organica | Misurare dataset e durata; non cancellare storico per far passare il benchmark. Limite mantenuto esplicitamente nel pilota |
| Media A13 | Eccezioni Stripe assorbite nel gruppo nascondono il motivo di un retry | Diagnostica esistente con ID e codice sicuro, niente segreti o contatti; esiti economici autorevoli separati dall'alert |
| Media A01–A02 | Istruzioni client e testo inline non descrivono più draft live e route dedicate | Allineare le fonti correnti ai contratti approvati, senza reintrodurre il vecchio percorso |
| Media A05–A06 | Verbali e punto zero hanno date/versioni diverse; conferme successive in prosa possono sembrare conflitti | Indice delle sostituzioni e matrice di evidenze con versione/ambiente; un vecchio riesame resta storico |
| Alta cloud | Autosuspend=0 mantiene compute pronto anche senza traffico; non è la stessa metrica di Fluid Provisioned Memory Vercel | Nuovo PG18 con suspend300; verificare i due consumi separatamente. Sottoscrizioni aperte e rinnovi possono tenere attivo il database |

Le 15 voci sono deduplicate per causa, non un conteggio delle righe di codice o delle decisioni. A08 e A09 richiedono una stessa migrazione ma descrivono rispettivamente consumo e completezza. I 87 ID sono il conteggio alla base analizzata: le conferme successive non vengono sommate come se fossero altrettanti compromessi. Il rinvio di privacy/esercizio D16/D31 resta un blocco dell'apertura reale, non un errore del pilota sandbox.

