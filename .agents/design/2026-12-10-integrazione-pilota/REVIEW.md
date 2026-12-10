# Integrazione dei branch nel pilota

Richiesta: integrare tutte le funzionalità rimaste nei branch in main, risolvere i conflitti, verificare e pubblicare sul pilota test. Base remota `56cddd51`.

Il confronto `git cherry` include anche i commit equivalenti già applicati: non riproduce feature già online. Integrati sandbox MCP e stime degli import, ricette/allergeni nella skill, OAuth duraturo Dot, correzione lock onboarding, mance e liquidazioni, simulazione delle build frontend evitabili. Le modifiche non committate delle altre copie di lavoro restano escluse.

## Contratti conservati

Stripe Connect rimane di proprietà di restaurant-onboarding, con tabella e webhook già canonici. La precedente implementazione store-stripe del branch è sostituita da questo owner. Le mance usano il collegamento della sede nella transazione di riserva, con lock condiviso e verifica provider. I movimenti storici restano indipendenti dal canone corrente; recupero e rimborso usano il conto originale.

Conservati assegnazione esplicita rider, garanzia prezzi, disponibilità della carta e riferimenti provider qualificati di main. La conferma Stripe aggiunge il recupero dell'autenticazione e la ricerca del tentativo sul conto originale dopo la finestra idempotente. Il consenso Dot mantiene lo scope di sede insieme ai nuovi strumenti sandbox MCP.

Le specifiche proprietarie restano quelle dei singoli incrementi; quelle delle mance sono allineate all'owner canonico. Le vecchie prove Connect nel riesame del ramo attestano solo la versione registrata, non questo rilascio.

## Verifiche

Verifiche su Node24 e PostgreSQL18 locale dedicato, senza usare il database cloud. Passati lint, tipi, tipi fixture, architettura e build di tutti i workspace; dopo le ultime correzioni ripetuti i controlli dei moduli interessati. La passata finale unica di tutti i test conclude con **3889 test in 366 file**, zero errori e zero skip. Include API (2042 test in 145 file) e client (766 test in 87 file). Passati i 94 test degli script rilascio/copertura/dry-run e il controllo delle decisioni MCP contro la base remota (54 variazioni di prodotto).

La prima esecuzione di `pnpm verify:web` si è fermata su un'aspettativa HTTP importata dal ramo mance: il webhook Connect di main risponde correttamente 204, mentre il test attendeva 200. Corretto il test e ripetuti tutti i test API. Le fasi successive del gate sono eseguite esplicitamente, conservando i rapporti falliti e quelli corretti in `.codex/evidence`.

Nei test browser riallineati i dati e i passaggi ai contratti correnti: conferma dei prezzi delle bozze precedenti, assegnazione esplicita rider, selezione sede del superadmin, conferma esplicita del sottodominio. Le prove di conflitto usano configurazione/scorte canoniche e conservano le asserzioni sull'assenza di invii. Nessuno skip, aumento dei timeout o retry aggiunto.

Il browser ha inoltre evidenziato un difetto reale: aggiungere il primo abbinamento chiudeva il configuratore durante la riserva dei prezzi. La schermata conserva ora dialogo e note durante quella scrittura; carrello, checkout e recupero iniziale continuano ad attendere i prezzi protetti. Due regressioni RED/GREEN verificano entrambi i comportamenti. Il flusso proprietario e la decisione MCP sono aggiornati.

Per `group-ordering` il rapporto iniziale contiene 16 casi passati e un errore di fixture, poi corretto e riprovato. Per `menu-ordering` contiene 42 casi passati e tre errori; riprovati gli otto casi dei tre file interessati e infine il caso abbinamenti sulla correzione definitiva. I riepiloghi `group-ordering-reconciled.json` e `menu-ordering-reconciled.json` collegano le prove originali e quelle successive senza presentarle come una singola esecuzione completa.

Completate **30 configurazioni browser, 178 esecuzioni di scenario**, zero errori irrisolti, skip o flaky: le 28 configurazioni operative, il PoC e la prova aggiuntiva `client-loading` su build dedicata di produzione. La preparazione iniziale di quest'ultima era priva della build richiesta; compilata la directory dedicata, passati tutti i cinque casi. Il test sottodomini chiude il proprio gruppo dalla UI prima della prova indipendente dello storico: in precedenza lasciava attiva la membership dello stesso cliente. I rapporti corretti restano distinti dai tentativi iniziali.

[Riepilogo locale e impronte dei rapporti](acceptance/local-verification.json). Il confronto finale `git cherry` non trova commit non equivalenti rimasti sui branch locali/remoti.

## Rilascio online

Il [run 48608107870](https://github.com/kremisi-com/pizzaos/actions/runs/48608107870) conclude con successo verify, migrate e release del commit `8d5ab105e9c1b630dba340bfa3e8c2d6342f0925`. La pipeline verifica i quattro progetti e la stessa SHA prima e dopo la promozione. Migrazione e verifica riguardano il solo database test. Le letture Vercel per hostname confermano admin, client e landing READY sulla stessa SHA; per l'API la prova di associazione è quella del workflow, perché il connettore Vercel non consente l'accesso a quel progetto. Health API e ingressi admin, rider, client e www rispondono 200; l'host dedicato `rider.pizzaos.app` serve lo stesso deployment admin. [Evidenza e limiti](acceptance/pilot-release.json).

La chiamata `capabilities` del collegamento MCP Primary precedente restituisce un errore interno del connettore. La lettura aggregata nel database trova solo i vecchi binding e nessun `McpDotConnection`: il nuovo contratto richiede di ricollegare ChatGPT e selezionare la sede. Nessun token letto, nessuna identità o connessione modificata. I log Vercel non sono accessibili al connettore e il fallback CLI non accede al team; non si attribuisce quindi all'API un HTTP500 né si attesta una chiamata MCP autenticata riuscita dopo il rilascio. Il nuovo consenso e il collaudo provider rimangono distinti dalle prove locali e dal deploy.

La chiusura documentale successiva mantiene identici i sorgenti di runtime ed è inviata attraverso il normale workflow, senza escludere controlli o promozioni.
