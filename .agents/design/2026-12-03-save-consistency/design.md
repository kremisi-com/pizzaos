# Piano di coerenza dei salvataggi

Stato: piano approvato da Andrea il 3 dicembre 2026 con richiesta di implementazione sequenziale, commit, migrazione necessaria, push e verifica online per ciascuna fase. Gli incrementi seguenti distinguono implementazione e prove effettivamente eseguite.

## Problema ed evidenze

Magazzino e Profilo usano `IndividualApi.saveStore` sull'intera sede. La shell rilegge `catalog`, confronta bozza/baseline/dati correnti e invia la revisione appena letta. `mergeStoreChanges` confronta i valori con `JSON.stringify`, sensibile all'ordine delle chiavi. È stato riprodotto eseguendo la funzione estratta dalla shell: stessi ingredienti e valori, chiavi riordinate, modifica scorta 10 → 12: falso conflitto. L'elenco ingredienti è inoltre confrontato come un unico campo.

La versione backend è già canonica e il controllo avviene nella transazione: non va sostituito né eliminato per correggere il falso positivo. La lentezza online non è stata misurata; la doppia richiesta e la coda sono osservabili nel codice, non costituiscono una diagnosi prestazionale del deploy.

Fonti: [flusso corrente](../../product-definition/flows/store-configuration.md), [composizione admin](../../../apps/admin/src/composition/README.md), [feature](../../../apps/admin/src/features/individual-ordering/README.md), [persistenza](../../../services/checkout-api/src/entity-ordering-storage/README.md).

## Obiettivi e limiti

1. Eliminare falsi conflitti da ordine delle chiavi, senza perdere la protezione contro scritture obsolete.
2. Separare le scritture del Magazzino dalla configurazione completa, preservando transazioni, riserve, menu ed eventi realtime.
3. Consolidare il ciclo di salvataggio admin e una verifica obbligatoria per le funzionalità future.

Scorta resta un valore assoluto: null non tracciata, zero esaurita. Non introdurre movimenti di carico/scarico, retry silenziosi, nuove etichette o una nuova UI di risoluzione. Queste sarebbero decisioni separate. Non promettere assenza di conflitti reali o tempi di risposta prima delle misure.

## Ownership attuale e proposta

| Responsabilità | Attuale | Destinazione proposta |
| --- | --- | --- |
| Contratti pubblici | packages/domain | stesso owner, port Magazzino dedicato |
| Dati, autorizzazioni, riserve, transazioni | services/checkout-api | stesso owner, comandi Magazzino mirati |
| Coda, baseline e bozza dei form | feature individual-ordering | modulo admin con contratto esplicito, riusato da Profilo/Magazzino |
| Adattatori HTTP e coordinamento | composizione admin | stesso owner, collegamento ai port pubblici |
| Sottoscrizioni | packages/realtime e composizione | invariato, invalidazioni dopo commit |

Albero previsto: entry point pubblico Magazzino in `packages/domain/src`, modulo `services/checkout-api/src/inventory/` per i comandi e modulo `apps/admin/src/features/autosave/` per il lifecycle tecnico. Nomi interni proposti, da confermare nel riesame iniziale. Nessuna app importa implementazioni backend; nessun nuovo package generico necessario. Nessuna eccezione temporanea ai confini.

## Sequenza e criteri di uscita

- **01-comparison**: correzione circoscritta e regressioni. Nessun cambio API. Rilasciabile autonomamente.
- **02-inventory-writes**: port e mutazioni atomiche mirate; migrazione completa dei writer interessati, senza doppio percorso ordinario.
- **03-autosave-and-gates**: lifecycle condiviso, matrice concorrente e regole per aggiungere nuove funzionalità. Migrazione dei due form esistenti, preservando i comportamenti correnti.

Ogni incremento aggiorna i documenti del proprio flusso e i README proprietari, verifica il diff, committa e pusha solo i propri file. Inventario/roadmap cambiano solo se cambia copertura o lavoro residuo. I documenti correnti non devono presentare queste proposte come già implementate.

## Decisioni proposte per l'incremento 02

