# Onboarding e canone PizzaOS

Questo modulo gestisce registrazione, pagamenti Stripe Billing, titolarità, Stripe Connect e pubblicazione. I DTO sono esposti da `@pizzaos/domain`. Le API sono sotto `/v1/pilot/restaurant-onboarding` e usano sessione Auth.js e il proxy admin. [Flusso di prodotto](../../../../.agents/product-definition/flows/restaurant-onboarding.md).

## Prove e incassi

Il listino pubblicato determina piano e durata di ogni nuova prova. La richiesta autenticata POST `/registration/trial` riserva indirizzo normalizzato e identificativo, salva prezzi e attribuzione nella stessa transazione e riprende il provisioning idempotente se interrotto. Una sede ha scadenza e permessi indipendenti. Il campo `paid_initial` resta falso durante la prova. Disponibilità economica e requisiti di pubblicazione controllano separatamente prova, canone, conto e catalogo.

Le azioni POST `/stores/:id/commercial` richiedono revisione attesa. Titolare per piano e disdetta sul bonifico. Super admin per proroga, prezzo e conferma incasso. La ricevuta del bonifico registra l’incasso interno senza emettere un documento fiscale Stripe. Un’azione concorrente perde il confronto di revisione. Rileggere stato, periodo e documenti prima di riprovare con una nuova conferma. La transizione alla carta passa da POST `/stores/:id/commercial/checkout` alla fine della prova e conserva il prezzo della sede. La creazione del cliente Stripe impedisce il bonifico concorrente anche in caso di esito incerto. Solo il webhook applica la prima fattura saldata. Per i limiti di copertura vedere il flusso di prodotto.

## Configurazione sandbox

1. Applicare la migrazione PostgreSQL della release prima di avviare API e worker. Con `PIZZAOS_ENVIRONMENT=test`, impostare `PIZZAOS_ONBOARDING_ORIGIN` sull'origine HTTPS esatta già ammessa da `PIZZAOS_ALLOWED_ORIGINS`. L'app admin usa la stessa origine.
2. In Stripe test configurare il prezzo mensile ricorrente Grow in EUR a 99 € e impostare `PIZZAOS_GROW_STRIPE_PRICE_ID`. Impostare `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` nell’admin e ricostruire l’app usando la chiave pubblicabile dello stesso account test di `STRIPE_SECRET_KEY` del servizio. Abilitare in Stripe Billing l'email per carta rifiutata. [Configurazione delle email Stripe](https://docs.stripe.com/billing/revenue-recovery/customer-emails#failed-payment-notifications)
3. Abilitare Connect e impostare il client ID test in `PIZZAOS_STRIPE_CONNECT_CLIENT_ID`. Registrare la redirect URI esatta `<origine-admin>/api/pilot/v1/pilot/restaurant-onboarding/connect/callback` per l'OAuth dei conti esistenti. Il conto nuovo usa Account Links, dashboard Stripe completa e capacità carta.
4. Registrare gli eventi della piattaforma su `/v1/stripe/webhook` come da configurazione esistente. Per Billing aggiungere `checkout.session.completed`, `invoice.finalized`, `invoice.paid`, `invoice.payment_failed`, `invoice.updated`, `invoice.voided`, `invoice.marked_uncollectible` e gli eventi `customer.subscription.created`, `updated` e `deleted`. Creare una destinazione distinta per gli eventi dei conti Connect su `/v1/stripe/connect-webhook` con `PIZZAOS_STRIPE_CONNECT_WEBHOOK_SECRET`. Includere aggiornamenti/deautorizzazione conto, aggiornamenti capability e gli eventi ordini, rimborsi e piani cliente usati dall'integrazione Stripe esistente. L'SDK Stripe usa la versione Acacia `2025-02-24.acacia`.
5. Aprire `/registrazione` nell'admin di test e verificare sia un conto test nuovo sia un conto esistente idoneo. Nella scheda Abbonamento provare disdetta e ripristino, modifica dei dati e della partita IVA, cambio carta con 3D Secure, download PDF e saldo della fattura insoluta con la carta di rinnovo e con un’altra carta. Verificare anche la pubblicazione, un pagamento ordine e il relativo rimborso sul conto della sede.

Le variabili Stripe del modulo si configurano insieme. L'onboarding supporta test e produzione con chiavi e risorse coerenti; il runtime rifiuta chiavi test in produzione e chiavi live nel test. La policy [integrazioni piattaforma](../platform-integrations/README.md) controlla nuove operazioni, mantenendo recuperi e webhook. Per produzione configurare anche `PIZZAOS_STRIPE_PUBLISHABLE_KEY`, coerente con i frontend. Le suite usano PostgreSQL locale e provider Stripe simulato; nessun collaudo online implicito.

## Recupero delle date di emissione storiche

Dopo l'aggiornamento del Checkout API nel pilota e prima del collaudo della vista fatture, dalla root eseguire `pnpm --filter @pizzaos/checkout-api invoices:recover-issue-dates` con `PIZZAOS_ENVIRONMENT=test`, `DATABASE_URL` sul database `pizzaos_test` e la chiave `STRIPE_SECRET_KEY` dell'account test associato. Caricare i valori dall'ambiente del processo o da un file locale ignorato.

Il comando legge da Stripe le fatture già registrate senza `issuedAt`, verifica registrazione, cliente e abbonamento e aggiunge soltanto il campo mancante. La data è quella effettiva del documento, con ripiego sulla finalizzazione. Per una bozza recuperata salva `null`.

Il riepilogo riporta gli aggiornamenti, le bozze, le scritture concorrenti e gli errori. Un codice di uscita 2 richiede una nuova esecuzione per verificare gli elementi ancora mancanti. Le righe già aggiornate vengono saltate.

## Collega Grow a una sede pilota esistente

Dopo il rilascio del supporto, il responsabile del pilota può eseguire [la preparazione parametrizzata](prepare-existing-grow.sql) in `pizzaos_test` con l'ID della sede già pubblicata e l'email Auth.js verificata di un suo operatore. La query inserisce soltanto l'associazione pendente. Se non inserisce righe, verificare l'associazione esistente e i conflitti di titolare o sede prima di procedere. Il titolare apre `/registrazione` per Checkout e `/operazioni/integrazioni` per Connect. La verifica online include il confronto di identità, sottodominio, menu, accessi e storico e la conferma della fattura sandbox nei canoni.
