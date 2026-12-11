# Verifica dell'implementazione

- **Contratti locali.** Le prove HTTP coprono i permessi, le scritture concorrenti, il ciclo di vita dei tag, le richieste di pagamento, il catalogo riservato e la sospensione delle offerte. La prova PostgreSQL usa due pool e verifica persistenza, isolamento per sede e revisione privata.
- **Browser locale.** Il percorso Clienti → Marketing crea e assegna un tag, applica le liste, seleziona un segmento e conferma la campagna con provider simulato.
- **Rilascio.** Le prove usano il database locale e fixture dei provider. Il collaudo del pilota online resta separato.

[Suite HTTP](../../../services/checkout-api/src/customer-classification.http.contract.test.ts) · [Suite PostgreSQL](../../../services/checkout-api/src/customer-classification.postgres.contract.test.ts) · [Prova browser](../../../tests/e2e/customer-marketing.spec.ts).
