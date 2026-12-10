# Contratto pubblico HTTP

Le API rispondono con cache disabilitata. Errori operativi standard PizzaOS. Importi interi in centesimi. L'identità proviene dalla sessione.

L'abilitazione all'incasso deriva dal collegamento Connect canonico dell'onboarding, senza una seconda associazione per le mance. All'avvio, il collegamento operativo e il conto vengono verificati nella stessa transazione della riserva; la restrizione del collegamento e la riserva serializzano. Un esito incerto continua a recuperare il tentativo e il suo conto originale. La disponibilità delle mance storiche non dipende dal canone corrente della pizzeria.

- GET /v1/pilot/orders/:id/tip restituisce TipView col campo recipients e tip nullo o presente. Solo intestatario. Ineligibilità: recipients vuoto. Un tentativo annullato non è il tentativo corrente.
- POST /v1/pilot/orders/:id/tip con { amountCents, recipient } avvia esplicitamente, oppure recupera, il tentativo già riservato. Risposta TipPayment con view e, quando confermabile, payment con clientSecret e stripeAccount; authenticationRequired quando Stripe deve riprendere la stessa autenticazione. L'operazione esistente restituisce la sua scelta canonica, anche se la seconda scheda aveva scelto un importo diverso.
- POST /v1/pilot/orders/:id/tip/reconcile con {} recupera lo stato dello stesso tentativo, compresa l'eventuale possibilità di completare l'autenticazione.
- POST /v1/pilot/orders/:id/tip/cancel con { tipId } richiede l'annullamento del tentativo identificato. Se il pagamento è già riuscito, restituisce la mancia riuscita. Un comando tardivo non annulla un tentativo nuovo.
- GET /v1/pilot/stores/:id/tips restituisce { enabled, tips, nextCursor, riders } per un gestore della sede. Filtri opzionali riderId, status e cursor. Una pagina ha massimo 50 movimenti. Il valore nextCursor nullo conclude la ricerca. Un rider senza permessi gestore è escluso.
- GET /v1/pilot/stores/:id/tips/:tipId rilegge una voce incassata per un gestore della sede, anche quando il filtro attuale non la include più.
- POST /v1/pilot/stores/:id/tips/:tipId/settle con { expectedRevision } registra ora e operatore e restituisce AdminTip. Solo una quota rider pagata e liquidabile. La ripetizione del comando restituisce la liquidazione originale. Una revisione superata e nessuna liquidazione registrata restituiscono 409.

TipRecipient è 'store', 'rider' o 'both'. TipView contiene recipients e tip. Tip contiene id, recipient, amountCents, riderCents, storeCents, status ('pending', 'action', 'processing', 'paid'), adjustment (null, 'refunded', 'partial_refund', 'disputed', 'dispute_lost') e paidAt. AdminTip aggiunge orderId, riderId, riderName, revision e settlement (null oppure by e at). I filtri stato ammettono 'due', 'settled', 'review', 'store', 'refunded'.

Il servizio esporta tramite @pizzaos/domain tipAllocation(amountCents: number, recipient: TipRecipient): { riderCents: number; storeCents: number } | null. Il risultato è nullo per importi fuori intervallo o frazionari. Gli importi per una mancia mista mantengono la somma esatta.
