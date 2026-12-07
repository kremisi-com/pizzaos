# Disegno interno

- La proiezione consegne usa la sede già disponibile nella lettura del servizio. La lista del server fornisce l'ordine stabile di base.
- Il calcolo puro separa i problemi dalle tappe attive, mantiene il prefisso in corso e costruisce matrici Haversine per le tappe calcolabili. Per i casi piccoli usa la programmazione dinamica su sottoinsiemi con ricostruzione stabile. Per code lunghe usa il vicino più prossimo seguito da un numero limitato di passate 2-opt. Il tester ricava il tracciato dalle stesse tratte.
- L'effetto GPS usa una chiave dei dati di percorso e della sessione con un contatore per il refresh esplicito. La feature associa ogni posizione alla richiesta che l'ha prodotta, ignora i callback dopo la pulizia e non richiede una posizione per revisioni ininfluenti. La lista del servizio e le azioni restano operative durante il rilevamento.
- Il tester è composto nella route Next con `OperationalPage` e il middleware esistente di separazione host e modalità demo. Usa coordinate simulate e stato React locale, con la stessa funzione della vista rider.

Verificare contratto HTTP, minima distanza e ordine stabile, aggiornamenti rider e GPS tardivi, simulazione e guardia admin a due host.
