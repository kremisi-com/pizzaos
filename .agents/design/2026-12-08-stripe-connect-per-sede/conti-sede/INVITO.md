# Invito del titolare da dettaglio sede

## Requisiti e accettazione critica

Il superadmin invita il titolare registrato di una sede già predisposta e osserva lo stato Stripe confermato nel dettaglio. Un operatore o un titolare non può inviare l'invito. Il destinatario non proviene dal browser. Nessun invio in assenza del titolare o a conto già operativo.

Il collegamento porta a Integrazioni sulla sede esplicita, anche dopo Google o accesso email e anche con un'altra sede memorizzata. Un account privo di accesso non deve vedere il flusso di una sede diversa come destinazione dell'invito. Nessuna visita GET crea un conto, accorda permessi o avvia OAuth. Solo il titolare autenticato può iniziare o riprendere Connect. Un invito inoltrato o precedente a un cambio di titolare non concede autorizzazioni.

## Contratto

Checkout API verifica il superadmin, la registrazione e la titolarità correnti sotto lock. La stessa richiesta non deve produrre due invii in concorrenza o dopo una risposta persa. Una risposta tardiva non aggiorna un altro dettaglio. Un esito incerto richiede rilettura prima di riprovare. Il collegamento è un normale percorso admin sulla sola origine configurata, senza credenziali o URL Stripe. La prova impiega solo un trasporto simulato.

## Accesso

La rotta admin Integrazioni con sede esplicita verifica l'appartenenza. In assenza di sessione presenta l'accesso con callback locale costruito dalla rotta e dall'ID sede. Il servizio mantiene l'autorizzazione Connect indipendente dalla navigazione.

## Invio approvato

POST /v1/pilot/restaurant-onboarding/stores/:id/connect/invite accetta soltanto expectedRevision. L'overview della piattaforma fornisce connectInvitation con revision e status (null, uncertain, sent, failed). Assente per sede non predisposta o senza titolare. L'impronta lega la sede, il titolare, il recapito registrato, lo stato Connect e l'ultimo tentativo. Omissioni, null e campi extra sono rifiutati. Solo il superadmin può inviare per not_connected, action_required o restricted. Nessun URL di autorizzazione o accesso automatico nell'email.

Il lock della registrazione e la scrittura della sola ricevuta con UUID casuale e stato uncertain precedono SMTP. Due click con la stessa revisione generano al massimo un invio. La policy del canale operativo controlla i destinatari, anche in test. Un rifiuto prima di SMTP produce failed. Un errore dopo l'avvio di SMTP lascia uncertain e impedisce il reinvio automatico o su stato non riconciliato. Il completamento confronta l'identificatore del tentativo. Sent significa accettazione SMTP. Il pannello rilegge la sede dopo ogni esito e mostra solo lo stato persistito per quella registrazione. Un nuovo clic su una revisione confermata crea un nuovo invito. Le modifiche di sede, le risposte tardive e le letture precedenti non propagano esiti ad altre sedi.
