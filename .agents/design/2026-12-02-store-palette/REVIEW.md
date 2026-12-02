# Riesame palette client per sede

## Approvato e implementato

Due colori nel Profilo della sede, anteprima locale, ripristino PizzaOS e salvataggio revisionato. Validazione rigorosa lato servizio, omissione/null, proiezione pubblica e invalidazioni. Tema applicato a body SSR storefront e aggiornato dai cataloghi nel client; navbar e portali inclusi. Token separati per superfici, testo, hover e secondario; logo e stati semantici conservati.

## Verifiche locali

- Client: lint, typecheck, 429 test in 63 file e build isolata finale riusciti.
- Admin: lint, typecheck, build isolata e suite completa di 273 test riusciti. Test aggiuntivo successivo sul codice incompleto durante risposta di autosalvataggio riuscito nella suite dedicata (8 test).
- Brand/UI: typecheck e 24 test riusciti (9 specifici palette, inclusi bianco/giallo/nero e grigio #757575).
- Servizio: lint, typecheck e build riusciti. Suite completa: 1042 test riusciti, 59 saltati; quattro suite PostgreSQL/realtime non eseguite correttamente per assenza del database dedicato `pizzaos_individual_test`. Nessuna credenziale o database esterno riutilizzato. I 27 test HTTP/realtime dedicati alla palette sono riusciti.
- Architettura: confini e 4 test del controllo riusciti.
- Browser: 2 scenari palette riusciti (Profilo → salvataggio → reload → menu/dettaglio/Carrello/carrello → cambio sede → ripristino; palette bianca/gialla e contrasto effettivo). Screenshot verificati anche per layout dei controlli e conservati localmente in `.codex/evidence/store-client-palette/`.
- Browser regressione precedente: Carrello flottante con ordine di caricamento CSS invertito, mobile/desktop, ritorno e reload riuscito.

Le prime esecuzioni complete admin/servizio in parallelo alle build hanno avuto timeout; riesecuzione con due worker: admin completamente riuscito, servizio senza fallimenti di test ma con le quattro suite che richiedono il DB dedicato. I test sono stati scritti da un agente separato con requisiti/contratti e harness esistenti: non è stata raccolta evidenza red prima dell’implementazione concorrente.

## Revisione

Corretti tre rilievi: brightness sugli hover che poteva ridurre il contrasto, testo derivato dal primario su riempimenti secondari, codice incompleto cancellato dalla risposta canonica di un salvataggio precedente. Test e prove mirate coprono i casi. Nessun ulteriore rilievo materiale sull’isolamento tra sedi o sulle risposte asincrone.

## Limiti

Nessuna nuova prova online, su dispositivi fisici o sul database di collaudo. Gli scenari browser usano il servizio fixture isolato. Nessun DDL richiesto dalla configurazione nello snapshot JSONB esistente.
