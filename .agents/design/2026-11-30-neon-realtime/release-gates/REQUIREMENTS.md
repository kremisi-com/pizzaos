# Requisiti osservabili

Il comando E2E default seleziona soltanto suite per i server che avvia. Un comando di verifica completa esegue tutte le configurazioni operative in sequenza e fallisce al primo errore. La release richiede unità, typecheck, lint, architettura, build e DB reale senza skip. Fonti correnti non prescrivono route o storage superati. Non rinominare ID storici delle decisioni.

I server Next della suite POC usano directory di output separate da quelle della build ordinaria in tutte e tre le app. Il primo fallimento browser conserva una traccia anche con retry disabilitati. Una ripetizione diagnostica riuscita non sostituisce il report del tentativo fallito né ne dimostra da sola la causa.

Ogni caso browser del menu parte dalla stessa base isolata, indipendentemente da quali casi siano stati eseguiti prima. All'interno di un caso restano reali e persistenti tutti i passaggi tra cliente, admin e servizio fixture. Il ripristino appartiene soltanto all'ambiente di test e non introduce endpoint o comandi di reset nel prodotto.

