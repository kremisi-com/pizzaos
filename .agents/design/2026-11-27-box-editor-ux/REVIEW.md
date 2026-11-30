# Riesame implementazione Box

Data: 30 novembre 2026. Approvazione: richiesta «Implementa il piano»; decisione registrata in [Editor Box dedicato](../../product-definition/decisions.md#editor-box-dedicato).

## Implementato

- Scheda Box con contenuto fisso dal Magazzino, scelte del cliente e riepilogo locale; foto e abbinamenti secondari.
- Gruppi selection con quantità esatta/intervallo, ripetizioni, riepilogo delle regole e avvisi di incompletezza. Il massimo senza ripetizioni deve essere coperto dalle alternative, coerentemente con la validazione alla pubblicazione.
- Alternative compatte con dettagli completi; aggiunta guidata e confermata dal Magazzino, senza copiare il prezzo extra. Annulla/Escape non aggiungono dati e restituiscono il focus.
- Conservazione di dosi null, opzioni complesse, rimozioni, gruppi precedenti e alternative senza gruppo. Queste ultime rimangono visibili quando si aggiunge un gruppo e si possono associare esplicitamente prima della pubblicazione, senza conversioni automatiche.
- Riepilogo dalla bozza locale con prezzi per unità e riferimenti irrisolti espliciti; salvataggio/pubblicazione rimangono quelli correnti.
- Nessuna modifica ai contratti di dominio, alla persistenza o ai listini delle sedi. I dati commerciali si gestiscono dal pannello.

## Metodo e verifiche locali

Test scritti da agente separato con accesso alle specifiche REQUIREMENTS/CONTRACT_DESIGN e agli harness, senza leggere il disegno interno o i nuovi componenti. RED osservato sulla chiusura Escape e ripristino del focus del selettore incluso, corretto nell'implementazione.

- Suite admin completa: 46 file, 214 test passati. Primo passaggio rilevava una regressione nel filtro dei gruppi storici dei prodotti senza tipo esplicito; corretta e verificata anche nel passaggio completo successivo.
- Test Box aggiuntivi mirati: 18 passati nei tre file `menu-box-composition`, `menu-box-summary`, `menu-box-autosave`, inclusi limiti incoerenti, massimo non coperto senza ripetizioni, associazione esplicita delle alternative precedenti ed errore/retry con conservazione della bozza locale.
- Lint admin e typecheck: passati. Confini architetturali e relativi quattro test: passati.
- Build admin: passata. Un tentativo di conferma era fallito per un file generato `.next-connection-e2e/types/app/layout.ts` rimosso durante un test concorrente; il passaggio successivo è completo e riuscito.
- Browser: `pnpm exec playwright test --config playwright.menu-ordering.config.ts tests/menu-ordering/box-editor.spec.ts --timeout 240000`, un test passato (52,5 secondi complessivi; test 22,8 secondi). Il fixture verifica creazione UI, salvataggio API, rilettura persistente, menu pubblicato precedente invariato fino alla conferma, pubblicazione e preventivo cliente: base 16,50 € + due unità con supplemento 1 € + una senza supplemento = 18,50 €.
- Tastiera/focus verificati con Escape nel contenuto incluso ed Enter/Tab nei gruppi; screenshot ispezionati a 1440 e 390 pixel, senza overflow orizzontale. Sidebar e disposizione generale mobile rimangono quelle dell'admin esistente.
- I tentativi browser precedenti hanno esaurito il timeout con compilazione iniziale e selettori esatti sui label dei select. I selettori sono stati allineati ai ruoli/nome accessibile dei controlli nativi, senza indebolire le asserzioni; il timeout esteso è soltanto un flag del comando di test. Nessuna configurazione applicativa è stata cambiata per far passare le prove.

Riesame React secondo la skill pertinente: componenti con responsabilità separate, stato locale limitato a interazioni/preparazione, valori derivati senza effetti, chiavi stabili, patch immutabili, tipi pubblici, comandi accessibili e token condivisi. Non sono introdotti fetch aggiuntivi o dipendenze fra app.

## Limiti dell'evidenza

L'ambiente browser è il fixture locale menu-ordering con servizio e identità simulate; non prova credenziali reali, DNS o produzione. I risultati online e l'eventuale deploy automatico da main richiedono evidenze separate. Le altre modifiche presenti nel checkout non appartengono a questo incremento.
