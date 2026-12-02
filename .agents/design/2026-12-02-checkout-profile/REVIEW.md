# Verifica locale

Conferme di Andrea: telefono persistente nell'account e modificabile dal profilo; nel checkout restano codici e scelta premio, con dettagli fedeltà nel profilo.

## Esiti

- 469 test client superati in 69 file, inclusi 17 contratti indipendenti contatto individuale/gruppo, profilo e promozioni.
- 6 contratti HTTP e 1 contratto PostgreSQL con due pool indipendenti superati. Database Docker locale dedicato `pizzaos_individual_test`, schema isolato temporaneo; nessuna modifica a sedi online.
- Lint client, typecheck client/servizio, architettura e build client/servizio superati. La prima typecheck del servizio era bloccata dal modulo entity repository non ancora presente nel lavoro parallelo; la successiva passa.
- Browser `playwright.checkout-profile.config.ts`: passato telefono mancante, sezione coupon compatta, modifica dal profilo, salvataggio prima ordine e lettura da secondo browser. Controllo screenshot a 320/390/1280 px senza overflow. Immagini locali in `test-results/checkout-profile`.
- La suite browser promozioni estesa passa entrambi gli scenari individuale/gruppo (accredito, riscatto, annullamento e ripristino), con monitor saldo nel profilo e aggiornamenti live. La prima esecuzione era bloccata da `OrderModificationScreen` non ancora presente nel lavoro parallelo; la riesecuzione dopo la sua creazione passa.
- La suite completa servizio con PostgreSQL è stata eseguita: 1260 test passati e 9 falliti nei test del writer per entità, repository snapshot e validazione analytics, durante modifiche parallele alla persistenza. I contratti customer-contact isolati passano; i contatti usano una tabella distinta dallo snapshot. Questi fallimenti restano limiti della verifica integrata corrente.

## Rilascio

Nessuna nuova verifica online. Prima del nuovo client applicare la migrazione standard `pnpm migrate` nel servizio per `customer_ordering_contacts`; poi rilasciare servizio e client. Google/Stripe esterni restano fuori dalla prova browser con fixture.
