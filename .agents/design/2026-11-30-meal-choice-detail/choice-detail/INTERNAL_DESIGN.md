# Disegno interno

MealConfigurationDialog mantiene selezioni confermate e note finali; aggiunge una bozza corrente {selection, hadSelection}. choose inizializza una copia della scelta corrispondente oppure una nuova scelta senza rimozioni/note. La scheda figlia usa un dialog modale sopra il parent, che rimane montato. Solo commit sostituisce la fase nella composizione; torna alla fase editata se hadSelection, altrimenti apre la successiva. Una callback di chiusura elimina la sola bozza.

Editor privato MealChoiceDialog: input catalogo, Menu, selezione iniziale, disabled/avoid, callback conferma/chiusura. Risoluzione con resolveMealComposition su una proiezione a singola fase per anteprima e validità (zero variazioni nella sola validazione, variazione reale per il display). Rimozioni da mealRemovableIngredientIds; nomi/food da composizione pubblica. Nota e rimozioni sono stato locale; filtrare rimozioni obsolete con avviso, richiedendo una nuova conferma. Prodotto/fase scomparsi: scheda ancora chiudibile e conferma disabilitata.

Riutilizzare CSS e CollapsibleSection/PizzaFoodDetails, senza adattare LivePizzaEditor a un falso prodotto standalone. CollapsibleSection può ricevere una summary opzionale come sibling del pulsante header: nome+pennino e Personalizza Scelta restano visibili anche chiusa, senza pulsanti annidati. Nessun cambiamento ai chiamanti senza summary.

Focus iniziale sul ritorno della scheda figlia; al close ripristino del trigger, alla prima conferma focus sulla nuova fase. Il parent sospende focus/scorrimento delle fasi mentre la figlia e aperta. Se il catalogo elimina il trigger, dopo la chiusura viene focalizzato il comando della fase corrente. Parent scroll conservato; focus ripristinato senza scroll per modifiche.

Checklist: scelta provvisoria, solo conferma avanza, annulla non salva, indipendenza stepId, rimozioni/note consentite, zero senza etichetta prezzo, riepilogo modificabile, catalogo rivalidato, payload invariato, layout/focus mobile e regressioni esterne.
