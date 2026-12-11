# Contratto analytics

- `GET /v1/pilot/stores/:id/analytics` conserva la risposta già pubblica.
- `GET /v1/pilot/stores/:id/analytics/overview` usa il periodo esistente e accetta scope store o brand e limite prodotti. Restituisce totali, prodotti, carico, forecast, copertura e proposte della sede corrente.
- `POST /v1/pilot/stores/:id/analytics/price-proposals` riceve prodotto e prezzo candidato in centesimi e restituisce una proposta verificabile. Il retry sullo stesso scenario restituisce la proposta corrispondente.
- `POST /v1/pilot/stores/:id/analytics/price-proposals/:proposalId/confirm` conferma esclusivamente una proposta della sede, in seguito a permesso corrente e precondizioni di listino. L'unità atomica è modifica menu e registrazione dell'esito. Il client può riconciliare leggendo overview.
- I tool MCP leggono le sole sezioni pubbliche, con intervallo e limite convalidati e scope store. Nessuna proposta né comando di applicazione viene restituito dai tool analytics.

Le interfacce consumabili sono esportate da `@pizzaos/domain` in `pilot-analytics.ts`. Un'assenza di pubblicazione è distinguibile da uno zero osservato.
