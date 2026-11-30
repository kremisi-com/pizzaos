# Verifica locale — informazioni del locale

Il 30 novembre 2026 è stato verificato il percorso Profilo admin → salvataggio della sede → lettura pubblica → pagina client, nel fixture locale isolato, senza modificare dati online.

| Confine | Esito | Evidenza |
|---|---|---|
| Profilo → API | Riuscito | Il browser compila e salva tutti e sette i campi; il reload ritrova i valori |
| API → repository | Riuscito | Suite HTTP: permessi, revisione, roundtrip, omissione/vuoto, limiti e URL non validi rifiutati atomicamente |
| Repository → risposta pubblica | Riuscito | Indirizzo e informazioni presenti, orari derivati senza capacità/revisione; riavvio del servizio sullo stesso repository del test |
| Risposta → pagina | Riuscito | Nome, avviso, link, servizi, pagamenti e allergeni espandibili corrispondono alla configurazione |
| Menu → informazioni → menu | Riuscito | Browser autenticato e ospite; punto di domanda a sinistra del profilo; ritorno al menu |
| Mobile e desktop | Riuscito | Pagina a 390 px senza overflow orizzontale e schermata desktop; mappa Google caricata nell'anteprima mobile |

## Controlli dedicati

`pnpm exec vitest run apps/client/src/test/store-information.test.tsx apps/client/src/test/store-information-shell.test.tsx apps/admin/src/test/store-public-information.test.tsx apps/admin/src/test/profile-autosave.test.tsx services/checkout-api/src/store-public-information.test.ts services/checkout-api/src/store-address-http.test.ts --maxWorkers=2 --minWorkers=1`: **45/45 passati**.

`pnpm exec playwright test --config playwright.store-information.config.ts`: **1/1 passato**, percorso completo desktop e mobile. Le immagini locali sono in `.codex/evidence/store-information/desktop.png` e `mobile.png`.

Lint e typecheck di client, admin e servizio riusciti; build dei tre moduli riuscite con directory frontend isolata `.next-store-information-build`. Il controllo architetturale e i suoi quattro test sono passati. Il nome accessibile delle textarea è esplicito e resta stabile dopo la digitazione: corretto durante la verifica browser e validato dal typecheck admin e dal percorso E2E finale.

## Limiti delle verifiche generali

Le suite complete sono state eseguite sul checkout condiviso con modifiche concorrenti: client 367 passati/5 falliti, admin 253 passati/7 falliti, servizio 957 passati/2 falliti/45 saltati e due suite realtime non inizializzate. I fallimenti riguardavano anche carrello/checkout/calendario, logo, navigazione con modifiche non salvate e rimborso condiviso. L'aspettativa precedente che nascondeva l'indirizzo pubblico è stata aggiornata e la relativa suite ora passa nei 45 test dedicati. Questi risultati non attestano una regressione completa del monorepo; le altre modifiche sono rimaste fuori dal commit di questa richiesta.

Il primo avvio E2E era scaduto compilando la dashboard. Il controllo di disponibilità dell'admin usa ora la sessione API. Un tentativo con server di produzione su HTTP locale è stato rifiutato dalla protezione HTTPS esistente, conservata senza modifiche. Il collaudo finale riuscito usa il fixture di sviluppo. Un selettore iniziale del test che includeva anche il simbolo informativo è stato corretto per aprire semanticamente il riepilogo Allergeni.

Nessuna prova su dispositivi fisici o nuovo deploy online viene attestata. La persistenza reale PostgreSQL continua a essere quella dello snapshot esistente; questo incremento non richiede DDL e il test di riavvio usa il repository isolato.
