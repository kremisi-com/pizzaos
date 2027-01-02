# T025 · Verifica Stripe di Produzione

## Requisiti e contratto

Controllo critico per l'operatore del rilascio. Deve intercettare uno scambio di conto,
di ambiente o di destinazione prima di configurare gli incassi. Non modifica risorse,
non esegue pagamenti e non autorizza il rilascio. Il profilo pubblico con
`PIZZAOS_PAYMENTS_DISABLED=true` deve restare privo di variabili Stripe.

Preparare in un processo isolato con accesso autorizzato al conto dedicato, fuori
dai deployment e senza scrivere credenziali su disco o nella riga di comando, le
[variabili del servizio](../services/checkout-api/src/restaurant-onboarding/README.md#configurazione-sandbox)
in modalità live.

- Impostare `PIZZAOS_RELEASE_TARGET` e `PIZZAOS_ENVIRONMENT` a `production` e
  `PIZZAOS_PRODUCTION_MODE` a `public`. Omettere il flag di blocco solo nel processo di verifica.
- Impostare `PIZZAOS_EXPECTED_STRIPE_ACCOUNT_ID` solo per il controllo, prendendo l'ID del
  conto PizzaOS approvato da una fonte indipendente dalla chiave API.
- Fornire `STRIPE_SECRET_KEY`, `PIZZAOS_GROW_STRIPE_PRICE_ID`, `PIZZAOS_STRIPE_CONNECT_CLIENT_ID`,
  `STRIPE_WEBHOOK_SECRET` e `PIZZAOS_STRIPE_CONNECT_WEBHOOK_SECRET`. Le firme devono avere segreti distinti.
- Confrontare `PIZZAOS_STRIPE_PUBLISHABLE_KEY` con `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`
  di ciascuna build Admin e Client, ripetendo il controllo locale per entrambe.

```sh
node scripts/stripe-production-preflight.mjs
node scripts/stripe-production-preflight.mjs --verify-live
```

Il primo comando controlla solo la configurazione locale. Il secondo, solo dopo i
controlli locali, effettua GET su `api.stripe.com` senza seguire reindirizzamenti.
Controlla nell'ordine il conto della chiave, il [prezzo](https://docs.stripe.com/api/prices/retrieve)
Grow attivo a 99 EUR al mese e le [destinazioni](https://docs.stripe.com/api/webhook_endpoints/object)
attive live con la versione esplicita dell'SDK PizzaOS `2025-02-24.acacia`.

| Destinazione | Origine degli eventi |
| --- | --- |
| `https://api.pizzaos.app/v1/stripe/webhook` | Conto piattaforma, compresi Checkout e canoni |
| `https://api.pizzaos.app/v1/stripe/connect-webhook` | Conti collegati all'applicazione Connect indicata, compresi aggiornamenti conto, capacità e contestazioni |

Selezionare esplicitamente gli [eventi](https://docs.stripe.com/api/events/types) richiesti
dal controllo per ciascuna destinazione. Entrambe gestiscono anche ordini, rimborsi
e piani cliente. Il comando indica gli eventi mancanti. Una versione implicita,
destinazioni duplicate attive sullo stesso URL, una lista incompleta o un errore
del provider impediscono la conferma. Codice di uscita 0 solo per i controlli
eseguiti con successo, 1 negli altri casi. In caso di errore verificare la configurazione
e ripetere la lettura. Non salvare i payload di Stripe nei log.

## Verifiche separate

Confrontare in Dashboard la chiave pubblicabile, la provenienza dei due segreti di
firma, la modalità [Connect](https://docs.stripe.com/connect/webhooks) e il ritorno OAuth esatto
`https://admin.pizzaos.app/api/pilot/v1/pilot/restaurant-onboarding/connect/callback`.
Le letture non provano il possesso dei segreti corretti, la consegna firmata, le
build pubblicate, il consenso OAuth, i metodi o i versamenti della sede. Verificare
questi aspetti nel rilascio dedicato e all'onboarding. T026 richiede separatamente
incasso e rimborso autorizzati. Per le prove isolate usare
`node --test scripts/stripe-production-preflight.test.mjs`.
