# Verifica dei timeslot nel tester

Il tester usa la durata globale approvata da 1 a 120 minuti, con 30 minuti come valore iniziale. Il marker e la scheda alimentano la stessa selezione contigua. Il cambio di durata conserva soltanto le finestre traducibili esattamente nella nuova griglia.

La modalità di posizionamento aggiorna il riquadro React attorno alla mappa e lascia a Leaflet le classi del proprio contenitore.

- La suite admin ha superato 526 test. I sette casi sui timeslot verificano valore predefinito, nuove tappe, selezioni consecutive, attraversamento della mezzanotte, cambi di durata e carico a bordo.
- I nove test Playwright a due host verificano accessi, selezione condivisa, conflitti, simulazione ed esecuzione del posizionamento dopo zoom su desktop e mobile touch. Lint, typecheck, build e controllo architettura sono passati.
- Un controllo in Chromium a 1440 e 390 pixel con tile OpenStreetMap effettive ha verificato la selezione dal marker e le dimensioni, la traslazione e il ritaglio della mappa dopo attivazione e annullamento del posizionamento.

Le prove locali non attestano una sessione operatore sul pilota online.
