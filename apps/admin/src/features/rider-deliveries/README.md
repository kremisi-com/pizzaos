# Rider deliveries

Owns the mobile rider view for assignments, dispatch/completion, and delivery failure reports. The feature consumes `RiderDeliveryApi` from the public domain package; composition owns Auth.js login URLs, HTTP transport, and `/rider` routing.

Le consegne sono fornite dal servizio. La vista usa il [calcolo del percorso](../rider-path/README.md) per ordinare le tappe dal GPS del dispositivo, con origine dalla sede quando la posizione è indisponibile. Il GPS è richiesto solo per una lista con almeno due tappe pronte e calcolabili, quando cambiano i dati del percorso e con **Aggiorna**. I callback superati vengono ignorati.

Il servizio resta autorevole per assegnazioni e azioni. L'accesso rider non concede i permessi dell'operatore.

La composizione riceve revisioni push del rider e passa `refreshVersion`; la feature rilegge sessione e consegne senza polling. `onSessionChanged` permette di chiudere la sottoscrizione quando l’accesso viene revocato.
