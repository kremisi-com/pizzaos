# Consolidamento sui requisiti correnti

## Riferimento e autorizzazione

Andrea richiede una prima base stabile dimostrabile, dopo la conclusione delle task concorrenti. Il 3 dicembre autorizza la bonifica diretta dei residui dimostrabilmente superati, commit/push, migrazione e verifica online. Le decisioni di prodotto ancora aperte non diventano implicitamente nuove funzionalità.

Al controllo delle 19:33 Europe/Rome le task «Azzerare i dati clienti», «Correggi recupero tentativo ordine» e «Indaga errore modifiche magazzino» risultano concluse, con esiti finali letti. Il worktree `codex/save-consistency-autosave` è pulito. La base integrata è `8e5c448ea5e34a4a7df7b51274436aed8dcc2e52`, raggiunta nel checkout principale con fast-forward. Comprende recupero JSON, autosalvataggi mirati, reset dati e correzione Box. I residui iniziali nei file Next sono generati dalle verifiche; la copia originale rimane locale. La directory locale `tmp/` preesistente è estranea alla modifica.

## Audit per responsabilità

| Area | Riferimento attuale e verifica | Esito |
|---|---|---|
| Landing | README, acquisizione e demo F21; API form e pass firmati | Mantenere form, consensi, attribuzione e handoff; nessun contenuto commerciale modificato |
| Client | README/AGENTS, ordine individuale e condiviso, identità, storico e notifiche | Mantenere draft locale, recupero idempotente, conferme e collegamenti storici ancora supportati |
| Admin/rider | README/AGENTS, configurazione, menu, operazioni e consegne | Autosave mirato e autorizzazioni per host sono il comportamento corrente; niente fallback alle scritture complete per Profilo/Magazzino |
| Contratti e dominio | README dei pacchetti, fonte Menu e decisioni successive a D83 | Eliminare il port di riclassificazione non più usato; conservare i contratti dei cinque tipi immutabili |
| Backend e persistenza | README/AGENTS, composizione runtime e runbook del writer | Runtime solo per entità con Workflow/Realtime; conservare conversioni esplicite, fence e letture degli snapshot salvati |
| Brand, UI, mock e testing | README e contratti pubblici; controlli architetturali | Demo, seed deterministici, immagini di fallback e primitive condivise hanno consumatori attuali; nessuna rimozione basata solo sull'età |
| Controlli integrati | Manifest delle suite e configurazioni Next | Aggiungere quattro flussi esclusi dal gate e isolare i tipi delle build temporanee |

Sono stati confrontati gli ingressi proprietari, le specifiche correnti e i chiamanti dei candidati legacy, oltre ai controlli integrati di seguito. Questo audit non dichiara completate le funzionalità ancora aperte nell'inventario e nella roadmap.

## Candidati e interventi

| Candidato | Requisito/prova e dipendenze | Intervento e verifica |
|---|---|---|
| `planProductClassification` / `ProductClassificationPlan` | La scelta del 26 novembre supera spunta e conversione D83. Nessun chiamante applicativo o comando amministrativo: soltanto export e test | Rimossi implementazione, export e test del vecchio on/off. I casi HTTP costruiscono direttamente pizze/cataloghi. Conservate verifiche di scelte specifiche, allergeni, extra, ricette e scorte; due contratti dedicati verificano gli extra senza la vecchia conversione. Immutabilità ancora verificata via HTTP e pannello |
| Vecchi componenti senza consumatori | Ricerca degli import e degli export: editor pizza precedente, campo Stripe del checkout demo, sezioni landing Feature/Stats mai composte. I test del pannello usano già gli editor attuali; il POC deve simulare la carta | Rimossi i quattro componenti e i due CSS esclusivi della landing. Nessuna schermata o testo attualmente renderizzato modificato; verifica finale di tipi/build e suite delle app |
| Conferma gruppo interrotta da una rilettura identica | Il browser promozioni non raggiunge il POST checkout; la regressione con lettura e preventivo trattenuti fallisce prima della correzione | Dipendenze della verifica espresse per identità/revisione/condizioni effettive, senza riavvio per soli nuovi oggetti equivalenti. Una revisione nuova continua a bloccare il tentativo precedente. RED indipendente sul difetto, GREEN 55 test gruppo e nuova prova browser |
| Build individuale nel `.next` canonico | Unica configurazione dev senza directory isolata; dopo build produzione emette `__webpack_require__.C is not a function` dal `.next/server` | Directory `.next-individual-e2e` dedicata; nuova esecuzione dei sette scenari con controllo del log |
| Suite recenti escluse dal gate | Checkout profilo/telefono, tempi, modifica ordine e palette sede hanno file e configurazioni propri, assenti dall'elenco operativo | Inclusi nel comando documentato; 27 configurazioni operative più POC. I casi recenti del menu sono già raccolti dalla suite catalogo. Non si aggiunge una seconda esecuzione individual-cart, già presente nel checkout |
| Percorsi `.next-*` accumulati nei tsconfig | I percorsi appartengono a prove isolate, non al codice prodotto. Compilazioni e generazione Next li riscrivono | Typecheck sui tipi canonici `.next`, output temporanei esclusi. Il runner ripristina i sei file Next dopo ogni suite anche fallita. Test del runner su successo/fallimento e gate completo |
| Descrizioni precedenti del Panino nei README | Le sezioni introduttive continuavano a escludere gli impasti, mentre la scelta corrente e i test ammettono pane dedicato o impasti pizza per sede | Allineati README di catalogo admin e servizio al flusso corrente, senza modificare configurazioni o prodotto |
| Timer e adapter snapshot precedenti | `reconciliation-worker` è consumato dal fixture isolato e dai suoi test; runtime usa `createOrderingRuntimeRepository` per entità. Adapter snapshot conserva baseline/conversione e alcuni contratti tecnici | Conservati: non sono un secondo writer attivo. I campi congelati e il fence restano parte del controllo storage e non producono nuovi eventi operativi |
| Compatibilità di dati e link salvati | Standard/base/formule precedenti, tipo dedotto da snapshot, orari senza fuso, collegamenti ordini e host pilota hanno riferimenti espliciti nelle fonti correnti | Conservati. Eliminarli richiederebbe una migrazione commerciale o invaliderebbe dati/link ancora ammessi; non costituiscono requisiti obsoleti privi di dipendenze |

