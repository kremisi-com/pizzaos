# Normalizzazione dei riferimenti del catalogo — 3 dicembre 2026

Andrea approva il prefisso `pizzaos` per i dati del prodotto e la rimozione dei riferimenti alla piattaforma sorgente. Questa manutenzione cambia identificativi tecnici e riferimenti collegati; il caricamento e la presentazione del carrello appartengono al client.

## Applicazione e riscontro online

Target: progetto Neon `calm-glitter-31577798`, branch `br-rough-butterfly-bgla1pdz`, database `pizzaos_test`. La manutenzione ha rinominato 3.496 occorrenze nello snapshot attivo: catalogo e ingredienti della sede `verifica-online`, bozze, riferimenti negli ordini di prova e analytics. Revisione workspace da 184 a 185. Gli ID delle immagini online sono già UUID: nessuna modifica dei byte o degli URL immagine. Rinominati i 20 file JPEG locali interessati, i due documenti del catalogo e i relativi riferimenti.

Lo script [rename-catalog-prefix.ts](rename-catalog-prefix.ts) prende due prefissi da riga di comando, esegue per default una prova con rollback e applica soltanto con `--apply`. Usa il lock dello snapshot, vieta collisioni con la destinazione, verifica la reversibilità completa, rilegge il risultato e aggiorna le proiezioni Realtime nella stessa transazione. Rifiuta database già dotati del controllo del nuovo writer per entità: non è un comando generico per quella persistenza.

Anteprima con rollback e applicazione hanno letto lo stesso SHA-256 sorgente `1d2447e216af013c624360ea545df6c0b57ba8f4c5aa4d7d8f6a9317cd7446f8`. La trasformazione inversa ricostruisce esattamente lo stato originale prima dell'incremento della revisione: nomi, ricette, prezzi, quantità, contatti e dati economici non cambiano.

Rilettura SQL: nessuna occorrenza residua del precedente riferimento nello snapshot. L'API pubblica `GET https://lapizzaspeciale.pizzaos.app/api/pilot/v1/pilot/stores/verifica-online` risponde HTTP 200, restituisce 40 prodotti secondo la policy scorte e Noel con ID `pizzaos-20261202-noel`, senza il precedente riferimento nel payload. Nessun ordine o pagamento creato dalla verifica. Questa prova riguarda i dati persistiti; non attesta il deploy della correzione React.

## Verifiche locali della correzione client

Superati 27 test mirati (`individual-cart.test.tsx`, `individual-draft.test.ts`), lint, typecheck e build client, controllo architettura, typecheck e build servizio. La suite browser del carrello ha passato otto prove su nove nella prima esecuzione; la nuova prova con catalogo rallentato e quella della navigazione fallita inizialmente passano entrambe nella riesecuzione mirata (2/2). Verificati attesa del catalogo, errore e ripetizione, rimozione reale senza ID visibili, conservazione del draft e normalizzazione senza alterare i retry originali.

Le suite complete sono state eseguite nel checkout condiviso con modifiche concorrenti: il client ha riportato 501 test passati e un errore sul telefono, poi interessato da modifiche parallele; il servizio 1.198 passati, 45 falliti e 114 saltati, con errori di connessione al PostgreSQL locale `127.0.0.1:55438` e timeout. Non sono dichiarate integralmente superate e non sono una verifica del rilascio online.
