# Diagnostica Auth.js

Rischio critico per la riservatezza della diagnostica di autenticazione. Owner checkout-api. Issue 1P, 1S, 1T, 1W.

## Requisiti e accettazione

- Conservare i tipi Auth.js pubblici dalla versione installata e la causa `cause.err` sanitizzata. I nomi ignoti, messaggi, cookie, URL, query, header, token e valori liberi restano esclusi.
- Registrare la fase da un insieme chiuso di azioni Auth.js, distinguendo la verifica sessione interna e le azioni ignote; nessun percorso arbitrario.
- Eventi Auth.js dello stesso tipo, fase e causa nota mantengono l'impronta fra build con righe differenti. Errori ignoti conservano la discriminazione per frame; tipi e fasi diversi restano distinti.
- Non modificare la risposta Auth.js, le sessioni, i permessi o il comportamento commerciale. Il reporter resta best effort e nessun nuovo dato privato entra nelle etichette o nelle eccezioni.
- Verificare con fixture senza provider reali, test di sanitizzazione e reporter incluse modifiche di release e contaminazione. Riesame indipendente e specialistico prima dell'integrazione.

## Accesso ai log e diagnosi

Verificare il progetto backend tramite account autorizzati. La connessione Kremisi vede i tre frontend ma riceve 404 sul backend; le letture dei log restituiscono 403. Ripristinare la visibilità con il titolare del progetto e verificare una lettura filtrata per requestId. Le issue restano aperte fino alla riproduzione e alla prova sul pilota.

## Causa verificata per 1P, 1S, 1T e 1W

Tramite il pannello Vercel, correlati i quattro eventi del 23 dicembre alle richieste GET per `signin/google` e `signin/nodemailer`: il requestId dell'ultimo evento ha risposta 302. Auth.js 0.41.3 `lib/pages/index.js` rifiuta la pagina di signin quando è presente un provider con `UnknownAction`; i moduli PizzaOS inviano già POST. Il fixture reale riproduce entrambi i GET senza invii o accessi al database. Il solo `UnknownAction` su questi percorsi GET esatti diventa diagnostica info `auth_signin_method_not_allowed`. Risposta, redirect e controlli CSRF restano invariati. Ogni altro tipo, metodo o percorso conserva classificazione e visibilità. La finestra di una settimana dei log mostra 40 eventi `authentication` con questi due percorsi GET: 8 il 19 dicembre (1P), 24 il 20 dicembre (1S), 4 il 22 dicembre ora italiana (1T), 4 il 23 dicembre (1W). Ultimo requestId per ciascuna issue e release trovati in entrambi i sistemi. Gli eventi più vecchi restano da accertare. La connessione OAuth Vercel non vede il backend; l'account browser consente lettura.

## Riesame

Rischio critico. Il revisore indipendente ha individuato soppressione locale troppo ampia e fasi non distinte nel gruppo di errori ignoti; la stessa identità diagnostica ora governa entrambi i raggruppamenti. La validazione delle azioni segue la forma del percorso Auth.js. Il revisore specialista ha individuato rischi di frame falsi in messaggi multilinea, metadati `cause.err` e cause annidate arbitrarie. Sono stati corretti e coperti da fixture; il riesame finale non ha rilievi bloccanti. Verifiche locali e online registrate separatamente.
