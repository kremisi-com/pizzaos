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
