# Verifiche browser del catalogo operativo

Le suite importano `test` da `fixture.ts`. Prima di ogni scenario il fixture ripristina lo snapshot iniziale del servizio locale e azzera pagamenti, media ed errori email simulati. Il repository notifica la nuova proiezione al solo provider realtime di test dopo il commit. Ogni scenario continua a usare le applicazioni e le API operative reali, con identità e provider esterni isolati.

Il reset è una route di `tests/fixtures/individual-service.ts`, protetta dai due header fittizi del fixture e raggiungibile soltanto sul servizio locale avviato dal relativo comando Playwright. Non è importata né esposta dal servizio di produzione. `PIZZAOS_E2E_SERVICE_URL` identifica il servizio dedicato della configurazione, mentre client/admin conservano le proprie URL.

La separazione impedisce che una pubblicazione, un nuovo prodotto, una policy o un ordine di uno scenario cambino le precondizioni degli altri. Le configurazioni dedicate continuano a essere eseguite in sequenza dal gate.
