# Delivery operations

Owns the admin rider and delivery overview, including order groups, rider availability, and the mock map. `DeliveryManager` renders the riders and orders supplied by the active store dataset.

Admin composition owns store switching and order state. The map is a static local treatment; this feature does not use live GPS or an external delivery provider.

Run `pnpm --filter @pizzaos/admin test` for delivery view coverage.

Nel pannello operativo **Consegne**, `TipLedgerPanel` usa il port `TipLedgerApi` della sede attiva per consultare le quote e registrare la liquidazione al rider. Dopo una risposta incerta rilegge la voce prima di confermare l'esito. [Flusso operativo](../../../../../.agents/product-definition/flows/operations-and-delivery.md#mance-e-liquidazioni).
