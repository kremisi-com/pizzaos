# Riesame del 10 dicembre 2026

**Implementato** · Il salvataggio del profilo MCP permette orari, capacità e zone. L’apertura del pilota richiede il database test e segue la verifica anonima a ordini sospesi. La verifica successiva controlla il catalogo ordinabile e le fasce. Le prove ordine riusano preventivo, checkout, Stripe test e transizioni canoniche per cliente, operatore e rider di prova.

**Verificato localmente** · Suite checkout-api completa, 1.998 test superati con Node 24 e PostgreSQL 18 locale. I 40 test MCP includono la consegna dal preventivo allo stato cliente finale su PostgreSQL 18 locale. Il provider è simulato. La prova del confine SDK Stripe esercita il rifiuto di intenti live ed estranei, la chiave di conferma e la rilettura. Passano typecheck, lint, build, controllo architettura e copertura MCP. Passano anche 19 test cliente di bozze e recupero e 3 test di documentazione.

**Evidenza online** · Questo incremento non ha eseguito operazioni su Bonaldo né prove online. Accesso interattivo, pagamento nel sandbox Stripe remoto, verifiche visive e notifiche sono evidenze separate. L’esecuzione remota dei tre scenari richiede le identità di prova del runtime.
