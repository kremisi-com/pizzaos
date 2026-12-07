# Progetto interno

- Risolvere il collegamento sotto le precondizioni della sede e del tentativo. Persistire in una sola transazione importo, sede, titolarità, chiave d’idempotenza e lavoro durevole. Chiamare Stripe fuori dal lock. Una richiesta ripetuta riprende il tentativo riservato. L’addebito diretto usa il contesto Stripe del conto, senza trasferimento e con commissione applicativa pari a zero.
- Propagare l’ambito del conto per singolo tentativo attraverso creazione, lettura, annullamento e ripresa. Coprire ordine individuale, saldo host, quote, aggiunte e mancia, incluse quote o rimborsi già pendenti.
- Riutilizzare `IndividualStripeFields` con il conto del preventivo o del tentativo recuperato. Controllare corrispondenza tra tentativo e istanza Elements subito prima di chiamare Stripe.js. Il cambio di sede invalida i callback precedenti. Una risposta persa riprende dal servizio senza ripetere la creazione.
- Conservare il segreto di conferma in memoria per il tempo necessario. I log riportano solo identificativi ed esiti consentiti.

## Verifica

- Importi e destinazione corretti per tutte le varianti con addebito e 3DS.
- Un solo tentativo in presenza di richieste concorrenti o timeout.
- Chiusura della carta in caso di conto non utilizzabile e associazione corretta dei campi al cambio sede.
