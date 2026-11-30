# Riesame del carrello unico

## Approvato e implementato

Un solo carrello operativo per identità e sede; nessuna sospensione/riattivazione o selezione di carrelli paralleli. Conferma del trasferimento all’ingresso, uscita con individuale vuoto e rimborso personale prima dell’uscita, annullamento completo del creatore con ripartenza immediata e rimborsi consultabili. Identità alimentare stabile del gruppo, account informativo e nickname guest modificabile. Riordino confermato nel contributo corrente, con catalogo corrente e append idempotente.

Il recupero di trasferimenti persi, i conflitti login e le generazioni delle schede evitano composizioni nascoste, duplicati e ripristino di scelte dopo uscita/annullamento. Un tentativo individuale incerto blocca nuove conversioni, anche quando la risposta persa riguardava contanti. La guardia individuale è verificata anche dentro la transazione canonica, preservando il percorso gruppo fidato.

## Verificato localmente

- Servizio completo: 828 test passati, 22 saltati (suite PostgreSQL dedicate non configurate); typecheck, lint e build passati.
- Client completo: 352 test passati; regressioni finali mirate 79 passate dopo le ultime correzioni di recupero, generazione e tentativo contanti incerto.
- Build client isolata .next-single-cart-build, typecheck client/admin e lint client passati.
- Browser: nove scenari di persistent-group verificati; otto nel run corretto e il caso doppia scheda nella riesecuzione mirata dopo correzione di un selettore che includeva l’annunciatore Next. Verificate geometria e azioni a 320/390/1280px; conservate anche le regressioni del checkout gruppo a 375px.
- Architettura: confini e quattro test passati. Documentazione repository: tre test passati. Diff check pulito.
- La suite indipendente è stata avviata da requisiti/contratti con undici test rossi prima dell’implementazione; comprende ora tredici casi, inclusi replay di join dopo uscita e conflitto di payload. Riesame indipendente ha individuato e fatto correggere percorsi alternativi di rimborso, atomicità e recuperi client; verifica finale senza blocchi concreti residui.

## Dati test e limiti dell’evidenza

[Bonifica effettiva](development-cleanup/REVIEW.md): quattro gruppi non inviati annullati nel solo pizzaos_test, nessun pagamento coinvolto; verifica successiva con zero gruppi operativi e zero riserve di gruppo. Ripetizione in anteprima senza target. Credenziale temporanea eliminata, nessun segreto versionato.

Queste prove non attestano Stripe reale, scansione fisica del QR o collaudo completo online della nuova UX. La bonifica online dei dati è distinta dalla pubblicazione del codice. Il push sul ramo corrente segue il workflow repository; eventuali deployment automatici e relativi esiti non sono dedotti dai controlli locali.

La modifica parallela del logo sede è stata preservata nel commit c5721b6; non appartiene al perimetro di questo incremento. File generati Next dai test ripristinati senza modificare configurazioni di prodotto.
