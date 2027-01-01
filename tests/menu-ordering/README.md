# Verifiche browser del catalogo operativo

Dalla radice eseguire `pnpm exec playwright test --config playwright.menu-ordering.config.ts --forbid-only` per il catalogo completo sulle porte 3731, 3732 e 3734. Il [progetto TypeScript locale](tsconfig.json) eredita dalle [fixture](../fixtures/tsconfig.json) il percorso pubblico di `@pizzaos/domain`. Controllare i tipi con `pnpm exec tsc --project tests/menu-ordering/tsconfig.json --noEmit`.

`pnpm exec playwright test --config playwright.ingredient-preparation.config.ts` verifica Magazzino → chip ricetta → pubblicazione → suggerimenti sul pubblicato, con ricaricamento e lettura dei dati canonici a 1440 e 390 px. Usa porte isolate 3992/3994 e directory `.next-ingredient-preparation-e2e`; gli screenshot delle tre schermate sono nell'output `test-results/ingredient-preparation`. La prova usa i provider isolati del fixture, senza attestare PostgreSQL o servizio online.

Le suite importano `test` da `fixture.ts`. Prima di ogni scenario il fixture ripristina lo snapshot iniziale del servizio locale e azzera pagamenti, media ed errori email simulati. Il repository notifica la nuova proiezione al solo provider realtime di test dopo il commit. Ogni scenario continua a usare le applicazioni e le API operative reali, con identità e provider esterni isolati.

Il reset è una route di `tests/fixtures/individual-service.ts`, protetta dai due header fittizi del fixture e raggiungibile soltanto sul servizio locale avviato dal relativo comando Playwright. Non è importata né esposta dal servizio di produzione. `PIZZAOS_E2E_SERVICE_URL` identifica il servizio dedicato della configurazione, mentre client/admin conservano le proprie URL.

La separazione impedisce che una pubblicazione, un nuovo prodotto, una policy o un ordine di uno scenario cambino le precondizioni degli altri. Le configurazioni dedicate continuano a essere eseguite in sequenza dal gate.
