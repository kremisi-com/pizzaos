# T016 · Accesso e nuovi ordini

Rischio critico per identità, pagamento, sedi e concorrenza. Decisioni 24–26.

## Requisiti e accettazione indipendente

- Dopo Google o link email, anche attraverso l’assistente, completare la registrazione cliente sulla sola identità verificata. Due scelte inizialmente vuote per termini e presa visione privacy PizzaOS, autonome dalla maggiore età, senza marketing. Login, callback su altro dispositivo, OAuth e conferma ordine da soli non generano prove.
- In checkout singolo e gruppo il documento della sede verificata si apre prima dell’invio senza spunta. Sede sconosciuta o omonima e cambi di sede non ereditano PDF. Stesso vincolo per il preventivo dell’assistente.
- Senza prove o dopo variazione sostanziale anche tra preventivo e conferma, il server impedisce il nuovo ordine, anche gratuito, di gruppo o via assistente e la nuova quota. Non deve addebitare né riservare. Dopo conferma del cliente riprovare esplicitamente. Una modifica editoriale non richiede rinnovo.
- Restano disponibili accesso, storico, ordini aperti, recupero dopo risposta persa, profilo e privacy. Nessuna delega a MCP per accettare. Le autorizzazioni e conferme di acquisto esistenti restano necessarie. Esclusi testi dei documenti, demo isolata e ordini operatore.

## Contratto

Il servizio checkout espone in GET /v1/pilot/session lo stato documenti del cliente autenticato. PUT /v1/pilot/customer-documents richiede origine cliente, sessione, account atteso, entrambe le versioni osservate e true esplicito per ciascun atto mancante. Omissione conserva solo una prova già valida. Null, valori coercibili e campi estranei sono invalidi. Account o versione cambiati non producono scritture. Risposta con stato confermato. Nessuna modifica di altre risorse.

Un unico inserimento atomico aggiunge le evidenze mancanti per account, atto e versione con tempo server. La prima prova prevale anche con retry simultanei. Dopo risposta incerta rileggere prima di riprovare, mantenere le scelte sulla stessa versione e identità, ignorare risposte tardive e non trasferire spunte tra versioni o account. Non inviare automaticamente un ordine.

## Disegno interno

Le versioni sostanziali sono costanti del rilascio, indipendenti per documento. La prima sessione cliente distingue la registrazione dalle identità pregresse. I dati sono append-only per il ruolo runtime e seguono la cancellazione dell’account. Una prova valida per la versione del servizio è monotona. Verificarla dopo il lookup idempotente e prima delle nuove prenotazioni nel checkout canonico, anche per MCP. Verificare anche la quota prima di creare il pagamento. Nessuna lettura del browser autorizza una scrittura economica. Collegare i documenti solo tramite identificativi già verificati.

Prove mirate del contratto HTTP, rifiuto e replay nei servizi, UI login e checkout, contratti MCP, controllo schema e architettura. Il coordinatore possiede integrazione e prova globale del pilota.
