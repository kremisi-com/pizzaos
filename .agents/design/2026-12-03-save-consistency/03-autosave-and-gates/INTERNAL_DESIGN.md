# Implementazione proposta

Estrarre il lifecycle solo dopo la fase 02, con adapter per i contratti realmente presenti. Conservare trigger dei form e notifiche esistenti; non spostare regole sede o calendario in un modulo generico. Identità editor composta da sede/risorsa e generazione; invalidare callback al dispose. Coda ordinata per risorsa, riconciliazione di sole risposte canoniche, rebase con confronto semantico della fase 01. Le letture realtime non devono retrocedere una baseline confermata: rilettura invalidata durante scrittura va riconciliata/scartata e rinnovata dopo commit.

Test con promise controllate e clock deterministico: digitazione durante invio, errore e recupero esplicito, timeout con commit avvenuto, cambio sede e risposta tardiva, evento realtime precedente alla risposta. Mantenere test browser di navigazione e protezione bozze. Le nuove funzionalità riusano il contratto solo quando applicabile; non migrare menu/promozioni senza bisogno.

Aggiornare le istruzioni di workflow con una checklist di concorrenza per nuove scritture. Aggiornare flusso sede, README proprietari e inventario/roadmap soltanto per effettivi cambi di copertura. Rilascio e prova online hanno un verbale distinto dal riesame locale. Registrare richieste e durate aggregate senza payload sensibili.

Checklist implementazione: [x] R1 trigger; [x] R2 rebase; [x] R3 risposte tardive/remoto; [x] R4 errori; [x] R5 navigazione; [x] R6 gate futuro; [x] R7 evidenza online e tempi aggregati (limiti espliciti nel verbale). R8�R11 coperti dai test concorrenti indipendenti.

Il contratto finale del controller è nel CONTRACT_DESIGN. Implementare il motore come stato app-local con getSnapshot/subscribe stabili e un hook React sottile. Store/form adapter mantiene le regole aziendali. Riconciliare la richiesta incerta originale prima di una nuova bozza; calcolare i rebase prima di aggiornare baseline/stato. La composizione usa epoch, contatori e invalidazioni differite per sede; busy configurazioni separato dal busy delle altre operazioni. Il rebase è a tre vie, con metadati esclusi dai conflitti.
