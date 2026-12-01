# Requisiti osservabili

Il comando E2E default seleziona soltanto suite per i server che avvia. Un comando di verifica completa esegue tutte le configurazioni operative in sequenza e fallisce al primo errore. La release richiede unità, typecheck, lint, architettura, build e DB reale senza skip. Fonti correnti non prescrivono route o storage superati. Non rinominare ID storici delle decisioni.

I server Next della suite POC usano directory di output separate da quelle della build ordinaria in tutte e tre le app. Il primo fallimento browser conserva una traccia anche con retry disabilitati. Una ripetizione diagnostica riuscita non sostituisce il report del tentativo fallito né ne dimostra da sola la causa.

La suite POC avvia le build di produzione delle tre app, per verificare lo stesso comportamento distribuito senza compilazioni durante la navigazione o Fast Refresh. Gli otto scenari, i worker, i timeout e i retry rimangono invariati. La nuova esecuzione non riclassifica i precedenti fallimenti del server di sviluppo.

Il banco POC di produzione usa origini HTTPS locali coerenti con il controllo degli host dell'admin. Non introduce eccezioni HTTP nella policy del prodotto e non modifica il truststore del computer. Cambia soltanto lo schema degli indirizzi delle prove POC: operazioni e aspettative restano identiche; le altre configurazioni mantengono le proprie origini. Certificato e chiave fittizi del banco restano nei file locali ignorati da Git.

Ogni caso browser del menu parte dalla stessa base isolata, indipendentemente da quali casi siano stati eseguiti prima. All'interno di un caso restano reali e persistenti tutti i passaggi tra cliente, admin e servizio fixture. Il ripristino appartiene soltanto all'ambiente di test e non introduce endpoint o comandi di reset nel prodotto.

