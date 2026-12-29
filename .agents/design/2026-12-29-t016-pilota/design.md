# T016 · Accettazione del pilota reale

Rischio critico per ordini, autorizzazioni, documenti contrattuali, dati di più sedi e diritti pagati. Base fe2e0ae9. Le [scelte di Andrea](../../product-definition/decisions.md#t016--pilota-reale) definiscono il perimetro. Una conferma di prodotto non costituisce un atto del gestore, un esito del provider o un'autorizzazione al rilascio commerciale.

## Requisiti e casi indipendenti

Usare identità sintetiche, due sedi e due sessioni, un rappresentante, un collaboratore e un SuperAdmin. Distinguere fase di acquisto, pagamento, conclusione e conservazione.

1. Alla prima registrazione omettere a turno termini o presa visione. Solo entrambe permettono il completamento, senza alcuna scelta commerciale obbligatoria.
2. Cambiare versione durante una sessione. L'ordine aperto, lo storico e i diritti restano disponibili. Il primo nuovo invio con una versione superata richiede l'accettazione. Provare anche gruppo a saldo zero e assistente collegato. Né OAuth né un altro partecipante possono prestarla. Ripresa senza doppio addebito. Anche dopo accettazione, il collegamento ChatGPT permette solo una bozza. A saldo zero e a saldo positivo verificare assenza di ordine, riserva e pagamento. Dopo revoca il vecchio collegamento non modifica la bozza.
3. Primo ordine in A ancora in corso, poi completato. Verificare che il rifiuto non interferisca con l'ordine e che in B si riparta senza scelte. Revocare un solo canale mentre una campagna è in attesa, controllare che le comunicazioni di servizio continuino. Con canale attivo negare e poi revocare separatamente consenso al compleanno e profilazione. Verificare anche la coda in A, B invariata e assenza di anno di nascita.
4. Annullare la cancellazione prima di confermare. Poi confermare per A e ripetere da una scheda obsoleta. Nessuna perdita in B, nessun ripristino involontario da A, decadenza di punti e coupon solo nell'ambito scelto.
5. Con un utilizzo o rinnovo simultaneo alla chiusura dell'account, interrompere la risposta e rileggere. Verificare accesso effettivo al periodo pagato e residuo, stop del rinnovo, assenza di doppio utilizzo e cancellazione finale dei soli dati scaduti. Un esito economico incerto resta pendente.
6. Il collaboratore non può sottoscrivere. Cambio di rappresentante o di sede tra controllo della visura e approvazione invalida il controllo. Nessun blocco della preparazione della sede. L'aggiornamento contrattuale non accettato alla scadenza segnala il caso e non chiude gli ordini. Un avviso non recapitato non prova accettazione.
7. Confrontare contanti, Stripe, gruppo e rimborso parziale con la documentazione della pizzeria. Verificare emittente, dati per la fattura e separazione della conferma d'ordine. Nessuna eredità di clienti o scelte da XMenu.

8. Con due identità e sedi distinte, inviare e confermare la dichiarazione di recesso per un acquisto reale simulato. Una risposta persa non duplica la pratica. Controllare ricevuta riproducibile, contenuto, data e ora, accesso della sola sede interessata e nessun automatismo sul rimborso.

9. Negare un acquisto nuovo con account rimosso o registrazione incompleta anche dopo una lettura valida della sessione. Il writer verifica identità e prove nella transazione di acquisto prima di contattare Stripe. Una ripetizione già registrata rimane recuperabile per lo stesso account.
10. La cancellazione non può distruggere la sola prova di un recesso, neppure dopo scadenza, rimborso o riacquisto. Passare alla valutazione umana per separare i dati ancora necessari.

11. Il termine di profilazione dell’informativa di sede è di dodici mesi dal dato di acquisto. L’ordine alla scadenza è escluso anche se la campagna era stata pianificata prima. Il limite non accorcia lo storico operativo e non elimina prove di invio incerto o benefici già emessi.

## Contratti trasversali

Il servizio checkout-api decide identità, permessi, sede, stato e versione attesa. Le app inviano solo le scelte intenzionali. L'omissione mantiene l'altro campo, null vale solo dove il contratto consente una rimozione. Il cambio di versione non autorizza automaticamente un nuovo consenso. Le scritture correlate e le relative prove condividono la stessa unità atomica. Nei rapporti con provider esterni mantenere identificatori stabili ed esito pendente fino alla riconciliazione.

Dopo una risposta persa rileggere prima di riprovare. Non sostituire le precondizioni di una modifica concorrente. Una lettura tardiva, il cambio di sede o la chiusura dell'editor non devono attribuire alla nuova identità dati o conferme della precedente. Il risultato economico dipende dalla conferma del provider. I dati dei documenti fiscali sono della sede.

## Integrazione e verifica

Lotti indipendenti su checkout separati, integrazione unica per verificare insieme versioni, riferimenti, migrazioni, permessi ed effetti sui flussi esistenti. Riesaminare il diff rispetto alla base, rigenerare le decisioni MCP sui file sovrapposti, eseguire controlli statici, test mirati, browser e prove pilota. Tracciare separatamente le evidenze mancanti nel [flusso F24](../../product-definition/flows/pilot-obligations.md). Nessuna attivazione di pagamenti, invii, dati reali o nuovi canali tramite questo intervento.
