# T016 · Diritti del cliente

## Requisiti e accettazione indipendente

Rischio critico per identità, cancellazione e diritti economici. PizzaOS centralizza le richieste anche su istruzioni della sede. Il cliente autenticato vede ed esporta solo i propri dati, rettifica tramite profilo e chiede la cancellazione di una sede oppure dell'account. Può chiedere assistenza a privacy@pizzaos.app e sottoporre un caso complesso al SuperAdmin. Nessun aggiornamento dei PDF, invio o attivazione.

- Due clienti e due sedi. Un ospite, un operatore ordinario e una sessione cambiata non accedono alla coda o ai dati altrui. Nessun segreto, dettaglio di altri partecipanti o credenziale nel file.
- La conferma assente, negativa o incoerente con l'ambito non ha effetti. La richiesta per A conserva B, l'account e gli altri clienti. Una cancellazione globale ordinaria elimina anche sessioni e autorizzazioni.
- Decadono i punti e i coupon promozionali inutilizzati. Una prenotazione aperta, un anticipo, gli utilizzi e il periodo già pagati della card esistente restano utilizzabili. La disdetta non anticipa la scadenza. La perdita di risposta non duplica disdette o pratiche.
- I vincoli e le contestazioni impediscono distruzione delle prove. Dopo la cessazione dei vincoli il ciclo di retention completa la richiesta senza browser. Una simulazione non scrive.

## Contratto

Checkout API possiede GET e POST /v1/pilot/customer-privacy. Identità dalla sessione, expectedCustomerId come precondizione, storeId stringa per sede o null esplicito per account. RequestId univoco. La cancellazione richiede conferma esplicita di ambito e decadenza. Nessun campo implicito. GET restituisce proiezioni personali e stato delle richieste. SuperAdmin legge le eccezioni e chiude le richieste di assistenza con ID e stato atteso, senza poter superare un vincolo. Un errore incerto richiede rilettura prima del retry della stessa intenzione. Cambio sede o smontaggio scartano le risposte tardive. La rettifica mantiene le precondizioni del profilo.

## Disegno interno

La transazione blocca il controllo canonico e l'identità, registra richiesta, sospensione rinnovo e lavoro durevole insieme. Un fallimento di ammissione annulla tutto. Il provider è riconciliato dal job proprietario. La cancellazione fisica usa i privilegi e i lock della retention, separati dal runtime. La manutenzione verifica nuovamente sede, account, ruoli e dipendenze. Mantiene i documenti economici finché necessari. Il dato personale aggregato è proiettato per campi ammessi. Fixture sintetiche PostgreSQL locale e provider simulati. La coda non invia messaggi.