Nessun dato, menu, prezzo, testo dell'interfaccia, identità, credenziale o schema storico è eliminato da questa bonifica. Il reset precedente rimane una modifica distinta e non viene ripetuto.

## Verifiche locali

- 67 test mirati dominio/API/admin passati dopo la rimozione del port precedente.
- Typecheck dei 12 workspace e confini architetturali passati.
- Primo gate `pnpm verify:web`: 2900 test in 280 file, zero skip/TODO, lint/tipi/fixture/architettura/build passati. Il gate si ferma correttamente al difetto browser del gruppo con coupon/premio. Restano report JSON, log e screenshot estratto dalla traccia; la traccia letta durante la diagnosi è stata poi rimossa dall'output predefinito della suite individuale. Corretto anche questo difetto dell'harness: output individuale dedicato e artefatti del gate isolati per esecuzione. La verifica finale viene registrata dopo correzione e chiusura delle suite.

## Migrazione e online

Gate finale completo PASS su Node 24.22.3/PostgreSQL18: **2902 test in 280 file**, zero skip/TODO; **135 esecuzioni browser in 28 configurazioni**, zero skip, fallimenti o flaky/retry. Passati anche i due test del runner, lint, tipi, fixture, architettura e build dei 12 workspace. I sorgenti sono rimasti invariati durante il gate. [Riepiloghi e impronte degli artefatti](local-verification.json). I successivi aggiornamenti di README ed evidenze non cambiano il runtime verificato.

Migrazione idempotente del solo pilota test PASS: writer entities aperto, permessi applicativi corretti e nessuna scrittura sui controlli storage/realtime. Prima/dopo identici: 133 record con stessa impronta, 46 immagini, zero ordini/gruppi/job. Nessuna conversione o bootstrap ripetuti e produzione esclusa. [Evidenza](migration.json). La ricognizione in sola lettura trova due cataloghi nel modello dough-format e 30 sorgenti di scelte specifiche; nessuna formula con il precedente campo offer. [Conteggi](catalog-compatibility.json).

Runtime `0ac78890562f6785611e617fe4c66027d02e0fb9` committato e arrivato su origin/main. API, client, admin/rider e landing osservati Ready sulla stessa SHA con alias corrispondenti; rider verificato sul deploy admin. [Deployment e scansione log](online-deployment.json): zero error/fatal nella finestra osservata di 15 minuti. Il connettore non permette i log API: lettura effettuata con CLI esistente sullo stesso team/progetto/deploy, dopo rinnovo ordinario della sessione tecnica scaduta. Nessun cambio a credenziali applicative o configurazione hosting.

[Smoke online](online-smoke.json) PASS: health e ingressi pubblici200, rider POC404, API diretta senza segreto403. Catalogo51prodotti e immagine pubblica200; accesso superadmin e storico vuoto tramite sessione tecnica, poi rimossa. Verificati visivamente client mobile e admin Magazzino/Menu/Profilo, zero errori JavaScript. Fine prova: ordini0, gruppi0, job0, immagini46. Nessun contenuto commerciale modificato e nessun nuovo ordine, pagamento o invio email. Google OAuth, Stripe/3DS, SMTP e Web Push su dispositivi fisici non sono stati rieseguiti.

La chiusura documentale successiva non cambia i sorgenti di runtime. Dopo il suo push si ricontrollano remoto e alias prima di dichiarare conclusa l’attività. Il pilota dimostrativo non viene trasformato in apertura commerciale; le lacune della roadmap restano esplicite.
