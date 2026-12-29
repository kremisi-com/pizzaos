# Delega degli incarichi del pilota

## Requisiti e accettazione indipendente

Rischio critico per il consenso, gli avvii concorrenti e la pubblicazione.
Andrea ha approvato tre etichette, il filtro Delegabili ora e la coda esistente.
Nelle due viste il lettore vede nella riga chiusa chi può svolgere il lavoro
e i prerequisiti mancanti. La cronologia resta consultabile in sola lettura.

- T004 richiede credenziali, numeri e budget. Nessuna autorizzazione, anche
  con una richiesta HTTP costruita a mano. Un incarico sconosciuto o modificato
  richiede verifica umana. Un testo importato non può concedere permessi.
- T005 è mista. Dopo T002, T003 e T004 il consenso copre soltanto la verifica
  locale di scadenze e attese tra richieste. Ricezione e prova sul dispositivo
  restano umane. Il publisher riceve il solo criterio locale. Un avvio di
  sviluppo, la verifica di una PR e il rilascio sono vietati per questa parte.
  La conferma della verifica locale non chiude il foglio e non sblocca T007.
- T032 è delegabile. T013 e T014 devono risultare concluse, incluse le loro
  dipendenze. Con i prerequisiti soddisfatti le due viste inviano lo stesso
  comando. Una seconda richiesta concorrente non genera una seconda esecuzione.
- Una variazione del criterio, della parte delegata o della sede del consenso
  rende inutilizzabile il precedente. La perdita della risposta richiede una
  rilettura. Il cambio di account e il report storico non espongono comandi.

## Contratto

Checkout API calcola il perimetro nell'unica transazione esistente del pilota.
Il lettore SuperAdmin vede l'incarico integrale e la classificazione nella
risposta di /platform/agents/execution. La classificazione è in sola lettura.
Il comando authorize conserva operazione, revisione, ID e impronta obbligatori.
Il server rifiuta l'autorizzazione di attività umane, in attesa o già concluse.
Una delega esistente resta revocabile. L'avvio verifica nuovamente tutti i
vincoli. Gli incarichi del foglio conservano le proprie dipendenze e lo stato
originale. Una parte completata è registrata solo nella cronologia di esecuzione.
Il publisher privato agents_execution vede il contenuto delegato per le miste.
Nessuna variazione al foglio, ai ruoli, ai limiti o alle regole delle proposte.

## Implementazione e verifiche

Un catalogo tecnico nel servizio collega l'incarico verificato al perimetro
ammesso. L'impronta del consenso comprende dati del foglio e perimetro.
I due punti di accesso condividono stato, comandi e riconciliazione.
Testare il rifiuto lato servizio, la proiezione MCP, le dipendenze, la ricezione
tardiva, la navigazione e la consultazione delle attività da desktop e mobile.

## Estensione alle decisioni del pilota

Rischio critico per l'autorizzazione. Solo il SuperAdmin designato può
concedere o revocare la parte locale di ciascuna T016, T017, T052 e T055.
L'importazione non concede privilegi. Il servizio riconosce le decisioni
approvate per ID, titolo, criterio, priorità e dipendenze. Una variazione
non approvata esclude la delega e invalida anche una richiesta già accodata.
Due consensi sulla stessa revisione producono al massimo un'autorizzazione.
Il publisher non può concederla, avviare sviluppo o dichiarare un rilascio.

La verifica documentale T016 distingue gli accordi reali dalla presenza
dei testi. La valutazione T017 confronta perdita di 15 minuti e ripristino
entro due ore con prove locali e riconciliazione dei pagamenti. T052 usa
le quote approvate e separa stime e prezzi. T055 prepara la procedura
manuale senza emettere fatture. Vietati invii, dati personali, produzione,
costi e operazioni fiscali. L'esito parziale non chiude richieste umane,
non soddisfa altre dipendenze e non costituisce una prova in produzione.

Per la sincronizzazione il publisher locale proietta solo le sei colonne
autorizzate, senza trasferire i due recapiti funzionali della riga T078.
Altri recapiti restano vietati. Verificare che un cambio concorrente di
versione interrompa il trasferimento e che una risposta persa sia
riconciliata senza ripetere la scrittura. Il servizio conserva la transazione
unica, le assegnazioni esistenti, la revisione e le ricevute. Nessun campo
di consenso proviene dal foglio.

Andrea ha confermato la parte umana di T017, T052 e T055. La colonna G
conserva il criterio originario e la sintesi approvata. F rimane storico.
Per queste tre verifiche preparatorie indipendenti i prerequisiti della
chiusura restano nella task del rapporto e devono essere presenti, ma
possono essere aperti. Il servizio non trasferisce tale eccezione ad altre
attività. T016 continua ad attendere T001 e la prova umana della sede.
Le viste non devono richiedere nuovamente la conferma già resa.

Contratto di lettura. Solo il servizio può indicare preparationOnly per
la parte mista con conferma umana ricevuta e preparazione indipendente.
waiting riguarda l'avvio di quella parte. Il publisher riceve la verifica
locale senza prerequisiti di chiusura. La verifica ricorsiva di ogni
dipendente usa sempre le dipendenze integrali della roadmap, anche dopo
inspect. Una modifica dello stato, delle decisioni o della delega revoca
la validità del consenso. Nessun comando nuovo o trasferimento di diritti.
