# Diagnosi separata della segnalazione Sentry

Lettura del 5 dicembre 2026, solo consultazione. [PIZZAOS-BACKEND-14](https://kremisi.sentry.io/issues/165945816/) contiene un evento c7da0153cbe5433f8cc9fbaf6b1aef57, release efe4048e0ba5bcbec836a70ed58b2b7454e6ba66, ambiente test. GET /v1/pilot/stores/:id/loyalty, requestId b411db43-2e18-475f-b0bb-09f85ee429fc, HTTP 500 il 5 dicembre alle 10:43:06 CET. I runtime log Vercel correlati confermano internal_error/unexpected e durata 10033,56 ms. Frame sanitizzati index.mjs:15679:22 e :8604:30; il messaggio arbitrario dell’eccezione non viene conservato per scelta della diagnostica.

È una lettura del wallet fedeltà, distinta dal POST /groups/:id/quote che restituisce customization_changed/409 per l’extra obsoleto. I log della versione successiva 0cfa227a mostrano GET loyalty riuscita alle 10:56:10 CET, HTTP 200, 103,75 ms, requestId 1d8b0145-dce7-46d0-afe2-3c8e1af4bae8. Queste evidenze non determinano la causa del 500 né dimostrano che non possa ripetersi. Nessuna correzione backend ipotetica e nessuna risoluzione dell’issue sono state applicate. Il nuovo controllo del carrello non viene presentato come rimedio a quell’evento.

Accesso ai runtime log tramite pannello Vercel autenticato, dopo che i connettori avevano risposto 403. Nessuna credenziale, richiesta commerciale o configurazione è stata modificata per la diagnosi.
