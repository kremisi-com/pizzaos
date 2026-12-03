# Requisiti proposti

R1. Profilo e Magazzino conservano trigger correnti: testi/numeri al blur, selezioni subito, indirizzo solo dopo conferma.
R2. Risposta lenta non cancella una modifica digitata nel frattempo: invio 10 → 12, nuova bozza 15, risposta 12; il campo resta 15 e il successivo invio parte dalla baseline 12.
R3. Richieste in ordine per la stessa risorsa; una risposta di altra sede o editor dismesso non altera l'editor corrente. Gli aggiornamenti remoti non cancellano bozze e non riaprono una coda fermata.
R4. Conflitto conserva bozza e ferma le scritture dipendenti. Nessun successo anticipato o retry silenzioso; resta il recupero esplicito già previsto.
R5. Navigazione, cambio sede, ricaricamento e chiusura proteggono modifiche/coda/errori come oggi. Nessuna nuova persistenza locale di bozze.
R6. Ogni futura funzionalità che scrive dati dichiara owner, unità di scrittura, precondizioni, invarianti, comportamento con rete incerta e aggiornamenti remoti, insieme ai test pertinenti.
R7. Verifica online distinta dalla locale: rilettura dopo reload e controllo menu cliente, versione e ambiente registrati. Misure di latenza devono distinguere rete, server e attesa della coda.

R8. Una risposta GET tardiva non può riportare stock12 dopo che la scrittura ha confermato stock15. Un evento remoto ricevuto durante la scrittura viene recuperato con una rilettura successiva; la scrittura di una sede non invalida letture di un’altra sede.
R9. Invio stock10→12; durante l’attesa nome locale Farina00 e nome remoto Integrale. La risposta conserva bozza Farina00 ma ferma la coda: non invia expected Integrale per sovrascriverlo. Metadati della risposta non devono invece bloccare una modifica calendario accodata valida.
R10. Risposta di scrittura perduta dopo commit: retry legge, riconosce i valori desiderati e non riscrive. Se la lettura prova valori originali invariati, può inviare con gli stessi expected; dati incompatibili fermano la coda. Modificare un altro campo durante l’errore non aggira questa verifica.
R11. Dispose impedisce notifiche e richieste accodate tardive. Uno stato invalido conserva pending senza polling. Adattamento React funziona anche con StrictMode. Busy riflette le richieste realmente pendenti e non resta attivo dopo cambio editor.
