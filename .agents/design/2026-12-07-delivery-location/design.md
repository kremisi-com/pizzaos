# Posizione del cliente nel checkout

Il campo indirizzo condiviso dal checkout operativo individuale e di gruppo accetta la posizione del dispositivo oltre alla ricerca testuale. Il servizio checkout traduce la posizione in un indirizzo completo usando Google Maps, già adottato per gli indirizzi di consegna. L'indirizzo risultante percorre lo stesso flusso di preventivo della selezione manuale. L'incremento è una lettura fino all'aggiornamento della normale bozza locale del checkout.

[Flusso proprietario](../../product-definition/flows/customer-ordering-and-payment.md#indirizzo-di-consegna)

## Verifica

Il 7 dicembre 2026 sono passati 756 test client, i contratti HTTP e provider mirati, la build delle due applicazioni coinvolte e le prove browser individuale e gruppo con posizione simulata. I browser hanno verificato l’indirizzo compilato e il costo di consegna nel preventivo.

Nella stessa data Geocoding API è stata abilitata nel progetto Google Cloud PizzaOS Pilota e aggiunta alle API consentite sulla chiave server già usata per Places. Il provider reale ha restituito un civico completo per coordinate di prova a Milano. Questa prova riguarda il provider e la sua configurazione.
