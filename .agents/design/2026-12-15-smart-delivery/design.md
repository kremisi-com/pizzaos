# Pianificazione della sede

## REQUIREMENTS
Critico per capacità, prezzo e concorrenza. Solo operatore autorizzato per sede. Attivazione esplicita, senza modifiche retroattive a ordini o riserve. Il cliente sceglie una promessa entro gli orari di apertura. Nessuna finestra attraversa pause o giorni. Il flessibile conserva la promessa larga. Ritiro pronto all'inizio. Mostrare proposte calcolate senza rendere noti altri indirizzi. Sconto sui prodotti non anticipati, mai sulla consegna. A parità di promesse preferire il giro a minor costo aggiuntivo. Scorte, revoche e regole economiche preesistenti restano vincolanti.

## CONTRACT_DESIGN
Checkout API possiede le regole operative della sede. La patch della configurazione usa expected/value per unità coerente, campi omessi invariati, null non valido. Settimana e sostituzioni per data sono liste ordinate. Una modifica concorrente allo stesso campo fallisce, oggetti equivalenti con diverso ordine delle chiavi sono identici. Bozze conservate su conflitto o errore, rilettura prima del retry incerto, nessun successo dopo cambio sede o con dati incoerenti. Identità e membership verificate dal servizio. Consumo capacità atomico nella transazione di prenotazione, inclusi pagamenti sospesi. Riesame sullo stato bloccato, nessuna prenotazione alla sola proposta. Idempotenza e cancellazione come nel checkout. Gruppi al checkout finale. Impegni esistenti in difficoltà restano visibili. Nessun dato storico nel codice o servizio.

## INTERNAL_DESIGN
Calendario come limite di apertura. Finestre pubbliche virtuali generate dal servizio, con identificatori verificati. Pianificazione deterministica a capacità condivise con ritiri, ordini esterni, ritardi, turni parziali e rientro. Proiezione solo sede corrente, esclusione delle scritture concorrenti sulla sede ottimizzata. Separare stime stradali operative e fallback al checkout.

## Accettazione indipendente
Una pizza e sette occupano carichi differenti. Due richieste sovrapposte non possono ottenere lo stesso ultimo posto. Un ritiro resta possibile senza rider, una consegna no. Un giro deve rientrare nel turno e nella borsa. Lo sconto cambia il preventivo, il retry conserva quello registrato. Una modifica di data sostituisce la settimana solo quel giorno. Sede non configurata invariata. Nessun orario forgiato, nessuna fuga tra sedi. Verificare anche carrello di gruppo, riserva incerta, cambi di regole, ricaricamento e proposta tardiva.
