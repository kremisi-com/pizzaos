# Pagamenti Stripe di prova in Sandbox

## Requisiti critici

Nel solo ambiente operativo di test le pizzerie copiate e la sede esistente ricevono un conto Connect di prova distinto. Nessun dato del titolare, del cliente o della pizzeria è usato per la registrazione del conto. Resta valida la conferma privata del cliente e resta possibile il pagamento in contanti. Le simulazioni di carta riuscita, rifiuto e 3DS usano strumenti di prova Stripe con numeri ufficiali da digitare solo dentro Stripe Elements. Il cliente vede il risultato dopo la riconciliazione del servizio. L'operatore vede l'ordine pagato e può annullarlo con rimborso sullo stesso conto. Restano esclusi incassi reali, email, push, canoni, Satispay e pagamenti di gruppo.

## Contratto e recupero

L'ingresso firmato da SuperAdmin e la copia confermata avviano l'associazione a transazione di copia conclusa. L'anteprima e le GET non creano conti. La creazione usa una prenotazione immutabile per piattaforma e sede e una chiave Stripe stabile. In caso di timeout rileggere la prenotazione e recuperare per metadati prima di riprovare, mai creare nuovamente oltre il limite di idempotenza. Un solo conto si associa per sede con controllo condizionale atomico. La copia rimane confermata se Stripe non risponde e la carta rimane indisponibile fino al recupero. Nessuna sovrascrittura dei conti durante il cambio di piattaforma.

Il checkout continua a usare POST /v1/pilot/checkouts con metodo card o cash, identità cliente e idempotenza cliente/richiesta. Il solo server determina il conto durante la prenotazione economica. Tutti i riferimenti di pagamento devono essere legati al conto locale. Il webhook Connect ammette solo messaggi firmati di prova per conti associati e riconcilia consultando Stripe. Le ricevute restano nel registro degli eventi. Una lettura tardiva, il cambio sede e il ricaricamento non autorizzano una seconda conferma automatica. Se una risposta è incerta si recupera l'ordine prima di qualsiasi nuovo invio.

## Prove di accettazione

- Con configurazione assente funzionano i contanti. Configurazioni parziali, live o di un altro progetto vengono rifiutate.
- Un invito o una copia ripetuti non duplicano la sede né il conto Stripe. Due sedi hanno conti distinti.
- La carta richiede un conto pronto, una chiave di test, un cliente con invito e il contesto corretto. In Sandbox la guida mostra tre numeri ufficiali per la digitazione in Elements e indica di non inserire dati reali. Nessun campo carta proprietario. La pagina di invito non carica Stripe.
- L'esito dipende da Stripe, anche quando il browser si chiude. Firma errata, evento live e conto sconosciuto non modificano ordini. La replica di un evento valido conserva un singolo esito.
- Un ordine saldato e poi annullato non viene rimborsato due volte.
- Le prove locali con provider sostitutivo sono distinte dai controlli online con Stripe Sandbox.

## Recupero periodico e disponibilità del conto

Prima di offrire e riservare una carta, la composizione Sandbox verifica la corrispondenza tra piattaforma configurata e chiave di test. Le letture per il checkout usano la conferma ottenuta fuori dalla transazione. Una chiave di un altro ambiente conserva la possibilità di usare i contanti. La chiamata periodica autenticata non ammette parametri o selezioni di sede. Interroga soltanto l'indice locale delle operazioni sospese con carta. Usa le transazioni, le chiavi e i controlli di riconciliazione degli ordini. La perdita di risposta o due chiamate insieme non duplicano il rimborso. Una prenotazione 3DS scaduta viene liberata solo dopo la cancellazione verificata presso il provider.

## Collaudo T008 e T011

Rischio critico per addebiti, prenotazioni concorrenti e comande. I criteri derivano dai flussi [cliente](../../product-definition/flows/customer-ordering-and-payment.md) e [operazioni](../../product-definition/flows/operations-and-delivery.md). Il collaudo usa i contratti esistenti, senza nuovi permessi o strumenti MCP.

