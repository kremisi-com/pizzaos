# Conversione demo commerciale · rischio critico

## Estensione F26 · ingresso diretto

In produzione sia la prova senza carta sia Grow assistito dopo conferma del
pagamento generano una sede di produzione, anche se il titolare ha una demo.
Nessun cambio di ambiente alla fine della prova, alla prima fattura o alla
pubblicazione. Le iscrizioni tecniche sul pilota restano di test. Non aggiungere
un nuovo percorso di pagamento. Se registrazione e trasferimento competono per
lo stesso indirizzo, deve risultare al massimo una sede di produzione. Rileggere
dopo conflitto. Con titolare già registrato conservare anche la scadenza iniziale
della prova. Dopo la promozione la demo resta selezionabile e modificabile senza
propagazione di modifiche alla sede di produzione, e viceversa.

## Requisiti e accettazione indipendente

SuperAdmin vede ambienti e stati distinti. Solo sandbox commerciale verso produzione.
Pilota, prova T024 assente o revocata, sessione ordinaria, account non verificato,
indirizzo ambiguo, titolare diverso o revisione superata impediscono la scrittura.
L'anteprima non scrive. Conferma manuale della titolarità registrata con operatore,
account verificato, sede e indirizzo normalizzato. Se registrata autonomamente si
collega soltanto, senza modificare dati, accessi o prova. Nuova sede sospesa,
indirizzo da riconfermare. Selezioni di Duplica sede, promozioni pubblicate
verificate esplicitamente. Esclusi storico, scorte, accessi, clienti, credenziali,
pagamenti e fatture. Nessuna mutazione della demo o conversione inversa.

## Contratto

checkout-api possiede POST /v1/pilot/restaurant-onboarding/platform/demos/:id/transfer.
preview lega operatore, demo, contenuto e media revisionati, scelta completa,
account verificato e destinazione. apply riconferma la revisione e la verifica manuale.
status è riservato allo stesso operatore e richiesta. Nessun campo implicito o nullo.
Stessa richiesta e contenuto restituiscono la ricevuta, riuso diverso in conflitto.
La transazione di produzione deve serializzare per demo, richiesta e trialLocation
con lo stesso lock trial: della registrazione e riservare la posizione anche per
una nuova sede. Rilegge prove, registrazioni e revisioni, persiste atomicamente
sede, media rimappati, riserva, verifica e ricevuta oppure solo verifica e collegamento
con ricevuta. Errori o media mancanti annullano tutto. Rilettura dopo risposta persa,
retry identico solo se assente. Cambio contesto isola bozza e risposte tardive.

## Progetto interno

Riutilizzare il proiettore di Duplica sede. L'adattatore fidato fornisce solo
dati commerciali autorizzati e revisionati. Nessun accesso diretto fra database.
T024 non verificato, nessuna variabile abilita il percorso.
Verificare con transazioni isolate, race con registrazione e due richieste distinte,
revoche, fault injection e UI. Nessun rilascio commerciale.

## Adattatore disconnesso · accettazione critica

Due archivi isolati con ID coincidenti. Un operatore privo di uno dei due
permessi non legge la demo. Attestazioni scadute, ripetute su un'altra richiesta,
di un ambiente diverso o alterate anche in un byte devono fallire. Una foto di
un'altra sede con lo stesso ID non sostituisce una foto mancante. Una modifica
di contenuto, titolare, indirizzo, permessi, prove o media tra anteprima e
conferma annulla il salvataggio. Verificare anche la revoca durante la scrittura.
Una ricevuta persa si recupera in produzione senza dipendere dalla disponibilità
del canale. Provare collisioni su richiesta e demo, rollback dopo l'installazione,
writer sospeso e collegamento che non cambia dati o scadenze.

### Contratto server

Il contratto HTTP resta invariato. Checkout API riceve dal server di ciascun
ambiente la prova T024 della stessa versione, chiavi Ed25519 distinte, identità
SuperAdmin e associazioni commerciali autorizzate. Nessuna deduzione da un
contatto pubblico. La produzione vincola ID e indirizzo email verificati e
anagrafica locale. La sandbox verifica autonomamente il SuperAdmin e la propria
associazione del titolare alla demo. Nessuna sessione inoltrata. Richieste
e risposte firmate e vincolate a una sfida effimera su trasporto privato.
La firma autentica il contenuto, la riservatezza richiede TLS. Nessun endpoint
o collegamento al runtime in questa fase.

Anteprima senza scritture. Conferma sotto lock di demo, UUID, identità e
indirizzo. Per una nuova sede si riserva la registrazione senza avviare prova,
pagamento o pubblicazione. Si installano solo contenuti scelti e immagini
con nuovi ID, concedendo accesso al solo titolare locale. L'eventuale conflitto
di registrazione non si risolve sostituendo un'altra sede. Il collegamento
scrive soltanto la ricevuta. Status e ripetizione identica usano il registro
locale con controllo operatore e titolare. Nessun retry con revisione aggiornata
implicitamente. La demo resta indipendente dopo l'ultima attestazione.

### Implementazione prevista

Usare la proiezione di Duplica sede, il writer a entità e il deposito immagini
nella stessa transazione della ricevuta append-only. Verificare la versione
della sorgente con una nuova sfida prima della conferma. Nessuna transazione
distribuita, replica, accesso incrociato ai database o chiamata a provider.
