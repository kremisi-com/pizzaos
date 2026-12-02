# Checkout e profilo cliente

Andrea richiede telefono precompilato e requisito visibile, coupon compatto e gestione fedeltà nel profilo. Conferma in chat: telefono salvato nell'account e modificabile dal profilo; scelta premio ancora nel checkout, dettagli nel profilo.

Il servizio possiede un contatto account persistente separato dai contatti immutabili degli ordini. La lettura riprende il telefono dell'ultimo ordine se manca un contatto salvato. Il checkout conserva solo codici e scelta premio nel draft. Il profilo mostra wallet della sede selezionata e permette di cambiare sede sul pilota multisede.

## Verifica

Test del contratto indipendenti dall'implementazione; regressioni client e servizio, lint, typecheck, build e architettura. Nessuna prova online implicita.
