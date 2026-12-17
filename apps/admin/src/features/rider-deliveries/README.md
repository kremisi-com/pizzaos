# Rider deliveries

Owns the mobile rider view for assignments, dispatch/completion, and delivery failure reports. The feature consumes `RiderDeliveryApi` from the public domain package; composition owns Auth.js login URLs, HTTP transport, and `/rider` routing.

Le consegne sono fornite dal servizio con le fasce promesse disponibili. La vista usa il [calcolo del percorso](../rider-path/README.md) per suggerire l'ordine delle tappe pronte con priorità alla puntualità, partendo dal GPS del dispositivo o dalle sedi. Il GPS è richiesto solo per una lista con almeno due tappe pronte e calcolabili, quando cambiano i dati del percorso e con **Aggiorna**. I callback superati vengono ignorati.

Il servizio resta autorevole per assegnazioni e azioni. L'accesso rider non concede i permessi dell'operatore.

La condivisione al cliente usa il port `RiderTrackingApi`. Alla partenza confermata il rider può condividere la prima tappa dopo aver scelto il mezzo e con il permesso del browser. Un'altra partenza conserva la selezione corrente. Il rider può cambiare tappa, fermare la condivisione o riprenderla dopo un errore o un reload. La pagina pubblica soltanto l'ultimo campione disponibile mentre è visibile e connessa. [Flusso operativo](../../../../../.agents/product-definition/flows/operations-and-delivery.md#condivisione-della-posizione)

La composizione riceve revisioni push del rider e passa `refreshVersion`; la feature rilegge sessione e consegne senza polling. `onSessionChanged` permette di chiudere la sottoscrizione quando l’accesso viene revocato.

La webapp conferma il carico per sede, consente di escludere tappe e gestisce disponibilità e rientro. Le notifiche usano il service worker rider-push.js e il canale rider esistente.
