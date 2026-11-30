# Contratti pubblici

Nessuna modifica di API, export, schema o route. Il confine testabile è MenuLineEditor dall'entry pubblico features/menu e MealConfigurationDialog da features/customization. I test devono esercitare questi confini e i ruoli accessibili, senza importare componenti privati.

MenuLineEditor riceve store, product, line opzionale, quantity opzionale, disabled opzionale, avoid e onSave. Personalizza/Modifica apre il dettaglio; onSave riceve una IndividualLine soltanto dopo la conferma esterna. MealSelection resta { stepId, productId, removedIngredientIds, notes }. Chiusura e conferme figlie non invocano onSave esterno. L'input non viene mutato.

Precondizione: product di tipo meal e alternative pubblicate nello store. Conferma figlia solo con fase/prodotto validi e ordinazione abilitata; conferma esterna solo con tutte le fasi valide. Le fasi sono indipendenti anche quando productId coincide. Note figlie massimo 1000 caratteri, finali massimo 500. Nessuna persistenza delle bozze figlie scartate.

Interfacce esistenti documentate in public-contract.ts (dichiarazioni senza implementazione). Flusso e risultati osservabili: REQUIREMENTS.md. Errori catalogo usano il recupero già disponibile, senza bypassare la validazione di dominio.
