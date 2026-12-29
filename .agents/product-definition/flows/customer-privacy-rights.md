# Diritti del cliente

Estensione del [profilo cliente](customer-profile.md) per T016. PizzaOS centralizza le richieste anche su istruzioni della sede. Il cliente può scrivere a privacy@pizzaos.app oppure aprire Privacy nel profilo autenticato. Per richieste arrivate per email l’identità e le eventuali istruzioni della sede vanno verificate prima di agire. Nessun inoltro o invio automatico.

## Accesso e rettifica

Consulta i miei dati legge il profilo e i dati collegati all’account in tutte le sedi. Il file JSON è scaricabile su richiesta. I dati sono proiettati per uso personale senza segreti di sessione, riferimenti Stripe, credenziali push o carrelli altrui. Correggi i dati personali riapre il profilo, con le sue verifiche di concorrenza e telefono. Per dati non modificabili è disponibile la richiesta di assistenza.

## Cancellazione

Scegliere esplicitamente la sede corrente o tutte le sedi con l’account. Cambiare ambito azzera la conferma. La conferma di decadenza di punti e coupon promozionali inutilizzati è necessaria anche a saldo zero. La sede selezionata perde i dati di relazione, mentre l’identità e le altre sedi restano disponibili. Il servizio conferma la ricezione, distinta dall’eliminazione effettiva. Dopo una risposta incerta il client rilegge lo stato. Un nuovo tentativo della stessa richiesta usa la chiave originale.

L’ammissione della disdetta è atomica con la richiesta. L’esito esterno è verificato dai job delle card. Le card già pagate restano utilizzabili fino a esaurimento o scadenza, anche con una richiesta aperta. Nessun portafoglio aggiuntivo. Ordini aperti e prenotazioni rimangono validi. I dati soggetti a obblighi, contestazioni e sospensioni seguono le [regole di conservazione](customer-profile.md#conservazione-dei-dati-dei-clienti). Il ciclo periodico rivaluta la pratica fino a rimozione dei vincoli. Alla cancellazione globale definitiva le sessioni decadono.

## Eccezioni

Se una disdetta coincide con un rimborso in verifica il servizio richiede prima lo stop del rinnovo. Continua a riconciliare il rimborso con la chiave originaria. Una disdetta richiesta resta da verificare finché il provider non conferma. La consultazione del piano, il recupero del pagamento e la disdetta verificano anche l’identità attesa dalla scheda aperta.

In presenza di una [ricevuta di recesso](customer-withdrawals.md) attuale o storica, il ciclo non elimina la prova nemmeno dopo scadenza o rimborso. La pratica passa in verifica. La sede deve indicare quali dati sono ancora necessari, motivazione e termine. La sola lettura della ricevuta non prova l’esito economico. Non è prevista la chiusura automatica di questo vincolo. Nei casi di inattività commerciale una prenotazione scaduta senza beneficio o invio non impedisce la cancellazione. Gli invii di esito incerto restano da verificare.

In Dashboard PizzaOS il SuperAdmin consulta Richieste privacy. Una richiesta di assistenza conclusa può essere chiusa. Le cancellazioni in verifica riportano il motivo e sono rivalutate automaticamente. La coda non consente di forzare l’eliminazione. Verificare fuori dalla coda le dipendenze incerte e risolverle nel sistema proprietario.

[Prove di servizio](../../../services/checkout-api/src/customer-privacy/privacy.test.ts), [profilo](../../../apps/client/src/test/customer-privacy.test.tsx) e [coda](../../../apps/admin/src/test/privacy-queue.test.tsx). Prove sintetiche separate dalla verifica dei provider, della casella email e della pubblicazione.
