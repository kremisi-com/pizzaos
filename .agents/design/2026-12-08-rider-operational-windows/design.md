# Fasce promesse nel giro operativo del rider

Il servizio proietta la fascia promessa di ogni ordine assegnato nella vista autenticata del rider. L'app admin riusa il motore temporizzato del tester per suggerire l'ordine delle consegne pronte, preservando la precedenza delle consegne in corso. Il suggerimento usa stime in linea d'aria e parte dal dispositivo o dalla sede. Assegnazioni e partenza restano esplicite.

## Verifica locale

Passano le cinque suite mirate, con 52 test per proiezione, giro operativo, vista rider e regressione del tester. Due scenari Playwright con servizio isolato verificano assegnazione e riordino della lista dal GPS, gestione dei problemi e completamento canonico.
