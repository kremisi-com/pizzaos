# Ordini simulati nel tester rider

Il tester admin mantiene uno scenario locale. Il generatore distribuisce le destinazioni nella mappa anche a distanze diverse dal centro. Il calendario operativo della sede è la fonte delle fasce e delle capienze per il pulsante di simulazione.

La sessione è un blocco di finestre consecutive nel calendario della sede. L’orologio simulato individua la sessione in corso o la prossima della stessa giornata. Una scelta deterministica favorisce la prima fascia con posto. Una sessione piena interrompe la generazione.

## Verifica locale

Passano lint, controllo TypeScript, build admin, 539 test admin e i controlli di architettura e documentazione. La prova in browser con servizio isolato verifica che il tester legga le fasce della sede, passi alla successiva nella stessa sessione, rispetti la capienza e mantenga puntuali le tappe della simulazione di prova.
