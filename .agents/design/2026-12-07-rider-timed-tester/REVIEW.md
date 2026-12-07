# Verifica della simulazione

I parametri approvati, la cartografia di Busto Arsizio, i ritiri e il registro sono implementati nel tester admin. Il calcolo conserva il giro di base in caso di conflitto con il carico a bordo. La distanza in linea d'aria è condivisa con l'area rider.

- La suite admin ha superato 519 test, compresi gli otto test indipendenti della simulazione. Lint, typecheck, build e controllo architettura sono riusciti.
- I sei test Playwright a due host hanno verificato ruoli, posizionamento sulla mappa, modifica dei parametri, esecuzione delle tappe, registro, ripristino e conflitto. Le tile in quella suite provengono da una fixture.
- Un controllo separato in Chromium ha caricato le tile OpenStreetMap effettive e verificato la pagina a 1440 e 390 pixel.

Le prove sono locali e non attestano una sessione operatore sul pilota online.
