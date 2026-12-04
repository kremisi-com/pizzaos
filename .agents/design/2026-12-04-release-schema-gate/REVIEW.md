# Verifica locale e attivazione

Richiesta approvata: migrazione e verifica bloccanti prima della pubblicazione, tramite GitHub Actions con credenziale amministrativa soltanto nella CI. Nessuna nuova regola commerciale o mutazione degli ordini.

Implementazione: transazione DDL/grant/verifica con lock e timeout; verifica indipendente read-only di struttura e privilegi, connessione runtime distinta e stesso database; destinazione del pilota esplicita e controllo con il vero runtime durante la build remota API Vercel. Pipeline serializzata: controlli, migrazione, staging delle quattro superfici sulla stessa SHA, riletture e verifica prima delle promozioni. I manifest disabilitano i deploy Git automatici. Nessun token/URL database negli artefatti; il segreto owner non raggiunge build o Vercel.

Test scritti da agente indipendente usando soltanto requisiti e contratto: 40 casi database (red iniziale prima dell'entry, poi passati) e 84 casi coordinamento (entry già presente al primo run). PostgreSQL18 locale, schemi isolati, nessun dato cloud. Suite completa del servizio: 1.741 test in 116 file, zero skip, con Node24. Lint, typecheck, build Nitro/Workflow, contratto schema locale, architecture:check e actionlint 1.7.7 superati. Il solo cambiamento dei manifest frontend non modifica sorgenti UI; le rispettive build sono inoltre obbligatorie nello staging CI.

Stato cloud al riesame: environment GitHub `Production` esistente; variabile non segreta `PIZZAOS_DATABASE_APPLICATION_ROLE=pizzaos_test_app` configurata. Andrea sceglie la review del run senza cambiare commit/push: configurati revisore richiesto `BenjaNapo`, nessun bypass amministrativo e branch ammesso soltanto `main`. Nessun segreto environment presente. La configurazione di connessione owner/runtime e token Vercel deve essere eseguita direttamente da Andrea. Nessuna migrazione cloud né nuova pubblicazione effettuata da questo incremento durante le verifiche locali.

Limiti: la CI coordina e blocca le pubblicazioni gestite dal repository, non un amministratore che forza manualmente il rilascio. Le promozioni di progetti distinti non costituiscono una transazione unica; guasti/esiti incerti impongono rilettura degli alias e degli stati prima di riprendere. I test non attestano un nuovo collaudo di Stripe, SMTP, Google, push o conversione writer.

## Primo run CI e preparazione delle credenziali

Il run `47407381912` della SHA `74e1ca8` si ferma correttamente nel job verify: alcune suite legacy richiedono lo schema pubblico della fixture, assente nel PostgreSQL18 appena creato. Migrazione e rilascio sono saltati. Aggiunta l'installazione esplicita sul solo database locale CI prima delle suite; ripetuta da zero su un secondo container locale: 1.741 test/116 file passati, zero skip. Il wrapper Vercel collega ciascun progetto dalla root del repository e verifica `rootDirectory`, evitando di applicare due volte il percorso dell'app.

Andrea autorizza esplicitamente l'agente a configurare i segreti. La connessione owner esistente, ottenuta da Neon, è convertita al corrispondente endpoint diretto e salvata in GitHub tramite cifratura sealed-box, senza stamparla o salvarla in chiaro su disco. Il token «PizzaOS GitHub Actions», ambito Kremisi, viene richiesto senza scadenza su scelta esplicita di Andrea; Vercel richiede verifica personale passkey/autenticatore prima di completarne la creazione. Token e connessione runtime non risultano ancora salvati al momento di questa annotazione.

## Completamento segreti e verifica del runtime

Andrea completa la verifica Vercel e copia il token negli appunti Windows; l'agente lo incolla nel campo protetto GitHub e ne conferma il salvataggio, senza stamparlo. `VERCEL_TOKEN`, `PIZZAOS_RUNTIME_DATABASE_URL` e `PIZZAOS_MIGRATION_DATABASE_URL` risultano presenti in Production; password e variabili Vercel esistenti non vengono ruotate. La connessione runtime è ottenuta per il ruolo esistente Neon e salvata con sealed-box.

La lettura autorizzata dei metadati Vercel conferma che DATABASE_URL e ambiente sono Secret/sensitive, non esportabili. Per questo la compilazione/staging si svolge remotamente su Vercel e il buildCommand API include schema:verify con le sue vere credenziali e destinazione/ambiente attesi. Non si trasformano i segreti in variabili leggibili. È aggiunta copertura indipendente per la destinazione esplicita e per la sola equivalenza degli endpoint pooled Neon. Il run corretto `47409464653` / `30fd0d6` supera verify e attende l'approvazione migrate; viene superato dalla revisione che gestisce i segreti non esportabili.

## Rilascio coordinato completato

Andrea approva esplicitamente il run della SHA `024a5d64a85c3f83806300b598d9e41386ef8a12`, autorizzando la registrazione di entrambe le approvazioni Production. Il [run 47412837320](https://github.com/kremisi-com/pizzaos/actions/runs/47412837320) conclude con successo verify, migrate e release: migrazione del solo pilota test, verifica dello schema con il ruolo limitato, compilazione remota dei quattro progetti e promozioni coordinate. Il precedente run in attesa viene annullato prima della migrazione.

La rilettura indipendente dei target Production Vercel conferma tutti e quattro READY/PROMOTED sulla stessa SHA: API `dpl_4Ejk5qacAvHDKw9otSzVqUFy1m1d`, admin `dpl_XFCCPuHBXc2BeMepShQoEyYvoZAS`, client `dpl_5pbtuMRgSgvajx9QxkqJNJ6BMTdh`, landing `dpl_AfmNGpABcW8rbcuDPw3iEWEFTFZ3`. Health API e ingressi pubblici admin, rider, client e www rispondono HTTP 200. Queste prove attestano il gate e la pubblicazione; non costituiscono un nuovo collaudo dei flussi commerciali o dei provider esterni.
