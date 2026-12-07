# Disegno interno

- La simulazione cronologica calcola viaggio Haversine, arrivo, servizio/ritiro, attesa, fine e ritardo. Il calcolo puro confronta il giro base, i giri che rispettano la precedenza ritiro-consegna e una variante in conflitto. Conserva in testa il prefisso avviato.
- Esplorazione esatta sulle code piccole. Sulle code più lunghe, provare ciascun intervallo di inserimento nella sequenza base e applicare una ricerca locale limitata. Una soluzione bloccata resta riportata come rientro compatibile non trovato.
- Il reducer applica intenti del tester a uno scenario in memoria, calcola l'effetto sul giro e aggiunge eventi deterministici. Eseguire una tappa conferma simulativamente il suo timestamp e sposta il rider al punto raggiunto.
- Leaflet gestisce la cartografia OpenStreetMap e i marker dei punti simulati. Il calcolo viene eseguito localmente e resta utilizzabile anche in caso di errore del livello mappa.
- Verificare indipendentemente attesa, ritiri raggruppati, inserimento dopo tappe in corso, protezione del giro a bordo, log, mappa e reset.
