# Verifica della presentazione del logo

## Approvato

Andrea ha confermato lo sfondo del riquadro del logo e il ritaglio con trascinamento/zoom nel riquadro finale. La copertina usa cover. L'immagine resta ottimizzata prima dell'upload; il ritaglio è configurazione della sede e resta modificabile.

## Implementato

Picker/codice colore e ripristino, dialog accessibile con mouse/touch/frecce e zoom 1–5, applicazione/annullamento/ripristino del crop, persistenza revisionata e presentazione client. Sostituzione/rimozione azzerano il crop e conservano il colore. Validazione raw HTTP precede coercizione/rimozione AJV. L'editor legge le dimensioni anche da un'immagine già in cache.

## Verificato localmente

Checkout isolato da modifiche concorrenti, base `bf36bff` e modifica corrente.

- Regressione admin, client, checkout-api, dominio e brand: `pnpm exec vitest run apps/admin/src/test apps/client/src/test services/checkout-api/src packages/domain/src tests/brand-alignment.test.tsx --maxWorkers=3 --minWorkers=1`: 1.629 test riusciti, 22 esclusi nelle sei suite PostgreSQL/auth che richiedono database locali dedicati. Successivo affinamento del caricamento cache verificato separatamente: 67 test dedicati riusciti (45 backend, 15 admin, 7 client).
- Lint e typecheck admin, client, checkout-api e dominio riusciti; build admin, client e checkout-api riuscite.
- `pnpm architecture:check` riuscito. `tests/repository-documentation.test.ts`: 3 test riusciti; link relativi della documentazione modificata risolti.
- Browser con fixture isolato: un flusso riuscito per colore, trascinamento, zoom, annullamento, reload, persistenza, corrispondenza con catalogo pubblico e riquadro client 184×63 e accesso sul dominio assegnato. Dialog verificato anche a 390 px senza overflow orizzontale. Comando: `pnpm exec playwright test --config playwright.store-logo-presentation.config.ts`.
- Test indipendenti ricavati da requisiti/contratti prima di consultare l'implementazione. Riesame finale senza rilievi aperti; il cambio sede durante save è già disabilitato dal flusso esistente.

## Evidenza online

Nessuna nuova verifica online attestata per colore e crop. Le prove locali usano identità, immagini e provider del fixture, non dati del deploy.
