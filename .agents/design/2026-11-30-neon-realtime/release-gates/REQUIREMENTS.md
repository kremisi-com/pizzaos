# Requisiti osservabili

Il comando E2E default seleziona soltanto suite per i server che avvia. Un comando di verifica completa esegue tutte le configurazioni operative in sequenza e fallisce al primo errore. La release richiede unità, typecheck, lint, architettura, build e DB reale senza skip. Fonti correnti non prescrivono route o storage superati. Non rinominare ID storici delle decisioni.

Ogni caso browser del menu parte dalla stessa base isolata, indipendentemente da quali casi siano stati eseguiti prima. All'interno di un caso restano reali e persistenti tutti i passaggi tra cliente, admin e servizio fixture. Il ripristino appartiene soltanto all'ambiente di test e non introduce endpoint o comandi di reset nel prodotto.

