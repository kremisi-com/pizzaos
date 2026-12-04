# Identità e accessi

Owner: `services/checkout-api` per Auth.js, sessioni e appartenenze; client/admin per pagine e proxy. Copre F01/F02, D04/D05/D07/D55/D57/D71/D72/D74/D76. La [demo](poc-and-interface.md) resta un percorso distinto dall'accesso operativo.

## Percorso operativo

Il [carrello condiviso](group-ordering.md) consente creazione e partecipazione ospite con identità privata HttpOnly e nome generato modificabile. Account richiesto al pagamento e al creatore alla conferma finale; l'accesso collega la partecipazione esistente. Dopo perdita dei cookie si recuperano soltanto partecipazioni già collegate all'account. Nome e link invito non autorizzano il recupero dei permessi.

1. Il cliente compone il carrello senza account e accede con Google o magic link prima del checkout. Dopo Google o magic link, `/accesso/telefono` legge il contatto account: se manca richiede il telefono e attende il salvataggio prima del ritorno; se esiste riprende subito il percorso precedente. Vale anche per account esistenti senza numero. Un errore di lettura permette di ritentare senza mostrare un form basato su dati incerti; un errore di salvataggio conserva il numero digitato. Il draft del dispositivo viene riletto e rivalidato, senza sincronizzazione automatica su un altro dispositivo.
2. Il superadmin è configurato sul servizio; crea sedi e autorizza le email degli operatori da admin. L'invito è un permesso, senza invio automatico di un messaggio di invito. L'operatore usa il normale login con quell'email.
3. Gli operatori hanno permessi equivalenti sulle sole sedi assegnate. Il superadmin può operare su tutte. Il rider è abilitato separatamente per sede e non acquisisce permessi operatore.

   Nel Profilo il modulo «Invita un operatore» spiega che il collaboratore gestisce ordini, menu, magazzino e impostazioni delle sedi assegnate e ne consulta le statistiche. «Invita operatore» è accanto all'input email, con la stessa altezza; quando lo spazio non basta va a capo. La didascalia è associata al campo anche per gli screen reader. Permessi e modalità di abilitazione restano quelli del servizio.
4. Admin e rider condividono il deploy frontend, con ingressi, home e login per host. Ogni sessione usa cookie Secure/HttpOnly limitati all'host; autenticarsi nell'admin non autentica automaticamente il rider o la sede cliente.
5. Il servizio verifica sessione, appartenenza e assegnazione a ogni richiesta protetta; la sola visibilità di una pagina non concede accesso. Le mutazioni richiedono origine consentita; i proxy non inoltrano identità scelte dal browser e non memorizzano risposte/sessioni in cache.

Nella home operativa il cliente autenticato apre `/ordina/profilo` dall’icona utente in alto a destra sulla copertina fotografica, accanto al logo e sopra la card. L’icona usa lo sfondo bianco, il simbolo arancione primary e il bordo blu PizzaOS. La home non mostra nome account o logout. La pagina conserva le preferenze alimentari e offre il pulsante a larghezza piena «Effettua il log out». Il logout usa la sessione e il token CSRF del servizio e torna a `/accesso`; in caso di errore mostra un avviso e consente di riprovare. Anche gli ospiti vedono la stessa icona utente: il nome accessibile e il tooltip sono «Accedi» e il click apre il login. Il link testuale «Accedi» sotto il titolo non compare più. Il menu individuale apre `/accesso`; il menu di gruppo conserva il ritorno al carrello dopo il login. La sessione verificata dal servizio determina la destinazione profilo; in assenza di account si propone sempre il login. Copertura locale: `tests/e2e/customer-orders.spec.ts` (ospite e account autenticato) e suite client.

## Alternative ed errori

Nel profilo autenticato il cliente legge e modifica il telefono usato per i prossimi ordini: caricamento, salvataggio riuscito ed errore recuperabile sono espliciti. Il servizio salva esclusivamente sul proprio account; dati aggiuntivi o identità nel payload sono rifiutati. Le preferenze alimentari e il logout restano disponibili. Il profilo ospita anche i [dettagli fedeltà della sede](promotions-and-loyalty.md); sul pilota multisede il cliente può scegliere la sede. Dal checkout il collegamento mantiene quella corrente. Questo incremento copre contatto e wallet, senza estendere il perimetro aperto dei consensi D16/D31.

- Sessione assente: richiesta di accesso / HTTP 401; ruolo o sede non autorizzati: 403 (o 404 per risorse di una sede estranea sul sito ordini). La disattivazione del rider revoca letture e azioni.
- Guasto del servizio: nessuna shell riservata o modalità demo viene concessa come fallback. Configurazione runtime incompleta fallisce esplicitamente.
- Un sottodominio senza sede mostra sito non configurato. Callback Google e magic link devono tornare all'host autorizzato della sede; la configurazione canonica OAuth resta server-side. [Deploy](../architecture/pilot-deployment.md#sottodomini-delle-sedi).
- Il rider non riceve API di configurazione, analytics o dati Stripe. Il suo proxy ammette solo accessi e API rider; demo non disponibile sul suo host.
- L'ingresso demo sostituisce la sessione operativa sullo stesso host. Demo e dati locali non autorizzano chiamate alle API operative, né pagamenti Stripe.

## Verifiche e limiti

Accesso al profilo dalla home: [suite ordine individuale](../../../apps/client/src/test/individual-recovery.test.tsx). Logout nel profilo, ospite ed errore recuperabile: [suite profilo](../../../apps/client/src/test/profile-logout.test.tsx). Queste verifiche sono locali e non attestano un rilascio online.

[Auth.js/PostgreSQL](../../../services/checkout-api/src/auth-runtime.test.ts), [domini e autorizzazioni](../../../tests/operational-domains.test.ts), [proxy](../../../tests/individual-proxy.test.ts), [isolamento demo](../../../services/checkout-api/src/demo-access.test.ts), [sottodomini](../../../services/checkout-api/src/store-subdomains.test.ts), [browser domini](../../../tests/e2e/operational-domains.spec.ts). Le prove Auth reali richiedono il database locale dedicato; quelle browser isolate non certificano Google o email esterni. Profilo completo, consensi e condizioni commerciali restano nel perimetro aperto D16/D31.

Il passaggio telefono dopo accesso è coperto da `apps/client/src/test/contact-completion.test.tsx`, dall'uso del contatto nei checkout in `customer-contact-checkout.contract.test.tsx` e dal browser `playwright.checkout-profile.config.ts` (numero mancante, numero già salvato, modifica profilo e lettura da un altro contesto). Il provider Google/email esterno resta distinto dalla prova browser isolata.

Verifiche locali della modifica del 3 dicembre 2026: lint, typecheck, build client e controllo architettura riusciti; browser `checkout-profile` riuscito. La prima suite client completa ha passato 503/506 test; corrette due attese dei test al nuovo flusso e ripetute con esito positivo le suite contatti checkout (6), gruppo (44) e logout (2, senza modifiche). Passano anche completamento telefono/callback (5) e contratto HTTP contatti (6). Google/email esterni e conferma d'ordine online non sono stati rieseguiti. Il ripristino dello schema test è documentato separatamente nel [registro online](../../../services/checkout-api/online-deployment.md#ripristino-tabella-contatti-cliente--3-dicembre-2026).
