# Implementazione
Derivare colori tramite mix deterministici in RGB con bianco/nero e luminanza WCAG. Mantenere il colore scelto sulle superfici, selezionare foreground nero/bianco; scurire iterativamente il token testo fino a contrasto 4.5. Usare testo separato nei link e controlli trasparenti. Tema completo dal package brand, applicato sul body per includere portali e navbar. Ripristinare tema server/default allo smontaggio o cambio sede. SSR storefront legge identità e palette. Aggiornamenti live dal catalogo autorevole. Mappare richiami decorativi blu su token secondario, preservare supporti del logo e semantica info.

Servizio segue schema logoBackgroundColor per strict validation prima della coercizione e preserve-omitted nella transazione. Palette passa in ordering-sites e proiezione realtime.

Admin usa componente campo locale, stato codice durante editing, commit su blur/picker; integra update(clientPalette) della coda esistente; anteprima tramite funzione brand senza tema admin globale.

Checklist: permessi/revisione, validazione atomica, omissione/null, isolamento, contrasto, derivazioni, tutte le route/portali, reset demo/default, documentazione e check.
