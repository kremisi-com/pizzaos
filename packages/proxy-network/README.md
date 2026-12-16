# @pizzaos/proxy-network

Client e admin usano lo stesso identificativo di rete dai proxy e dal rendering server, anche nel middleware Edge. Solo su Vercel, il chiamante passa gli header della richiesta e il segreto del proxy. Il modulo restituisce il solo digest HMAC dell'indirizzo di piattaforma valido. Non inoltrare header ricevuti dal browser, dati personali o credenziali al client. Per la telemetria del menu non generare questo identificativo.
