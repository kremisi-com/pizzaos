# Verifiche del Cliente del mese

L'assegnazione mensile, il recapito e l'uso del premio passano per i contratti operativi del servizio. Il pannello gestisce configurazione ed esiti e il profilo apre la promozione con il configuratore esistente.

- I contratti HTTP e PostgreSQL verificano configurazione, calendario locale, vittorie consecutive, spareggi, rimborsi, assegnazione concorrente e recupero dopo interruzioni. [HTTP](../../../services/checkout-api/src/customer-of-month.http.contract.test.ts) · [PostgreSQL](../../../services/checkout-api/src/customer-of-month.postgres.contract.test.ts)
- Le prove sulle offerte verificano riservatezza, uso singolo anche con due connessioni, recupero dell'attivazione, annullamento di gruppo e accesso dal sottodominio della sede. [Offerte riservate](../../../services/checkout-api/src/customer-of-month-offers.contract.test.ts) · [Concorrenza](../../../services/checkout-api/src/store-promotions.postgres.contract.test.ts) · [Sottodomini](../../../services/checkout-api/src/store-subdomains.test.ts)
- I contratti delle app coprono autosalvataggio e profilo. Le build di Admin e Client sono state verificate localmente in copie isolate. [Admin](../../../apps/admin/src/test/customer-of-month.contract.test.tsx) · [Profilo](../../../apps/client/src/test/customer-profile-complete.contract.test.tsx)
- Playwright verifica pubblicazione del modello riservato, configurazione, accesso dal profilo, rifiuto a un altro account, acquisto e rifiuto del secondo utilizzo. La fixture assegna il premio tramite il servizio offerte. Classifica e recapito sono esercitati dalle prove del servizio. [Percorso browser](../../../tests/e2e/store-promotions.spec.ts)

Le esecuzioni mirate hanno superato 30 test di contratto del servizio e 21 test su PostgreSQL 18. Sono passati build, typecheck e lint del servizio, controllo architetturale e copertura MCP. Alcuni test esistenti sono scaduti durante la suite completa del servizio. Il riesame isolato degli scenari coinvolti di aggiunta ordini, mance e OAuth ha superato 13 test.

Le prove locali usano provider simulati. Il collaudo del Workflow cloud e il recapito reale via email o push richiedono evidenze online distinte.
