# Verifica dell'onboarding pizzerie

## Verifiche locali

- I contratti indipendenti coprono accesso, schema delle richieste, ruoli, finestra di tolleranza e stato del canone.
- Il ciclo locale su PostgreSQL 18 e Stripe simulato copre registrazioni e Checkout concorrenti, provisioning da webhook duplicato, autorizzazione Connect, restrizioni, fatture, disdetta e riconciliazione del rinnovo dopo una risposta persa.
- Le prove sugli incassi verificano il conto Stripe originale, la pubblicazione concorrente, il blocco di nuove richieste dopo una restrizione e il recupero degli ordini e delle quote già ammesse. La suite reset conserva i dati di canone e verifica le guardie contro riferimenti orfani.
- Playwright isolato verifica registrazione, ripresa dopo Checkout, Integrazioni, Abbonamento, dashboard globale e fascia di contesto. Le prove sulle sedi pilota verificano creazione, invito e pubblicazione con sottodominio. Il browser verifica anche la visualizzazione di una quota pagata e il rimborso nel percorso di gruppo.

## Prova provider e rilascio

La configurazione del prezzo e del portale, l'associazione dei conti Stripe test e i webhook del provider esterno richiedono il collaudo descritto nel [README del servizio](../../../services/checkout-api/src/restaurant-onboarding/README.md). D16/D31 restano aperte per l'attivazione commerciale.
