# Fase 02: scritture mirate

Implementati i port InventoryApi e StoreProfileApi e i relativi adattatori/admin, capability server e route HTTP. Il batch Magazzino verifica valori attesi sui soli campi scritti nella transazione di configurazione già condivisa con gli ordini. Il Profilo conserva il catalogo corrente nel commit. Il vecchio writer completo mantiene la revisione globale.

## Verifiche mirate eseguite

- TDD indipendente: endpoint/capability mancanti fallivano prima dell'implementazione; 75 test servizio/HTTP poi riusciti, compreso PostgreSQL18 con writer per entità e due pool indipendenti.
- 14 test shell/adapter riusciti, più una nuova regressione sul blur invariato che conserva la notifica di successo e non scrive.
- Browser: nuovo scenario a due sessioni riuscito (nome e scorta indipendenti; stessa scorta in conflitto con bozza conservata). Scorta, extra e disponibilità cliente riusciti. Il riordino salvava correttamente ma perdeva il toast: corretto il percorso no-op che azzerava la notifica; riesecuzione con asserzione originale del toast nel modal riuscita.
- Typecheck servizio/admin e controllo architettura riusciti. Il gate web completo è registrato separatamente al termine.

## Migrazione

Nessuna tabella, colonna o conversione giacenze nuova: schema invariato. La migrazione riguarda contratti, writer e chiamanti; produzione e pilota non ricevono dati fittizi o rinomine. Il vecchio frontend resta soggetto al controllo globale, mentre il nuovo Magazzino usa i campi attesi. Distribuire backend e admin e verificare gli alias prima di iniziare la fase 03.

## Stato delle prove online

Il 3 dicembre 2026 il commit `61d95db8814ff0ab47f6908f967612c05364f2ef` è stato inviato e verificato su `origin/main`. Deploy automatici Ready sulla stessa SHA: API `dpl_FiRAiPwpquxmEHvGVTtkUzGcd8xe`, admin/rider `dpl_BRgEo3FZ9VvT3dgoH5ACDR4y4uvX`, client `dpl_G92KWfbTwb56rkXjBSD7DSwLdXnu`, landing `dpl_ChmRMXWKhX3bpGABgxiUrB2mzLNu`; alias pubblici corrispondenti.

Migrazione idempotente rieseguita sul solo `pizzaos_test` PG18: modalità entities e scritture aperte conservate, permessi applicativi verificati, nessuna nuova conversione/bootstrap. Smoke autenticato via proxy admin: lettura sede, `PUT inventory` con nome atteso e valore identici, `PUT profile` con valori correnti e nuova lettura, HTTP 200 con request ID; ingredienti, prodotti, menu, nome e indirizzo conservati. Admin reale renderizzato senza errori JavaScript. Le sessioni tecniche sono state eliminate.

La ricerca consegna Google risponde HTTP 200 con un indirizzo geocodificato; chiave server configurata nel solo backend del pilota. Health API, pagine landing/client/admin/rider e sessioni anonime dei tre proxy rispondono 200. Nessun record error/fatal nei quattro deployment nella finestra di 15 minuti osservata dopo il rilascio. Queste prove non ripetono acquisti, Stripe/3DS, email o consegna push.

Verifica locale del candidato: lint, typecheck, architettura e build dei 12 workspace riusciti; 2.843 test passati, zero skip. POC 8/8 riuscito; la matrice browser operativa estesa è ancora in esecuzione al momento di questa registrazione e non è dichiarata interamente verde.

## Esito finale della fase e limite noto

Lint, tipi, architettura, 2843 test senza skip e build riusciti. La matrice delle 23 configurazioni operative è stata completata fra esecuzione e prosecuzione: tutti i casi passano salvo il layout Box già difettoso in `a77a307` (9,125 px di sovrapposizione a 400x700). Andrea ha scelto esplicitamente di mantenere quella correzione separata. Il fallimento originale di verify:web resta registrato: non è riclassificato come comando riuscito. Due test aggiuntivi della palette, fuori dalla matrice, passano. [Riepilogo](local-verification.json). Il checkout condiviso ospitava altri lavori; le prove sono evidenza delle fasi eseguite, non di un albero globale congelato unico.

Il lavoro parallelo sugli indirizzi ha incluso il codice fase 02 nel commit `61d95db`, già su origin/main. Admin `dpl_BRgEo3FZ9VvT3dgoH5ACDR4y4uvX` e API `dpl_FiRAiPwpquxmEHvGVTtkUzGcd8xe` Ready con alias corretti. Lo smoke autenticato a valori invariati conferma inventory/profile 200 e precondizione incompatibile 409; digest semantico delle giacenze invariato e sessione temporanea rimossa. [Deploy](online-deployment.json), [smoke](online-smoke.json). Nessun DDL o conversione giacenze necessaria. Gestione degli esiti incerti e lifecycle appartengono alla fase 03.
