# Fasce e sessione

- Il tester usa gli orari e le capienze configurati per la sede autorizzata.
- Alle 19:10, le fasce 19:00–19:23, 19:23–19:55 e 19:55–20:30 appartengono alla stessa sessione. Una quarta fascia dalle 21:00 appartiene a un’altra sessione.
- La maggior parte degli ordini generati sceglie la prima fascia con posto. Alcuni scelgono una fascia successiva anche se la prima è ancora libera. Il reset rende riproducibile la scelta.
- Le tappe esistenti, comprese quelle consegnate, consumano capienza nelle fasce che intersecano il loro intervallo. La rimozione libera il posto. La fine della fascia esclude la fascia adiacente.
- Le fasce piene sono saltate. Se la sessione è piena il clic registra l’esito e conserva tappe, identificativo e percorso.
- Le fasce assegnate conservano gli orari esatti anche con una griglia manuale di durata diversa. L’operatore può sostituire la fascia dalla scheda o dalla mappa.
- Il tester non crea prenotazioni né ordini reali.
