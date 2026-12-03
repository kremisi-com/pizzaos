# Verifica del 3 dicembre 2026

## Implementazione e dati

Mozzarella senza lattosio abilitata dal Magazzino a 130 centesimi; gruppo Varianti rimosso dalle quindici pizze con modifica bozza/pubblicazione nel pannello admin. Prezzi base, nomi, ricette standard e altre bozze conservati. Dose/scorta sconosciute restano null. Evidenza online separata: [riscontro commerciale](../../../services/checkout-api/data/menu-extras-2026-12-03.md).

Imposta ordine extra usa drag/drop, controlli tastiera e autosalvataggio revisionato. Campo opzionale extra.order nella configurazione, confronto condiviso e proiezioni correnti Pizza/Panino. Identità lunghe indipendenti dalla posizione. Nessun aggiornamento SQL richiesto. Riesame React e ownership completato.

## Verifiche locali

- Test indipendenti scritti da agente separato con requisiti e contratti pubblici: 5 UI, 3 dominio, 9 servizio/HTTP. I primi test HTTP hanno rilevato coercizione di null/stringhe/booleani, corretta con validazione pre-schema.
- Admin: lint, typecheck e build isolata riusciti; suite completa con due worker: 61 file / 310 test passati. Prima esecuzione a concorrenza elevata: due timeout poi risolti nella riesecuzione limitata.
- Dominio: typecheck riuscito; suite completa iniziale 155 test passati, successiva regressione ID lunghi inclusa nei test mirati.
- Servizio: typecheck, lint e build riusciti. Test mirati extra-order, pizza-catalog, product-types e dosi opzionali: 5 file / 88 test passati, incluso il dominio. Suite completa sul checkout condiviso: 1220 passati, 53 falliti, 114 saltati; fallimenti nelle suite PostgreSQL del lavoro di persistenza con timeout/autenticazione PostgreSQL. Queste modifiche concorrenti non fanno parte del commit.
- Client: suite completa con due worker: 506 passati, 1 fallito nel test coupon operativo (aspettativa ultima quote con PIZZA10, ricevuta quote iniziale senza coupon). Riproducibile anche isolatamente; nessun codice del checkout/coupon modificato in questo incremento. Gli altri timeout della prima esecuzione non ricompaiono.
- Playwright inventory-extras: 3/3 passati. Drag reale, filtro indipendente, autosalvataggio HTTP, ricaricamento, focus e ordinamento nella scheda cliente senza variazione revisione menu; selezione mozzarella a 130 centesimi verificata. Screenshot ispezionato in test-results/inventory-extras/extra-order-dialog.png.
- architecture:check riuscito; diff e staging rivisti per includere soltanto questa richiesta.

## Evidenza online

Contenuto mozzarella verificato nel client pubblico, senza inviare ordini o pagamenti. La verifica locale del nuovo pulsante non costituisce prova del suo deploy online; pubblicazione applicativa e riscontro online vanno registrati solo dopo l’effettivo rilascio.
