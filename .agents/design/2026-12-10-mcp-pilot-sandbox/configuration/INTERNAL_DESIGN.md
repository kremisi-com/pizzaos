# Disegno interno

Lo schema MCP usa i valori del contratto profilo. Il writer canonico verifica l’operatore, mantiene i vincoli del calendario e protegge le prenotazioni. L’attivazione usa una porta abilitata dal writer dopo che il runtime ha verificato ambiente e nome del database effettivo. Il fetch anonimo usa la stessa origine degli strumenti di verifica del sito.

La selezione transazionale di salvataggio acquisisce le risorse sede e offerte. Il writer controlla permessi, revisione, ID di pubblicazione, banner ancora attivi, accesso commerciale e disponibilità. Il controllo accesso usa il lock condiviso sulla registrazione della sede.

- [x] Calendario e zone usano salvataggio e precondizioni canonici.
- [x] I controlli autorevoli e l’apertura appartengono alla stessa transazione.
- [x] La verifica anonima a ordini attivi è disponibile anche senza configurazione delle identità del collaudo.
