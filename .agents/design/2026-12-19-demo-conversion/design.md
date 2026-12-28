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
T024 non verificato, adattatore reale assente, nessuna variabile abilita il percorso.
Verificare con transazioni isolate, race con registrazione e due richieste distinte,
revoche, fault injection e UI. Nessun rilascio commerciale.
