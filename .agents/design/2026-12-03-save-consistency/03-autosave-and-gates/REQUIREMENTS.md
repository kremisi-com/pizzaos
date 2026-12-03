# Requisiti proposti

R1. Profilo e Magazzino conservano trigger correnti: testi/numeri al blur, selezioni subito, indirizzo solo dopo conferma.
R2. Risposta lenta non cancella una modifica digitata nel frattempo: invio 10 → 12, nuova bozza 15, risposta 12; il campo resta 15 e il successivo invio parte dalla baseline 12.
R3. Richieste in ordine per la stessa risorsa; una risposta di altra sede o editor dismesso non altera l'editor corrente. Gli aggiornamenti remoti non cancellano bozze e non riaprono una coda fermata.
R4. Conflitto conserva bozza e ferma le scritture dipendenti. Nessun successo anticipato o retry silenzioso; resta il recupero esplicito già previsto.
R5. Navigazione, cambio sede, ricaricamento e chiusura proteggono modifiche/coda/errori come oggi. Nessuna nuova persistenza locale di bozze.
R6. Ogni futura funzionalità che scrive dati dichiara owner, unità di scrittura, precondizioni, invarianti, comportamento con rete incerta e aggiornamenti remoti, insieme ai test pertinenti.
R7. Verifica online distinta dalla locale: rilettura dopo reload e controllo menu cliente, versione e ambiente registrati. Misure di latenza devono distinguere rete, server e attesa della coda.
