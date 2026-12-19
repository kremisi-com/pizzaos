# Carta nelle demo commerciali sandbox

## Requisiti e accettazione indipendente

Rischio critico per ordini, denaro e isolamento tra sedi. Un cliente autenticato di una demo commerciale sandbox può pagare con carta senza Connect, credenziali Stripe della sede o inserimento di dati carta. Il titolare può avviare il collaudo Stripe da Integrazioni. I collaudi Stripe espliciti in corso e le sedi ordinarie conservano il comportamento attuale.

- Un successo crea un solo ordine pagato, identificabile come simulato. Il personale può accettarlo, prepararlo e consegnarlo.
- Un rifiuto non produce un ordine da preparare e libera la capacità. Un nuovo tentativo è possibile. Annullare prima della conferma non impegna risorse.
- Annullando un ordine pagato nelle condizioni consentite, il rimborso simulato risulta una sola volta, anche dopo ricarica o ripetizione del comando.
- Nessun caso simulato crea addebiti, rimborsi esterni, email o push a clienti o rider. Nessun campo carta o segreto provider. Nessuna autorizzazione derivata da nome, URL, assenza di Connect o indicazioni del browser.
- Produzione, configurazione incerta, sede diversa e client obsoleto non possono ottenere un pagamento simulato. Cambiare modalità durante un checkout non può trasformarlo in un pagamento dell’altro tipo.

## Contratto e recupero

Checkout API possiede l’ordine. Il catalogo comunica la modalità al client. L’esito richiesto è ammesso solo per carta simulata e concorre all’identità della richiesta. Nessun valore nullo o arbitrario. Il server ricontrolla ambiente, sede, modalità e condizioni dell’ordine al momento della prenotazione. Ordine, esito, risorse e ricevuta idempotente per cliente e chiave devono essere atomici. Una modalità incompatibile richiede rilettura e nuova conferma. Un replay identico recupera l’ordine originale anche dopo cambio modalità. Un esito diverso a parità di chiave è un conflitto.

Con risposta incerta conservare il tentativo e riconciliare prima di ripetere. Risposte tardive non sostituiscono il carrello di un’altra sede. Le transizioni successive mantengono le autorizzazioni ordinarie e la natura del pagamento originale anche dopo il collegamento di Stripe. Il titolare usa il flusso Connect esistente con i suoi controlli. Nessun nuovo potere MCP.

## Verifica tecnica

Verificare il checkout persistente, il recupero, gli outbox email e push e la consegna con provider sentinella. Verificare anche la richiesta manipolata in produzione e la concorrenza con Connect. Conversione della sede, attivazione live e rilascio T024 restano fuori ambito.

## Estensione approvata ai gruppi

Stesso rischio critico e stessi vincoli server. Il partecipante autenticato può simulare solo la propria quota. Per pay-share sono obbligatori esito (simulation, paid o declined) e importo atteso in centesimi nella sola simulazione. Revisione, identità, importo e modalità sono verificati prima di prenotare. Rifiuto e annullamento non bloccano ingredienti. Successo congela le righe e riserva una sola volta nella transazione della quota. Stessa chiave e contenuto recuperano la ricevuta, esito diverso produce conflitto. Tra i clienti solo il finanziatore può rimborsare la propria quota prima dell’invio. Il titolare del gruppo può annullare tutto. Restano i permessi di rimborso dell’operatore previsti dal flusso di gruppo.

Il checkout del creatore applica simulation al solo saldo carta positivo. Per esempio 800 anticipati più 1100 di saldo con consegna producono un unico ordine da 1900. Al rifiuto si ripristinano gli anticipi e le loro riserve. A saldo zero non si chiede un secondo pagamento. Nessuna combinazione di anticipi Stripe e simulati. Il server ricontrolla la modalità anche dopo il congelamento. Il recupero conserva la richiesta originale. Rimborso parziale o totale usa le allocazioni originali e non modifica la comanda. Nessuna notifica o chiamata al provider per le simulazioni. Le funzioni che richiedono Stripe restano disabilitate sui pagamenti simulati.

## Risultati locali e revisione

La revisione indipendente e quella specialistica hanno verificato le correzioni sul recupero concorrente, sull’isolamento delle quote, sull’esito di rifiuto e sul rimborso a saldo zero. Nessun blocco residuo segnalato. La selezione della richiesta congela anche la chiave. Dopo un errore definitivo la chiave cambia. La prenotazione rilegge sotto blocco la chiave e recupera prima le ricevute già scritte. Un test PostgreSQL sospende una richiesta prima della prenotazione e cambia modalità durante il recupero.

Prove locali con Node 24 e PostgreSQL isolato. Superati 212 test mirati del servizio, 82 test del componente gruppo e 15 percorsi di pnpm e2e:pilot su porte locali dedicate. Il browser intercetta il checkout demo per simulare una risposta persa. La persistenza e l’isolamento del provider sono verificati separatamente sul servizio. Superati lint e TypeScript. Nessun collaudo con carte, attivazione di sedi, rilascio o verifica online attestato da queste prove.
