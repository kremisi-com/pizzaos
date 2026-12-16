# Verifica di calendario e capacità

Modifica critica su `codex/onboarding-manuale`, base di integrazione `49f4ae1f`. La specifica iniziale e i criteri osservabili sono in [design.md](design.md). La verifica del rilascio si riferisce ai run GitHub del commit effettivo, separati dalle prove locali.

## Scelte confermate durante lo sviluppo

- Il Profilo parte senza orari operativi. Gli intervalli per cucina, ritiro e consegna sono distinti. Una deroga settimanale o datata consente di cambiare posti, durata e disponibilità del singolo forno e percentuale di riserva comune. Il giorno datato prevale. I cicli a cavallo di una riconfigurazione del proprio forno non producono posti.
- L'onboarding rimanda al Menu per configurare il pane e l'uso del forno. L'assegnazione operativa esplicita prevale in automatico. I componenti pagati restano conteggiati anche se il prodotto scompare dal menu.
- Google Routes usa una quota checkout condivisa fra sedi, inizialmente 500 elementi per giorno, modificabile sul server. L'operazione SQL precede l'invio e non restituisce quota al timeout. La bacheca conserva il proprio budget. Le durate operative dirette impegnate, arrotondate per eccesso, proteggono anche il calcolo dei giri successivi.
- Una sessione opaca per checkout e un riferimento HMAC all'ordine durano fino alla scadenza programmata a 24 ore. La chiave primaria è sede e sessione. Il servizio qualifica l'esito con lo stato effettivo dell'ordine. Il job elimina e aggrega in un unico comando SQL. Una ripetizione del job non duplica i risultati. La pubblicazione delle sole statistiche richiede accesso operatore alla sede. L'assenza di dati non blocca un ordine.

## Riesame indipendente e specialistico

Corrette la configurazione senza reparto forno, le sovrapposizioni di gruppi di capacità, le durate all'avvio con deroghe, la perdita dell'impegno del rider in un giro con tappe ulteriori e il fabbisogno dei gruppi prepagati. Il secondo riesame ha esteso il controllo alla quota pagata prima del primo calendario. Il riesame specialistico ha verificato privilegi, idempotenza, separazione delle sedi, quota e scadenza anche quando un preventivo tardivo precede il riscontro del pagamento. Il limite configurabile riguarda solo il checkout come da scelta esplicita. Le correzioni sono state riesaminate in sola lettura.

## Evidenze locali e limiti

- Tipo, lint, architettura, contratti MCP, migrazione e confronto dello schema su PostgreSQL locale isolato, build Admin, Client e Checkout API. Verifiche finali con Node 24.
- Le suite Admin, Client e dominio hanno eseguito 1.611 prove. Le verifiche mirate successive includono il suggerimento del pane, la scelta negativa esplicita e la visibilità del collegamento Menu.
- Nella suite del servizio due controlli su database hanno incontrato contesa e timeout durante la prova parallela. Ripetizione in serie di 209 controlli, inclusi schema e persistenza, riuscita. Le 14 prove opzionali escluse dalla suite non costituiscono verifiche dei provider. Il controllo finale su previsioni, quota, cicli, pianificazione e concorrenza PostgreSQL ha eseguito 48 prove.
- Due pool reali contendono l'ultimo posto fra gruppo e singolo. Si verifica un solo ordine senza addebiti al perdente. Testate anche la quota stradale, l'aggregazione concorrente e la scadenza dopo una risposta tardiva.
- Playwright ha verificato il passaggio dal Profilo ai due checkout, il conflitto concorrente e la scelta mobile dell'orario. Sei scenari della bacheca, incluso il percorso guidato a 390 px, tre di orario cliente e due del calendario sono passati. Il pilota ha completato sette scenari individuali e due di consegna. Nove prove del laboratorio locale. Nessun dato storico operativo è stato importato.
- I confronti simulati non dimostrano maggiore domanda o puntualità reale. Il servizio usa stime per le tratte senza dati stradali. Le richieste di percorso sono provate con risposte simulate, senza consumo del budget reale. Le sessioni non osservabili, la cancellazione dei dati dopo un'interruzione del job e la copertura di lungo periodo richiedono monitoraggio in esercizio.
