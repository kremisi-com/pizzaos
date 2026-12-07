# Verifica della scelta del rider

L'admin conferma una scelta singola e il servizio commette assegnazione e stato insieme. La partenza manuale è esplicita. Il suggerimento usa il completamento canonico registrato, anche quando l'ordine di partenza differisce dall'ordine di completamento. Le scelte approvate sono riportate nel [flusso corrente](../../product-definition/flows/operations-and-delivery.md#scelta-del-rider-allavvio).

In locale passano 530 test admin, 756 test client e 2 scenari Playwright. La suite backend completa eseguita durante le build parallele ha registrato timeout. La ripetizione mirata in isolamento ha superato tutti gli 89 test di ordine, consegne e tracking su PostgreSQL 18. Il [contratto HTTP e PostgreSQL](../../../services/checkout-api/src/dispatch.contract.test.ts) copre autorizzazioni, preselezione, conflitto tra due connessioni e rollback forzato. La prova concorrente ha rilevato un 503 del controllo delle risorse prima della correzione. La verifica successiva osserva una sola partenza e un 409. Passano anche lint, typecheck, build di admin e servizio, confini architetturali e contratto schema locale.

Playwright usa geolocalizzazione e Google Maps controllati dal test. Le verifiche sul rilascio del pilota sono distinte dalla prova locale e il flusso su dispositivi fisici resta da verificare.
