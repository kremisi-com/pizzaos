# Disegno interno

- Avviare `navigator.geolocation.getCurrentPosition` al clic e passare al servizio esclusivamente latitudine e longitudine. Un `AbortController` invalida sia il callback del browser sia la risposta HTTP in caso di modifica, selezione, blocco o smontaggio. Applicare l’indirizzo con il callback React più recente affinché un esito asincrono preservi orario e note.
- Validare il payload prima del lookup e filtrare la risposta di Google Geocoding per via, civico, testo e punto. Usare l’indirizzo canonico del risultato e l’attribuzione Google Maps già presente nel campo.
- Verificare compilazione, fallimenti recuperabili, concorrenza con la compilazione manuale, protezione del checkout bloccato o smontato, persistenza delle altre scelte, validazione HTTP e risposta del provider.
