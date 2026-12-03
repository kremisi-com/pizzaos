# Riesame locale — 3 dicembre 2026

## Approvato e implementato
Tre modalità comuni alla bozza, pubblicazione ordinaria, UI impasti condivisa, pani dedicati dal Magazzino e riuso impasti/formato pizza standard. Panini distinti dalle pizze. Scelta disponibile anche nei Menu/Box; contenuti fissi automatici. Prezzi, allergeni, disponibilità e riserve autorevoli. Dati inattivi conservati; ricette duplicate da correggere esplicitamente.

## SDD/TDD
Agente indipendente con soli requisiti/contratti e harness esistenti: dominio RED 7/8, HTTP RED 4/9, client RED 3/4. Admin implementatore ha verificato RED 4/4 prima di implementare la UI. Contratti e test successivamente estesi a casi gruppo, sorgenti non attendibili e riferimenti nascosti. Corretto nel riesame il limite descrizione pane, allineato a 1000 caratteri delle opzioni (1000 accettato, 1001 rifiutato).

## Verifiche effettive
- Suite funzionalità finale: 5 file, 44 test passati (dominio9, HTTP10, scorte/validazione17, admin4, client4).
- Suite admin completa: 63 file, 329 test passati.
- Suite client completa: 72 file, 537 test passati.
- Lint su tutti i file TypeScript del commit e typecheck dei moduli coinvolti superati; build dominio, admin, client e servizio superate. Frontend con artefatti isolati `.next-sandwich-bread-build`.
- Confini architetturali e quattro test dello script superati; eliminato un ciclo fra soli tipi durante l'implementazione.
- Browser: `pnpm exec playwright test --config playwright.sandwich-bread.config.ts`, un percorso completo passato. Configurazione admin nella bozza, pubblicazione, default e alternativa cliente mobile, panino singolo 9,50 euro, Menu12 euro, Box14 euro, recupero carrello, preventivo, checkout contanti via API test e ordine visibile nella coda admin. Schermate admin/mobile ispezionate. Il primo tentativo si è fermato su un selettore test ambiguo del riepilogo, corretto senza cambiare il prodotto.

## Suite servizio estesa e limiti
La prima esecuzione completa ha incontrato credenziali predefinite non valide del PostgreSQL locale. La riesecuzione con le credenziali del container di test esistente, mantenute soltanto nella memoria del processo, ha completato 1407 test e registrato quattro fallimenti: due test del provider indirizzi modificato da un'altra attività durante la prova, un nuovo test inventory-presence di un'altra attività ancora in corso e un controllo benchmark che richiede Node24 mentre l'host usa Node25. I test delle funzionalità di questo incremento sono passati. Il provider è poi passato nella verifica mirata (4/4); anche inventory-presence è passato nella successiva esecuzione Node24. La verifica aggiuntiva con Node24.23.0 ha concluso 35 test passati e due falliti nei tre file rieseguiti (benchmark, provider e inventory-presence), di cui 30/32 nel benchmark; i due casi di carico PostgreSQL sono falliti con connessione interrotta al fixture locale, senza modifiche alla configurazione del database. Il lint globale del servizio ha inoltre incontrato tre variabili inutilizzate in un nuovo test inventory-writes non appartenente a questo commit; il lint di tutti i file TypeScript del commit è passato. Questi limiti della verifica estesa restano distinti dai 44 test dedicati verdi e dal percorso browser completo.

Nessun deploy manuale o collaudo online eseguito. Le modifiche concorrenti di altre attività restano escluse dal commit. Non sono stati modificati database o credenziali di produzione.
