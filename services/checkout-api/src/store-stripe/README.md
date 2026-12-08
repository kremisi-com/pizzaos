# Collegamento Stripe della sede

Il servizio è autorevole per l’associazione tra sede e conto Stripe Connect. Il team PizzaOS abilita il collegamento da **Integrazioni → Stripe**. Il gestore della sede apre la pagina ospitata per completare i dati e i termini. Il conto idoneo può incassare ordini e mance tramite addebiti diretti.

- `GET /v1/pilot/stores/:storeId/stripe` legge lo stato locale per operatori autorizzati.
- `PATCH /v1/pilot/stores/:storeId/stripe` abilita o sospende con la revisione attesa. Accesso riservato al team PizzaOS.
- `POST /v1/pilot/stores/:storeId/stripe/onboarding` apre Stripe per il conto della sede. La scadenza del link genera un nuovo link per lo stesso conto.
- `POST /v1/pilot/stores/:storeId/stripe/reconcile` rilegge Stripe al ritorno e quando l’operatore aggiorna lo stato. Il webhook `account.updated` usa lo stesso controllo.
- `POST /v1/pilot/stores/:storeId/stripe/adopt` verifica il conto già configurato dalla mappa di importazione. Il team conferma l’identificativo della sede prima della scrittura. Il rimborso di un tentativo preesistente continua a usare il conto che l’ha incassato.

La creazione conserva una chiave d’idempotenza prima di chiamare Stripe. Al termine della finestra di retry, i tentativi con esito incerto cercano il riferimento originale tra i conti connessi. I pagamenti richiedono un conto diverso da quello della piattaforma, collegato nello stesso ambiente, abilitato, con carta e accrediti disponibili, Dashboard completa e commissioni Stripe a carico dell’esercente. L’assenza del webhook Connect rende indisponibili i nuovi collegamenti.

[Contratto e piano](../../../../.agents/design/2026-12-08-stripe-connect-per-sede/conti-sede/CONTRACT_DESIGN.md) · [Prove PostgreSQL](service.postgres.test.ts)
