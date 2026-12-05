# Controllo del carrello condiviso prima del checkout

Approvato da Andrea il 5 dicembre 2026: il tentativo di procedere resta nel carrello quando le scelte correnti sono invalide. Dettaglio sulla riga con prodotto, partecipante e motivo, accesso alla modifica della riga. Nessuna sostituzione automatica. Supera il solo rimando generico dal checkout introdotto nello stesso giorno.

Owner: feature group-order del client; catalogo e validatori pubblici del dominio descrivono le incongruenze già conoscibili. Il servizio mantiene l’autorità su prezzi, scorte aggregate, permessi, revisione e conferma finale. Non si introduce un preventivo fittizio di ritiro, né una scrittura anticipata del fulfillment. I cambiamenti arrivati dopo l’ingresso al checkout conservano il blocco e il recupero esistenti, con azione nel riepilogo fisso.

Un solo incremento: diagnostica per riga e accesso protetto al checkout, incluse promozioni e quote bloccate. Requisiti e contratti nel task. Test indipendenti prima dell’implementazione. L’ulteriore evento Sentry segnalato è un’indagine distinta e non viene assunto come causa del conflitto commerciale.