Usare precondizioni sui soli campi scritti, confrontate atomicamente dal server. Esempio: modificare il nome atteso Farina → Farina 00 non coinvolge la scorta; se nel frattempo scorta 20 → 19, rimane 19. Due modifiche allo stesso campo causano conflitto. Campi accoppiati restano unità: dichiarazione allergeni completa; configurazione extra commerciale completa. L'ordine extra è un comando batch atomico separato dai dati commerciali. Non adottare una sola nuova revisione per tutto il magazzino: riprodurrebbe il conflitto su ingredienti indipendenti.

Creazione ingrediente e rimozione guidata mantengono garanzie specifiche. La rimozione già esistente non diventa un semplice DELETE. I writer completi del Profilo non devono ripristinare ingredienti obsoleti: adeguare il percorso server per preservare il Magazzino quando salva il Profilo e aggiornare tutti i chiamanti. Inventariare prima anche seed, demo, import e test; nessuna compatibilità indefinita senza dipendenza reale.

Il server verifica campo atteso, validazioni e riserve, scrive e pubblica invalidazioni nella stessa transazione esistente. Tutti i writer concorrenti, inclusi consumo ordine individuale/gruppo e pubblicazione, devono partecipare alla stessa disciplina di persistenza. Le precondizioni non sostituiscono le invarianti fra risorse.

## Verifica e rilascio

Test prima dell'implementazione per regressione e contratti. Per gli incrementi complessi la skill SDD richiede un agente test con soli REQUIREMENTS e CONTRACT_DESIGN, distinto dall'agente implementatore; delegare solo all'avvio dell'implementazione. Nessuna delega necessaria per scrivere il piano.

Admin: lint, typecheck, test e build. Servizio: typecheck, build e test. Contratti: test domain e chiamanti coinvolti. Confini: architecture:check. Browser mirato: due sessioni, risposte ritardate e inversione degli aggiornamenti, verifica del valore dopo ricaricamento e nel menu cliente. Test PostgreSQL su ambiente isolato con transazioni concorrenti, non soltanto repository in memoria. Misurare lettura/scrittura/refresh separatamente, conteggio richieste e attesa in coda, senza contenuti personali nei log.

La fase 01 mantiene il contratto. La fase 02 richiede rilascio coordinato del servizio e admin, oltre alla gestione del vecchio frontend già aperto: rifiuto sicuro delle scritture complete obsolete, mai perdita dati. Prima del deploy verificare le dipendenze effettive e un rollback coerente fra backend, frontend e schema; nessuna attivazione online è inclusa nella sola pianificazione. Registrare commit/ambiente e prova online soltanto dopo esecuzione reale.

## Rischi e dipendenze

La fase 02 è quella a maggior rischio: rimozione, ordine extra, proiezioni menu e scorte consumate dagli ordini devono restare coerenti. La fase 03 dipende dal contratto della fase 02; estrarre soltanto il lifecycle realmente comune. Calendario, indirizzi e upload conservano invarianti e token propri. L'estensione dei salvataggi mirati alle altre sezioni del Profilo è un incremento successivo: non serve riscrivere tutto per stabilizzare il Magazzino.

Affinamento implementativo della fase 02: le scritture sono un batch atomico unico (`InventoryMutation`), così più modifiche accodate non producono salvataggi parziali fra richieste. I validatori/comandi sono file proprietari del servizio (`inventory.ts`, `store-profile.ts`), coerenti con gli altri moduli radice; i confini di ownership restano quelli previsti. Il server restituisce la sede canonica, con rebase granulare nel form.


## Esito degli incrementi approvati

Le tre fasi sono implementate, committate, inviate e verificate online in sequenza. Fase01: 3c837606; fase02: codice incluso in 61d95db e verbale/test 555e67d; fase03: 9c5f8e6. Le migrazioni necessarie e le prove sono distinte nei rispettivi REVIEW. La fase03 non cambia schema; la migrazione idempotente esistente � stata rieseguita sul pilota test. La correzione Box preesistente rimane separata per scelta esplicita di Andrea: il gate originale che la segnala non viene presentato come verde. I verbali descrivono verifiche effettive e limiti; nessuna promessa di assenza di conflitti reali o prestazioni costanti.
