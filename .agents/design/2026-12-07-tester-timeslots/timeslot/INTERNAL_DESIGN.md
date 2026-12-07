# Disegno interno

- Conservare primo minuto assoluto e numero di slot nello scenario. Il reducer rimappa le tappe in una sola transizione oppure invalida le finestre incompatibili, poi ricalcola con lo stesso contratto dell'ottimizzatore.
- Montare un solo selettore alla volta. Il gesto di estensione tiene l'ancora nel selettore e la scarta alla chiusura o quando cambia la durata. Le opzioni sono paginate per giorno simulato.
- Separare il riquadro React dal nodo gestito da Leaflet. Rendere l'editor della mappa tramite un portal in un popup indipendente dall'aggiornamento dei layer. Dare precedenza alla modalità di posizionamento nel click handler.
- Verificare unità della griglia, conversione esatta e incompatibile, comportamento fuori griglia, popup, sincronizzazione, dimensioni e interazioni a due larghezze.
