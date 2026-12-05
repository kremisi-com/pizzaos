# Requisiti osservabili approvati

1. Inizializzazione menu/carrello/checkout/storico/gruppo: mentre mancano risorse necessarie, un unico loader di pagina. Nessun header, hero, carrello vuoto temporaneo, menu parziale o testo di connessione visibile. Navbar e Powered by PizzaOS disponibili; pizza 115px.
2. Fasi sequenziali sessione/sedi/contesto e catalogo: non esporre contenuto tra le fasi. La presentazione della pizza nel layout resta la stessa fino alla schermata utilizzabile, senza timer di durata minima.
3. Dati validi durante focus/realtime: nessuna pizza sopra il contenuto né normale messaggio Connessione agli aggiornamenti in corso. Contenuto, draft e pagamento montati. Errori reali conservano alert/retry e guard economici.
4. Viewport mobile anche corto: firma interamente sopra navbar, senza scroll richiesto e senza blocco 100vh aggiunto al normale footer. Pizza centrata nell’area disponibile sopra navbar. Movimento ridotto e nome accessibile preservati.
5. Fallimento iniziale o successivo: loader non nasconde errore/retry, non trasforma errore in dati vuoti; risposte tardive non riabilitano risorse superate. Nessuna ripetizione di scritture, nessun invio economico dalla presentazione.
6. Indicatori interni a pannelli pronti non devono aggiungere pizze sopra la pagina; feedback accessibile rimane disponibile. Busy delle operazioni economiche e veri avvisi di connessione interrotta restano distinti dal normale bootstrap.
