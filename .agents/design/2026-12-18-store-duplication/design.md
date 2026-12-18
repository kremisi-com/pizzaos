# Duplicazione di una sede

## Requisiti e accettazione indipendente (critica)
Solo il SuperAdmin dal pannello può creare una nuova sede a ordini sospesi. Negare ospite, cliente, operatore e vetrina. Una sorgente aperta resta invariata. Copiare esclusivamente configurazione selezionata e contenuti pubblicati, incluse ricette, varianti, Box, ordine e riferimenti delle promo. Nessuna bozza privata, giacenza, accesso, cliente, ordine, storico, indirizzo, contatto, dominio, billing o segreto. Con marchio disattivato usare PizzaOS. Provare sia copia completa sia minima, isolamento dopo modifica, accesso negato, sorgente cambiata, collisione, errore tardivo di una foto, concorrenza e risposta persa.

## Contratto
POST /v1/pilot/stores/:id/duplicate, corpo discriminato da mode. preview restituisce impronta del contenuto e conteggi. apply richiede nuova identità, nome, sei scelte esplicite, impronta e UUID richiesta. Foto e promozioni richiedono menu e prezzi. Nessun campo nullo o implicito. status con UUID riconcilia la ricevuta per attore e sorgente. Ripetizione uguale restituisce stesso risultato, diversa fallisce. Mancata conferma mantiene bozza e chiave e impone lettura prima di riprovare. Ignorare risposte tardive di altre sedi. Revisione diversa richiede nuova anteprima esplicita. Dominio e indirizzo restano soggetti ai normali controlli separati prima di aprire gli ordini.

## Interno
Checkout API possiede una transazione del repository canonico, con lock ordinati su sorgente, destinazione e ricevuta. Nuovi identificativi per sede, menu, media e offerte. Le chiavi locali del catalogo sono composte con la sede e conservano i riferimenti interni, incluse le identità derivate di impasti ed extra. Copia dei byte nella stessa transazione PostgreSQL. Errori annullano tutto. Il calendario settimanale esclude le deroghe datate. Nessun invio esterno.
