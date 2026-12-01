# Disegno interno

Composition hooks per scope pubblico/operatore/customer/group/rider, adapter HTTP authorization. Feature wallet/email/group/rider ricevono invalidazione, vecchi pollMs conservati solo per fixture se necessario ma default operativi0. Guard navigation centralizzato via context/callback pubblico; dirty include testo non ancora blur, queue,failed. Protegge anchor/routerback/popstate prima perdita; beforeunload nativo pertabclose. Checklist9poller/3SSE rimossi, reconnectfullread, errorUI italiana esistente, nessuna bozza admin storage.

## Campi carta della quota personale

La sezione personale del carrello condiviso monta `IndividualStripeFields` in una sola posizione React, con `onCardReady` stabile. Importo modificato, primo pagamento e recupero cambiano messaggi e pulsanti attorno allo stesso nodo; nessuna chiave dipende dalla revisione o dall'identificatore del pagamento. Le letture già avviate continuano ad applicare gli snapshot autorevoli senza smontare i campi durante la conferma.

`runSharePayment` usa la stessa esclusione delle azioni di `run` e limita `sharePaymentInFlight` alla singola operazione economica, incluso l'await di Stripe/3DS e la riconciliazione. Il flag distingue primo pagamento, conferma del prezzo cambiato e recupero: conserva il montaggio dei campi e lo stesso comando disabilitato durante l'operazione, poi viene rilasciato nel `finally`, anche dopo un errore. Non congela revisioni o stati. Terminata l'operazione, lo stato canonico determina disponibilità e recupero. Un prompt locale di prezzo cambiato non prevale sull'esito terminale della stessa quota. Dati carta restano dentro Elements e i segreti non passano nello storage.

