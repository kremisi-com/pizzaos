# Verifica in corso — 2 dicembre 2026

## Stato

Implementazione in corso, debito NON ancora chiuso. La fondazione è verificata; il runtime economico corrente non è ancora migrato. Nessuna conversione/cutover/cloud è attestata da questo verbale. Base iniziale e autorizzazioni nel design. Altre chat lavorano nello stesso checkout; i loro cambiamenti sono conservati e non devono entrare nei commit di questa attività.

## Transazioni per risorse

Test agent indipendente, con accesso soltanto a requisiti/contratti pubblici. RED iniziale import assente. Fondazione PostgreSQL18.7 reale su loopback/database dedicato e schemi isolati:29 test di transazioni +15 shared/exclusive,44/44 GREEN, zero skip. Ripetizione indipendente Node24.22.3:44/44,2.89s complessivi. Verifiche comprendono risorse assenti, liste inverse/mixed, indipendenza, snapshotread, no-op/versioni, hook SQL/rollback, connessione persa/timeout, JSON rigoroso e operazioni non awaitate che non possono sfuggire in autocommit. Lint modulo e typecheck servizio passati prima dei successivi test RED commerce.

Tentativi intermedi con runner/carico diversi hanno timeout del harness (query100record oltre5s, budget40ms scaduto prima della callback). Non sono stati nascosti. Il test indipendente del timeout è stato corretto perché il requisito riguarda l'intera transazione:1000ms e attesa1200ms verificano la scadenza DURANTE callback; query100record ha timeout harness15s senza cambiare timeoutSQL10s, input o aspettative. L'adapter ha inoltre ridotto roundtrip con CTE put e acquisizione risorse in batch. Non sono soglie di capacità commerciale.

## Ritiro eventi

RED indipendente16/16 (200/400 anziché404), poi GREEN16/16 immutato. Regressione servizio214/214 in10file e app/proxy188/188 in15file, zero skip; ordine/rider finale68/68. Typecheck servizio/client/admin, architettura4test e lint mirato passati. Nessun consumer runtime .events e nessun nuovo produttore cursor/events; i campi legacy già presenti sono conservati e congelati. Revisioni ordine/gruppo/rider e Neon rimangono i canali osservabili canonici. La verifica cloud del nuovo rilascio resta distinta.

## Conversione preparatoria

RED indipendente import assente, poi13/13 test pubblici GREEN con requisiti/contratto soltanto, nessun accesso all'implementazione per il test agent. Roundtrip28root, snapshot economici/quote/riserve/outbox, input rigorosi, località/dimensioni, hash/conteggi e integrità. Review separata ha trovato e fatto correggere validazione sequence email, ownership delle riserve aggiunta e shape dei metadati/layout; ulteriori test indipendenti coprono i tre punti senza leggere il formato privato. I record con ID percorso/hash e il manifest sono un artefatto immutabile di conversione: NON sono il modello canonico live. Il successivo importer deve usare ID dominio/indici/ledger e non ripristinare globalmente il manifest ad ogni mutazione.

## Parser e build preparatoria

Parser puro degli argomenti CLI verificato successivamente all'implementazione da test agent indipendente:29/29 GREEN su Node24, lint pulito. Nessuna rivendicazione TDD per questo parser. L'eseguibile operativo dipende ancora dall'integrazione/fence e non va usato prima del gate relativo. Build Nitro backend su Node24.22.3 passata per il runtime attuale con ritiro eventi; non è un prebuilt Linux né prova del writer nuovo.

## Gate residui

Writer commerciale, contesti/ledger, effetti mirati, import/fence/attivazione, script/runtime, recupero Workflow, regressioni integrate complete, benchmark crescita/contesa, cloud e capacità100sedi sono ancora da completare. Il solo stato Ready o il push non certificano queste proprietà. Il parser CLI operativo è stato scritto prima della sua verifica indipendente: non viene presentato come TDD; va verificato prima dell'uso.
