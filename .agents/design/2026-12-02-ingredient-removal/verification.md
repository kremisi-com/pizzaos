# Verifiche locali — 2 dicembre 2026

## Incremento

Eliminazione guidata ingredienti: requisiti approvati in chat, implementazione nel servizio checkout e nel Magazzino admin. Nessuna migrazione o modifica diretta ai dati del pilota; le prove usano fixture locali isolate.

## Esiti

- Suite dedicata finale: 24 test servizio e 14 test UI/integrazione form superati, compresa la successiva conferma sugli extra automatici. Test scritti da un agente separato sui requisiti e contratti pubblici.
- Browser: `pnpm exec playwright test --config playwright.ingredient-removal.config.ts`, 1 test superato. Conferma annullamento senza modifiche, scelte distinte nel pubblicato e nella bozza, quantità del sostituto già presente conservata, opzioni aggiornate, persistenza dopo ricaricamento e autosalvataggio successivo. Screenshot del modal ispezionato visivamente.
- Build admin e servizio superate; lint admin e servizio superati; typecheck admin superato; controllo architettura superato (4 test).
- Suite generale admin rieseguita con un solo worker: 300 test superati, nessun fallimento (report JSON locale `pizzaos-ingredient-admin-tests-final.json`).
- Typecheck servizio bloccato dall'errore preesistente `src/store-client-palette.test.ts:65`, TS2345 (`OrderingState` non assegnabile a `Readonly<Record<string, unknown>>`). Nessun errore segnalato nei file dell'incremento.
- Suite generale servizio: 1063 test superati e 59 saltati; 4 suite PostgreSQL falliscono il prerequisito del database dedicato `pizzaos_individual_test`, non configurato nella sessione. L'incremento non modifica lo schema e i test transazionali dedicati usano repository isolato.
- Prime esecuzioni admin sotto carico simultaneo hanno avuto timeout intermittenti; la suite concorrenza è stata rieseguita isolatamente con 3/3 test superati. Il primo avvio browser è scaduto nella compilazione; il collaudo riuscito avvia soltanto servizio e admin su porte 4174/4172, con directory Next isolata.

## Limiti

Queste prove non attestano un deploy o un collaudo online. Il runtime locale è Node 25.2.1, mentre il servizio dichiara Node 24.x; pnpm segnala la differenza, senza impedire build e prove della funzione.
