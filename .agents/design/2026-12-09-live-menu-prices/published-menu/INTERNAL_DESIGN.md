# Modifiche sul pubblicato

L'editor operativo inizializza il controller di autosalvataggio con il menu selezionato. L'adapter calcola le differenze tra sorgenti modificabili e invia campi con valori precedenti attesi. I prodotti derivati dalle pizze e le opzioni generate dei panini vengono ricostruiti a partire dal catalogo sorgente e dal Magazzino. Gli elementi delle liste dotati di ID si modificano per identità stabile. L'ordine ha una precondizione propria quando cambia. L'adapter usa la stessa rappresentazione nel rebase e nella rilettura di un esito incerto.

Il servizio materializza le risorse della sede, del workspace e delle promozioni. Acquisisce il lock esclusivo su sede e workspace e il lock condiviso sulle promozioni prima di verificare permessi e precondizioni. Applica la mutazione a una copia, rimaterializza le sorgenti, verifica disponibilità commerciale delle promozioni, riferimenti foto e invarianti della pubblicazione, quindi salva catalogo e revisione. Il comando esistente di pubblicazione delle bozze usa le stesse validazioni e il proprio flusso di conferma. La scrittura MCP ha un'eccezione dedicata al solo aggiornamento del menu già attivo, con i permessi di sede del pannello.

- [x] Stesso ID del menu, bozze accessibili e campi pubblici aggiornati al salvataggio.
- [x] Validazione atomica di permessi, dati, riferimenti e promozioni.
- [x] Aggiornamenti indipendenti, rilettura dopo esito incerto e protezione degli editor con modifiche locali.
- [x] Stessa operazione per Admin e Dot, con registro e prova tramite client MCP.
