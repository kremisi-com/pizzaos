# Requisiti osservabili

1. Cliccare un'alternativa apre una scheda dialog a pagina intera col nome prodotto. Non conferma la fase e non apre la successiva. La fase parent resta montata con note e scelte conservate.
2. Pizza/Panino consentono rimozioni e note; prodotto ordinario solo note. Non mostrare extra, abbinamenti del figlio, selettori impasto/formato o quantità del figlio. Ingredienti e allergeni seguono la composizione della fase.
3. Aggiungi al menu conferma la scelta nella composizione aperta, senza aggiungere righe al carrello. Prima conferma apre la fase successiva se presente; modificare/sostituire una fase già confermata torna a quella fase.
4. Chiudere la scheda o Escape scarta tutto dall'apertura corrente: prima scelta lascia la fase vuota; modifica/sostituzione mantiene la precedente. La scheda principale resta aperta. Annullare la scheda principale non salva il Menu.
5. Nome cliccabile col pennino e Personalizza Scelta sono presenti nelle fasi confermate, anche chiuse. Entrambi riaprono rimozioni e note confermate. Comandi distinti dall'espansione, senza pulsanti annidati. Anche selezionare nuovamente l'alternativa confermata può riaprire la scheda.
6. Stesso prodotto in due fasi: eliminare Pomodoro dalla prima e scrivere Fredda nella seconda non contamina le due istanze, altre righe Menu o il catalogo. Sostituire prodotto riparte con rimozioni/note vuote soltanto dopo conferma.
7. Supplemento zero: nessun Incluso come prezzo nelle alternative e scheda figlia. +50 e -50 centesimi mantengono segno e importo. Controlli ingredienti Incluso/Escluso invariati. Totale Menu fisso più variazioni, mai listino del figlio.
8. Modifica riga conserva quantità, note finali e altre fasi. Prezzi/composizione restano autorevoli nel servizio; conferma Menu abilitata soltanto con tutte le fasi valide.
9. Aggiornamento catalogo con figlio aperto: se prodotto, alternativa o fase scompaiono/diventano indisponibili, non confermare la bozza. Rimozioni non più ammesse richiedono avviso e correzione esplicita prima di confermare. Al ritorno mantenere il recupero esistente delle fasi e tutte le scelte valide.
10. Mobile: scheda a tutta altezza, CTA visibile senza sovrapporre l'ultimo campo; gestione focus dialog e ritorno al comando/fase, scorrimento parent conservato. Ordine individuale, gruppo e aggiunte usano la medesima capability.

Esempio: Menu 12 euro, Panino +0, Acqua -0,50. Dopo conferma delle due schede totale 11,50, payload mealSelections con note/rimozioni per stepId. Nessuna riga Panino/Acqua separata. Il submit esterno avviene solo alla conferma finale Menu.