### Casi di accettazione indipendenti

- Dopo il successo presso il provider, chiudere la pagina prima della risposta. Alla riapertura riconciliare il tentativo originale senza una seconda conferma. Se si perde la risposta di un’aggiunta, recuperare con la stessa richiesta. Un solo addebito aggiuntivo pari alla differenza.
- In demo commerciale annullare prima di inviare, simulare un rifiuto, riprovare con lo stesso carrello, annullare l’ordine pagato e vedere il rimborso simulato dopo ricarica. Nessun campo carta o traffico Stripe. Una consegna completata segue le transizioni ordinarie.
- Una scadenza 3DS con cancellazione incerta mantiene impegnate le risorse. Dopo cancellazione confermata un secondo ordine può occuparle. Se il recupero autenticato rileva un addebito tardivo, rimborsare soltanto l’originale. Errori di invio e lettura del rimborso non confermano un accredito. Riprovare sullo stesso conto senza duplicare il rimborso.
- Un evento firmato per un altro conto non cambia il pagamento. Invii concorrenti o successivi dello stesso evento valido lasciano una ricevuta e un solo effetto economico.
- Due clienti contendono separatamente l’ultima unità di scorta e l’ultimo posto. Rifiuto e annullamento liberano solo la riserva propria. Con ciclo di 15 minuti alle 11.10 non si accettano le 11.00 né le 11.15. Il primo ritiro valido è alle 11.30. Un prezzo scaduto richiede nuovo consenso.
- Due sessioni dello stesso cliente e la perdita di risposta non duplicano l’ordine né cancellano modifiche successive. L’operatore disconnesso all’invio ritrova una sola comanda al rientro e dopo la ricarica.

### Contratto e verifica

Il servizio checkout-api verifica identità, sede, prezzo, fascia e disponibilità nella transazione che registra tentativo e riserve. Cliente e chiave identificano la richiesta originale. Le azioni operatore richiedono l’accesso alla sede. L’esito del pagamento dipende dalla verifica sul conto del tentativo. La rilettura precede un nuovo invio incerto. Non cambiano input, semantica dei campi, API o precondizioni.

PostgreSQL locale con connessioni indipendenti verifica persistenza e contesa. Chromium con identità sintetiche e provider sostitutivo verifica interruzioni, comande e numero di conferme. La prova della consegna di webhook Connect online richiede una ricevuta correlata a un evento di test. Una riconciliazione periodica riuscita è una prova separata. Il collaudo fisico in sede resta distinto.

### Rientro dell’operatore e aggiornamenti concorrenti

Se la rete cade durante la rilettura di sessione o sedi, nascondere la coda non verificata e ricaricare sessione e sedi alla riconnessione, anche se la sottoscrizione della sede è stata chiusa. Solo una risposta valida e attuale può riaprire la vista. Una revoca, una lettura tardiva o uno smontaggio non ripristinano l’accesso. Se la connessione torna mentre è ancora in corso la prima verifica, un errore tardivo non deve impedire il rientro. Anche un 401 o 403 durante il solo aggiornamento periodico degli ordini deve nascondere la coda. Al rientro dello stesso operatore, conservare la sede della scheda se ancora autorizzata, anche se un’altra scheda ha cambiato sede. Nessuna scrittura o accettazione automatica.

Due schede del cliente aperte sullo stesso carrello non devono avviare due tentativi per lo stesso invio. Se la seconda scheda modifica la bozza mentre la prima attende una risposta, preservare le nuove righe e il riferimento a un eventuale tentativo più recente. All’esito incerto resta valido il recupero della richiesta originale. Non equiparare due acquisti intenzionali con gli stessi prodotti. Non reinviare richieste ancora in corso, nemmeno se la risposta tarda e la sede sospende e riapre gli ordini. Non riprendere richieste respinte e superate da un nuovo acquisto. Se manca spazio per salvare il tentativo, proteggere il recupero finché la vista resta aperta e non cancellare bozze persistite divergenti.
