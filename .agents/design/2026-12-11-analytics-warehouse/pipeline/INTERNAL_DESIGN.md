# Disegno interno

Il punto di esportazione usa il beforeCommit del repository canonico. Una coda persistente conserva i cambiamenti e il worker riprende lease scaduti. Il commit analitico precede l'ack. La presenza di un record di consegna idempotente rende innocua una replica dopo perdita dell'ack. Il worker calcola i giorni e le fasce interessati e pubblica il nuovo insieme atomicamente.

Controlli: estrazione storica dopo l'attivazione, riconciliazione per sede e giorno, timestamp di osservazione anche in quiete, reset per generazione, lettura originaria durante il confronto.
