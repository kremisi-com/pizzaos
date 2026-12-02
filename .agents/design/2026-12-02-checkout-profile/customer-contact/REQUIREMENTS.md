# Requisiti

- Account autenticato legge e salva il proprio telefono; ospite riceve 401. Nessun identificativo cliente dal payload può cambiare il proprietario.
- Il telefono è una stringa non vuota dopo trim, massimo 100 caratteri, coerente col checkout esistente. Payload diversi da `{phone: string}` ricevono 400 senza salvataggio.
- Primo accesso senza contatto salvato: telefono dell'ordine più recente dell'account, oppure stringa vuota senza ordini. Un contatto salvato prevale sullo storico.
- Persistenza PostgreSQL dedicata per account; nuovi processi/browser leggono lo stesso dato, account diversi restano isolati.
- Checkout individuale e host gruppo precompilano dal profilo. Una lettura tardiva non sovrascrive una modifica manuale. Un nuovo account non eredita il numero del precedente.
- Prima dell'invio di un nuovo ordine il checkout salva il telefono nell'account. Fallimento salvataggio: messaggio recuperabile, nessun invio pagamento/ordine. Il recupero di tentativi esistenti conserva il contratto originale.
- Il profilo permette lettura/modifica/salvataggio con esito o errore visibile, senza cambiare i contatti di ordini esistenti.
- Checkout vuoto: avviso associato al campo già prima della verifica del totale e nel dock; conferma bloccata fino a compilazione.
