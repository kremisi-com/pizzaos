# Mance dopo la consegna

Il cliente lascia una mancia separata dall'ordine. Ogni sede incassa direttamente sul proprio conto Stripe Connect. Il gestore liquida il rider fuori da PizzaOS e registra l'operazione.

Il servizio Checkout possiede disponibilità, addebiti, ripartizione e liquidazioni. Il client operativo presenta il flusso nello storico. L'admin presenta il registro in Consegne. Si applica anche alle consegne precedenti, senza scadenza, e agli ordini di gruppo tramite l'organizzatore.

## Verifiche locali

Passano 109 test mirati su ripartizione, HTTP, migrazione, reset, permessi e firma Stripe, incluso il registro su due pool PostgreSQL 18. Passano i test di regressione ripetuti in serie su ordini cliente, tracking e scritture concorrenti, e i 24 test admin ripetuti sulla liquidazione e sulle schermate interessate dai timeout. Il percorso browser con risposta pagamento simulata conferma idoneità, ripartizione e recupero dopo il ricaricamento. Passano lint, typecheck, controllo architetturale e build di client, admin e servizio.

La prima esecuzione parallela delle suite estese ha segnalato timeout e un ruolo PostgreSQL di test mancante. Le verifiche mirate successive usano il ruolo locale richiesto. Resta il collaudo con conti Stripe Connect in sandbox, per cui servono le credenziali dell'ambiente e due conti collegati. L'attivazione delle sedi segue il [runbook](../../../services/checkout-api/pilot-operations.md#attivazione-delle-mance-stripe-connect).
