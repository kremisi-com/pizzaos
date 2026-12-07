# Implementazione

- Registro SQL nel servizio, con indice univoco parziale sul tentativo vivo o riuscito di un ordine. Il lock canonico dell'ordine rende atomica la rilettura di consegna, titolarità e assegnazione rispetto alla riserva. La configurazione Connect è per ambiente e privata.
- Prima della creazione Stripe, salvare ID e lavoro durevole per il tentativo. Usare l'ID del tentativo come chiave Stripe stabile. Nessun client secret esce prima del commit dell'ID del PaymentIntent. Recupero e annullamento operano sull'account attribuito al tentativo. Conservare prenotazioni incerte e impedire una richiesta di creazione oltre la finestra della chiave Stripe.
- Riconciliare nel contesto dell'account Connect. Una revisione condizionale impedisce alle letture superate di sovrascrivere uno stato più recente. Liquidazione e aggiornamento economico serializzano sulla stessa riga.
- Il client usa il port dedicato nel dettaglio ordine. Admin usa una vista locale a Consegne. I flussi demo restano indipendenti.

Verificare autorizzazione, consegna completata, importi e quote, idempotenza concorrente, risposta persa, riconciliazione, pagina e filtri, vincoli e documentazione del rilascio.
