# Calendario e capacità condivisa

## REQUIREMENTS

Rischio critico per ordini individuali e di gruppo, pagamenti, isolamento e prenotazioni simultanee. Il gestore configura gli orari dei due servizi, i forni e le deroghe per data. La configurazione per numero di ordini decade. Nessuna conversione automatica in pizze. Le sedi da riconfigurare conservano gli impegni esistenti e non accettano nuovi ordini finché la configurazione è incompleta.

Il conteggio manuale considera il tipo pubblicato, una pizza per ogni unità anche personalizzata, panini secondo scelta esplicita comune o suggerimento dell'impasto, quantità delle singole scelte di Menu e Box per ogni copia. Cambiare impasto non sovrascrive una scelta esplicita. Solo la pubblicazione cambia il menu operativo. Nel motore automatico prevale il reparto assegnato esplicitamente, con indicazione al gestore.

I cicli interi di forni indipendenti sono cumulativi. Una deroga datata prevale sulla settimana tipo. Nessuna doppia occupazione in intervalli sovrapposti. Il carico esterno consuma prima la riserva, poi i posti disponibili. Per la consegna manuale anticipare la produzione del tempo configurato. La finestra promessa deve essere interamente aperta. Per ordini oltre il massimo della fascia cercare cicli precedenti, anche per la prima consegna, senza superare il limite di freschezza, anticipare l'apertura della cucina o spostare ordini già confermati.

In automatico verificare solo le risorse richieste. Variante T con priorità all'orario richiesto, anticipo ritiro configurabile e ripiego sull'orario normale. Una proposta alternativa richiede scelta esplicita. Il margine dinamico e il ricalcolo dei giri rispettano carico, qualità e rientro. Previsioni e segnalazioni sono consultive. Nessun blocco preventivo V3 né nuovo sconto dinamico.

## CONTRACT_DESIGN

Checkout API è l'autorità per sede. La singola conferma verifica nuovamente sede, identità, carrello canonico, servizio, scorte, prezzo e capacità su tutti i cicli e turni interessati nella stessa transazione dell'ordine. Un preventivo non riserva. Un tentativo di pagamento pendente mantiene la prenotazione. Ripetere la stessa richiesta dopo risposta incerta recupera l'esito originale. Fallimento definitivo, scadenza o annullamento liberano una volta sola le risorse recuperabili. Un pagamento tardivo segue il rimborso esistente. Nessuna modifica di configurazione riscrive le promesse.

Solo operatori autorizzati per sede possono modificare calendario, menu e regole. Aggiornamento atomico di ogni configurazione coerente con revisione o expected/value, campi omessi preservati e null vietato salvo rimozione esplicita prevista dal contratto. Ordine delle chiavi irrilevante, sequenze significative. Conservare bozze e precondizioni su conflitti, invalidazioni e risposte tardive. Rileggere prima di riprovare un esito incerto. Nessun messaggio di successo dopo cambio sede. I suggerimenti non includono coordinate di altri clienti. Le misurazioni pubblicate sono aggregate per sede e non includono indirizzi o dati personali.

## INTERNAL_DESIGN

Riutilizzare i contratti dominio, i flussi di salvataggio del Profilo, Menu e Regole, il calendario e il pianificatore Checkout API. Le stime stradali non devono trattenere blocchi transazionali. Ripiego prudenziale in assenza di tempi validi. Separare i conteggi della borsa e del forno. La simulazione locale resta un esperimento distinto dalle prove operative.

## Accettazione indipendente

- Due Box con due pizze e un panino da forno ciascuno richiedono sei posti. Con panino escluso ne richiedono quattro. Verificare anche carrello di gruppo e impasto modificato.
- A forno pieno ammettere bibite disponibili, respingere l'aggiunta di una pizza, ripristinare la fascia dopo la rimozione. Il canale chiuso rimane indisponibile anche nelle proposte flessibili.
- Una sede con forno da sei e ciclo di cinque minuti può preparare 25 pizze solo se esistono almeno cinque cicli utili e sufficiente capacità libera. Una sola infornata fuori tempo o già impegnata può impedire il completamento.
- A scorte abbondanti, due conferme concorrenti sull'ultimo posto fra gruppo e singolo devono produrre un solo ordine, nessun addebito al perdente e un conflitto. Ripetere con connessioni PostgreSQL distinte.
- Verificare risposta persa, retry, pagamento incerto, rilascio, rimborso tardivo e modifica della pianificazione con ordini attivi.
- Nessun rider disponibile impedisce la consegna ma non il ritiro. Un anticipo impossibile non elimina un ritiro fattibile. La stessa prima scelta fattibile resta preferita anche se un altro giro costa meno.
- Verificare indisponibilità e risultati parziali delle matrici, nessuna contaminazione fra sedi, aggregazioni senza duplicati e protezione degli ordini già acquisiti.
