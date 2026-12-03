# Verifica del punto zero test

## Approvato ed eseguito

Andrea ha richiesto il punto zero del solo test online, conservando La Pizza Speciale con configurazione, menu, immagini e accessi staff; eliminazione di Napo Pizza, nessuna nuova copia di recupero, nessun intervento sui provider esterni. Produzione, locale, demo e altri branch esclusi.

Applicazione riuscita il 3 dicembre 2026 alle 18:01:38 UTC (19:01 italiane) sul progetto Neon `calm-glitter-31577798`, branch `br-rough-butterfly-bgla1pdz`, database `pizzaos_test`. Transazione di circa quattro secondi compreso avvio comando; nessun job pending/running all'ingresso. Impronta di anteprima coincidente e confronto completo di configurazione, identità/OAuth e immagini riuscito prima del commit. Modalità finale entities con scritture aperte; schema/privilegi invariati. [Report aggregati SQL/HTTP](reset/online-evidence.json).

Ordini 22→0, gruppi 11→0, account 3→2, sessioni 8→0, token accesso 1→0, email storiche 64→0, push storiche 9→0, job registrati 46→0 e dispatch 96→0. Conservate 46 immagini, 122 ingredienti, una bozza menu, un programma promozionale, due membership e un rider della sola sede `verifica-online`. Eliminati anche riserve, benefici cliente, statistiche, receipt e contenuto storico della fonte congelata/manifest.

## Verifiche locali

- PostgreSQL indipendente: 11/11 casi passati, nessuno skip; include errore tardivo con rollback integrale, concorrenza, inventario schema sconosciuto, impronta, conservazione e accessi staff/realtime.
- Suite completa checkout-api: 99 file, 1511 test passati, nessuno skip.
- Client: 73 file, 546 test passati. Confini architetturali e relativi quattro test passati.
- Typecheck, build Nitro e lint dei quattro nuovi file TypeScript passati usando Node 24.
- Revisione statica indipendente della procedura: nessun problema concreto di sicurezza dati rilevato.

Le prime prove hanno rilevato e corretto il confronto dell'inventario come array JSON e l'ordinamento non garantito di UNION ALL. Il primo avvio della suite completa usava credenziali locali incomplete; la configurazione è stata corretta. Un successivo caso test sui grant è stato allineato al contratto pubblico; i risultati sopra sono quelli finali.

## Verifiche online e limiti

Catalogo pubblico HTTP 200 con 51 prodotti; immagine pubblica HTTP 200 con byte uguali al dato PostgreSQL. Il sottodominio Napo Pizza restituisce 404 per ordering-site. Entrambi gli account staff accedono via sessioni tecniche Auth.js temporanee al proxy admin: sessione e storico HTTP 200, zero ordini; un superadmin e un operatore riconosciuti. Sessioni tecniche eliminate in finally, conteggi finali sessioni/ordini/gruppi/job tutti zero. Lettura indipendente Neon conferma solo namespace di configurazione rimasti e produzione ancora senza tabelle applicative.

Non è stata eseguita una nuova autenticazione Google/magic link reale, né un nuovo checkout. Nessun messaggio inviato, nessun rimborso richiesto e nessuna nuova copia di backup. Registrazioni dei provider esterni, log, altri branch e backup preesistenti non sono cancellati. Eventi provider tardivi e attività degli utenti dopo la riapertura possono creare nuovi dati tecnici; i vecchi riferimenti economici sono rimossi. Non si tratta di una nuova attestazione di deploy frontend/backend.
