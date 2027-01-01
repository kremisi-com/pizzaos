# @pizzaos/checkout-api

Il runtime Pilot aggiunge le sole origini gemelle degli host applicativi
configurati. Il client generale e le sedi passano per la stessa lista di
operazioni cliente anche quando l'account ha ruoli di gestione. Sui domini
di sede si applicano inoltre i vincoli sulla singola sede.
[Configurazione e verifica](../../.agents/product-definition/architecture/pilot-deployment.md#ingressi-permanenti-del-pilota-tecnico).

## Responsibility

Il servizio gestisce anche [onboarding pizzerie, canone Grow e Stripe Connect](src/restaurant-onboarding/README.md). Il canone appartiene all'account Stripe PizzaOS. I nuovi ordini delle sedi collegate sono addebitati sul conto della sede. La prova senza carta e il percorso assistito sono disponibili anche in produzione. Per Stripe servono risorse coerenti con l’ambiente.

Owns durable individual ordering for the pilot: Auth.js identity, store configuration and operator invitations, authoritative catalog/prices/recipes, delivery bands, slot and inventory reservations, checkout, Stripe payments/refunds, restaurant acceptance and fulfillment, and atomic live revisions. Client and admin call versioned HTTP contracts; neither accesses this implementation or its database.

Prima di intervenire leggere gli [invarianti del servizio](AGENTS.md). Per le regole di prodotto consultare il [flusso interessato](../../.agents/product-definition/flow-inventory.md). Per incidenti e rilasci usare la [procedura operativa](pilot-operations.md) e il [registro online](online-deployment.md).

## Guide del servizio

- [Contratto HTTP, ordini e pagamenti](http-contract.md)
- [Catalogo, ricette e configurazione della sede](catalog.md)
- [Operazioni, clienti e comunicazioni](operations.md)
- [Ambienti, rilascio e collaudo](environment.md)

## Verification commands

From repository root:

- `pnpm --filter @pizzaos/checkout-api test`
- `pnpm --filter @pizzaos/checkout-api typecheck`
- `pnpm --filter @pizzaos/checkout-api lint`
- `pnpm --filter @pizzaos/checkout-api build`
- `pnpm architecture:check`
- `pnpm exec playwright test --config playwright.individual.config.ts`

The last command starts two real Next apps and an isolated test-only service harness. Fake identity/provider adapters exist only in `tests/fixtures/individual-service.ts`; production server never imports it or accepts its test cookie. Test service ports: 3104, client 3101, admin 3102. Real PostgreSQL tests require `PIZZAOS_TEST_DATABASE_URL` with dedicated database name exactly `pizzaos_individual_test`; they are skipped otherwise. Migrate that database first. Auth tests use real Auth.js and PostgreSQL while capturing mail at the transport boundary. External Google sign-in and actual Stripe/3DS remain credential-dependent smoke checks.

SDD source: `.agents/design/2026-11-05-individual-ordering/` from repository root; persistent group collection and canonical checkout are specified in `.agents/design/2026-11-05-group-ordering/`. Product decisions D49-D55 recorded on 2026-11-05. Coupon/rewards and transactional operational emails are composed through the canonical checkout and shared repository; subscriptions, marketing automation and AI remain outside this increment. Email configuration and SMTP delivery limitations are documented in [`src/operational-emails/README.md`](src/operational-emails/README.md); SDD source `.agents/design/2026-11-05-operational-emails/`. Production privacy/legal readiness remains governed by D16/D31.

## Persistence and scaling

Eseguire `pnpm migrate` sul PostgreSQL dedicato prima di avviare API e job aggiornati. Lo schema è ripetibile e conserva lo snapshot precedente come evidenza di conversione. Su Neon usare la connessione diretta per applicare lo schema. Il runtime richiede la conversione confrontata e l'attivazione esplicita dello storage per entità; applicare il solo DDL non cambia writer. Le tabelle dell'adapter Auth.js restano disponibili.

`entity-ordering-repository.ts` è il writer operativo. `OrderingSelection` dichiara target, attori, ricevute idempotenti e risorse; il repository carica un draft locale e un `OrderingContext` non serializzabile con copertura, disponibilità e contatori coupon/wallet. Ordini, aggiunte, gruppi, partecipanti, pagamenti, ingredienti e outbox hanno identità stabili. Gli snapshot economici JSON restano locali all'ordine/quota: la mutazione non carica né riscrive l'intero storico e non usa documenti per sede. Gli elenchi storici restano selezioni esplicite del loro contratto pubblico; paginazione e retention sono lavoro separato.

Il preflight puro individua ingredienti, slot e benefici coinvolti; la revisione commerciale esclude le quantità volatili, mentre la revisione pubblica operatore continua a proteggerle. La transazione acquisisce lock ordinati sulle risorse necessarie, rilegge target e contatori e applica una sola volta callback e decorator. Ricevute originali recuperano gli invii identici prima delle nuove verifiche di prezzo/disponibilità. Slot completed rimangono occupati, riserve e utilizzi coupon provengono dai ledger e i riferimenti provider usano lookup indicizzati. Stripe, SMTP e Web Push restano fuori dai lock economici. Le letture autorevoli usano transazioni committate senza lock di mutazione; selezioni incomplete falliscono senza fallback al documento globale.

Entità canoniche, ledger, outbox, job ammessi e revisioni/grant live committano atomicamente. Le code conservano testa e generazione proprie: il planner non ricostruisce code globali. Le revisioni condivise vengono pubblicate soltanto dopo l'ammissione Workflow, per non mantenere un lock di scope durante la dipendenza esterna. Il [benchmark del 20 novembre](../../.agents/design/2026-11-20-snapshot-traffic/REVIEW.md) riguarda il precedente writer; non certifica la capacità del nuovo modello.

Ingredient quantities/recipe consumption are positive integer units. Stock updates cannot undercut current reservations. Delivery uses geodetic distance from configured store coordinates to the customer-confirmed delivery point and the first inclusive distance band. Store addresses are confirmed from the operator search and saved with the corresponding coordinates in the canonical store entity. Legacy stores retain their saved coordinates. In the client checkout the customer selects a suggested address for their delivery point.

The runtime activates the recurring order calendar for existing stores on first access and preserves dates with reservations in the canonical store calendar. The calendar covers today and the next 13 local dates. A window closes to new orders at its end and `acceptingOrders` still suspends new orders. Individual and group checkout share the same capacity. Local browser verification uses `pnpm exec playwright test --config playwright.order-calendar.config.ts`.

## Riferimenti diretti

### Public HTTP surface

[Contratto HTTP, ordini e pagamenti](http-contract.md#public-http-surface)

### Limiti HTTP

[Contratto HTTP, ordini e pagamenti](http-contract.md#limiti-http)

### Order and payment behavior

[Contratto HTTP, ordini e pagamenti](http-contract.md#order-and-payment-behavior)

### Importazione e recupero delle ricette

[Catalogo, ricette e configurazione della sede](catalog.md#importazione-e-recupero-delle-ricette)

### Notifiche push ordine

[Operazioni, clienti e comunicazioni](operations.md#notifiche-push-ordine)

### Conservazione dei dati dei clienti

[Operazioni, clienti e comunicazioni](operations.md#conservazione-dei-dati-dei-clienti)

### Environment and local setup

[Ambienti, rilascio e collaudo](environment.md#environment-and-local-setup)

### Runtime e artefatto Vercel

[Ambienti, rilascio e collaudo](environment.md#runtime-e-artefatto-vercel)

### Carte simulate nelle demo commerciali

[Ambienti, rilascio e collaudo](environment.md#carte-simulate-nelle-demo-commerciali)

### Stripe di prova dedicato

[Ambienti, rilascio e collaudo](environment.md#stripe-di-prova-dedicato)

### Conti Connect per addebiti diretti di prova

[Ambienti, rilascio e collaudo](environment.md#conti-connect-per-addebiti-diretti-di-prova)

Nel servizio ordini, `ordering-service.ts` coordina le operazioni. I moduli `ordering-input`, `ordering-state`, `ordering-catalog`, `ordering-quote` e `ordering-payments` isolano rispettivamente validazione, stato e riserve, proiezioni, preventivi e pagamenti. Il trasporto usa `ordering-http-input` per gli schemi e `stripe-webhooks` per verifica e smistamento degli eventi.
