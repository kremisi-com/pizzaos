# Contratto pianificazione

Il servizio riceve sede, ordini e lavorazioni, regole, rider in turno e orologio. La funzione di pianificazione restituisce righe `OperationalBoardOrder` con scadenza, avvio stimato e rischio e `OperationalRun` con ordine delle tappe e partenza. Un avvio o una partenza suggerita non scrive stati reali. Conferme di partenza e riprogrammazione usano `OperationalBoardApi` con precondizione e identificativo richiesta.
