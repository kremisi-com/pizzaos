# Confronto

- Il tester mostra quattro righe, «Giro suggerito PizzaOS», «Ordine di arrivo», «Tappa più vicina» e «Prima scadenza della fascia». Ogni riga mostra distanza in linea d'aria, numero di consegne in ritardo e somma dei minuti di ritardo. Ogni modifica allo scenario aggiorna il confronto.
- Tutte le righe coprono le stesse consegne del giro suggerito, rispettano il prefisso delle consegne in corso e mantengono gli stessi ritiri e le tappe assegnate prima o dopo ciascun ritiro. Se il giro suggerito rimanda un ordine per un conflitto, quell'ordine resta fuori da tutte le righe. Il tester indica il numero di consegne confrontate.
- L'ordine di arrivo usa l'orario di ricezione quando presente. A parità di orario usa l'ordine originale delle tappe. Le tappe senza orario seguono quelle con orario, mantenendo il proprio ordine originale.
- La tappa più vicina sceglie, a ogni passo, la consegna più vicina alla posizione corrente fra quelle del blocco. La prima scadenza ordina per fine della fascia promessa. A parità entrambi usano l'ordine originale.
- Con ordini A a 6 km ricevuto prima, B a 2 km ricevuto dopo e C a 4 km ricevuto per ultimo ma con la scadenza più vicina, le sequenze di riferimento a partire da 0 km sono A–B–C, B–C–A e C–A–B se A scade prima di B.
- Tutte le stime includono spostamenti, ritiro, consegna e attesa prima dell'inizio della fascia. L'esecuzione delle tappe continua a seguire la sequenza PizzaOS.
