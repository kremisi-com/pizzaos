# Correzione separata layout Box

Andrea autorizza il 3 dicembre 2026 la correzione separata dal lavoro sui salvataggi, con commit, push e verifica online.

## Difetto e correzione

Riprodotto il test preesistente: a 400×700 px note bottom629.125, pannello top620; sovrapposizione di 9.125 px. Il pannello fixed era dentro il contenuto scorrevole e non ne riduceva il viewport. Il test esistente inoltre scorreva il dialog esterno, invece dell’area interna che possiede lo scroll.

La Box ora dispone area scorrevole e pannello in due righe grid: minmax(0,1fr) per il contenuto, auto per i comandi. Il pannello è fuori dallo scroller e rimane al fondo con altezza effettiva e safe area; rimosso soltanto il padding di compensazione del contenuto Box. Stili locali alla feature/componente, nessun cambio dei dialog di altri prodotti, delle etichette o dei dati.

La regressione individua lo scroller effettivo e mantiene il controllo sulle note. Aggiunge l’invariante geometrica scroller bottom ≤ pannello top e verifica che il pannello non si muova scorrendo. Prima della correzione fallisce anche questa invariante (700 > 620), quindi il cambio del target di scroll non nasconde il difetto.

## Verifiche locali

Client: 546 test riusciti, zero skip, 73 file; lint, typecheck e build riusciti. Browser layout: 320×568, 400×700, 1280×800 riusciti; scorrimento di 12 alternative riuscito. Screenshot a 320 e 1280 px ispezionati: note interamente sopra il pannello e CTA visibile. Il test completo composizione/preventivo ha raggiunto il carrello ma ha avuto un timeout di navigazione checkout durante build/test paralleli; riesecuzione isolata riuscita (1/1), senza cambiare timeout o asserzioni. Totale tre casi browser pertinenti riusciti fra esecuzione e riesecuzione; il primo comando resta registrato come fallito.

## Rilascio e online

Nessuna migrazione di schema o dati: modifica di presentazione del solo client. Commit separato `fbfda0fc42003845b2f6e5824a3ebd1be150352b` verificato su origin/main e sul remoto del branch. Rebase su f5e75ac senza conflitti; nessun cambiamento ai sorgenti client/package/browser della base già verificata. Deploy client `dpl_5F1yyMbDTT12UHv78Nh6bZToRAWp` Ready sulla stessa SHA, alias client.pizzaos.app corrispondente. [Deploy](online-deployment.json). Nessun aggiornamento del menu online necessario per questa correzione.


Smoke online Chromium sul menu e su una Box già pubblicati nel pilota: 400×700, 320×568, 1280×800. In tutti i casi il fondo dello scroller coincide con l’inizio del pannello (620, 488, 720 px); le note finiscono rispettivamente a 587.78, 455.78, 688.39 px. Nessun overflow orizzontale, pannello fermo scorrendo, chiusura riuscita. Screenshot a 400 px ispezionato. Zero errori JavaScript e zero richieste di ordine, checkout o modifica configurazioni; soltanto sei normali POST di autorizzazione delle sottoscrizioni realtime. Le note usate nel controllo erano locali e non confermate. Menu HTTP 200. [Browser](online-browser.json), [health](online-health.json).

L’harness online iniziale classificava ogni POST come scrittura, incluse le sottoscrizioni realtime: le geometrie passavano ma il controllo finale falliva. Verificato il contratto della route e distinto esplicitamente quel solo POST tecnico, lo smoke intero è stato rieseguito con exit0. Nessuna modifica al prodotto per adattarlo al controllo. Queste prove Chromium non sono una certificazione su un dispositivo fisico iOS.
