- [x] **proposte** · inviti, compilazione, prova e verifica per sede
- [x] **canone** · condizioni private, scadenze, incassi e monitoraggio
- [x] **collaudo locale** · contratti, smartphone, regressioni e riesame
- [ ] **pilota** · distinguere esiti della coda, pubblicazione, riscontri online e verifiche reali

## Evidenze della candidata

Sul ramo codex/t016-proposte, base 8b02d202. I casi indipendenti coprono l’uso fuori sessione, il cambio di edizione, la concorrenza, il legame con sede e titolare, i rinnovi e il canone attivo. I test su PostgreSQL includono la perdita della risposta di invio, il cambio di IBAN tra rate, il limite sul totale iniziale, il pagamento con Stripe simulato e la pubblicazione. Riusciti i 21 casi sulle proposte e il percorso Playwright a 360 px con API simulate. Superati i controlli di tipo e lint dei moduli, i test Admin e i controlli dello schema dopo aver predisposto il ruolo di collaudo.

La revisione indipendente e quella specialistica non riportano blocchi residui dopo le correzioni. In particolare il link personale resta fuori dalla telemetria, la preselezione usa l’identificativo della sede, la verifica ricontrolla titolarità e decorrenza e la prenotazione della richiesta di pagamento considera la singola rata e le coordinate correnti. Il cambio di IBAN all’interno dello stesso ciclo è verificato solo per ispezione.

Nei tentativi locali della suite estesa sono avvenuti timeout nella pulizia degli schemi di ordinazione e nel percorso rider. Non sono state modificate soglie o aspettative. Esiti successivi nei controlli della richiesta di integrazione. Nessun invio esterno, incasso reale o verifica della visura. Restano valide le verifiche di T016 sui contenuti dei documenti.
