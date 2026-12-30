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
