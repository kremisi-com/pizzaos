# Disegno interno

Un layout App Router autenticato mantiene la sidebar e lo stato delle letture. I componenti raggruppano elenco, dettaglio e canoni. L'adapter HTTP esistente mantiene scope e segnali di cancellazione. Le letture precedenti vengono scartate, le mutazioni restano ancorate all'identità della risorsa e il refresh riconcilia l'esito. Checkout API calcola la prontezza con le stesse condizioni della pubblicazione e registra issuedAt nella proiezione esistente. Il recupero opera con un aggiornamento JSON condizionale.

Verifica: navigazione protetta, filtro Roma, tutte le cause di blocco, conflitto sotto transazione, assenza/recupero date e letture concorrenti.
