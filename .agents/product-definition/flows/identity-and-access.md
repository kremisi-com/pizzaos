# Identità e accessi

Nel client operativo la sessione in attesa non equivale a ospite: l'icona profilo resta visibile ma disabilitata finché il servizio non determina la destinazione. Le letture condivise restano in memoria della singola applicazione/host, separate dalla demo. Cambio account o permessi e revoca ritirano snapshot e risposte tardive della precedente epoca. Un refresh della stessa identità conserva i campi pagamento montati. [Contratti e owner](../../../apps/client/src/composition/ordering-data/README.md).

Owner: `services/checkout-api` per Auth.js, sessioni e appartenenze; client/admin per pagine e proxy. Copre F01/F02, D04/D05/D07/D55/D57/D71/D72/D74/D76. La [demo](poc-and-interface.md) resta un percorso distinto dall'accesso operativo.

## Percorso operativo

La [verifica telefono](platform-integrations.md#verifica-del-numero-cliente) richiede SMS o WhatsApp per numeri nuovi e modificati. I numeri preesistenti rimangono utilizzabili come legacy. Il completamento salva dopo approvazione del codice e conferma, preservando ritorno e precondizioni originali.

Il [profilo cliente completo](customer-profile.md) estende telefono/preferenze con dati personali confermati, nascita completa, rubrica fiscale, coupon, piani e preferenze promozionali per sede. Email/metodi di accesso restano consultabili. Il completamento telefono usa il valore letto come precondizione e riconcilia gli esiti incerti; non riscrive un telefono modificato nel frattempo nel profilo. Queste capacità hanno implementazione e verifiche locali proprie, senza sostituire le evidenze online storiche sotto.

Il [carrello condiviso](group-ordering.md) consente creazione e partecipazione ospite con identità privata HttpOnly e nome generato modificabile. Account richiesto al pagamento e al creatore alla conferma finale; l'accesso collega la partecipazione esistente. Dopo perdita dei cookie si recuperano soltanto partecipazioni già collegate all'account. Nome e link invito non autorizzano il recupero dei permessi.

1. Il cliente compone il carrello senza account e accede con Google o magic link prima del checkout. Dopo Google o magic link, `/accesso/telefono` legge il contatto account: se manca richiede il telefono e attende il salvataggio prima del ritorno; se esiste riprende subito il percorso precedente. Vale anche per account esistenti senza numero. Un errore di lettura permette di ritentare senza mostrare un form basato su dati incerti; un errore di salvataggio conserva il numero digitato. Il draft del dispositivo viene riletto e rivalidato, senza sincronizzazione automatica su un altro dispositivo.
2. Il superadmin è configurato sul servizio e accede alla dashboard PizzaOS. Quando entra nella gestione operativa di una sede, una fascia indica il contesto e offre il ritorno alla piattaforma. Può continuare a creare sedi del pilota e autorizzare le email degli operatori. Il [percorso di onboarding](restaurant-onboarding.md) attribuisce al titolare la gestione operativa dopo il primo pagamento confermato. L'invito è un permesso, senza invio automatico di un messaggio di invito. L'operatore usa il normale login con quell'email.
   La fascia occupa l'intera larghezza sopra la sidebar e il contenuto. Sulla finestra desktop di riferimento (1634 × 946 px), il selettore della sede e i pulsanti «Ricarica sedi» ed «Esci» sono raggiungibili senza scorrere la sidebar. Il nome dell'account è omesso dal piè di pagina. Su finestre più basse la sidebar può scorrere per rendere raggiungibili le azioni. La fascia resta visibile quando la sidebar è compressa. [Verifica browser locale](../../../tests/e2e/operational-domains.spec.ts).

3. Gli operatori hanno permessi equivalenti sulle sole sedi assegnate. Il superadmin può operare su tutte. Il rider è abilitato separatamente per sede e non acquisisce permessi operatore.

   Nel Profilo il modulo «Invita un operatore» spiega che il collaboratore gestisce ordini, menu, magazzino e impostazioni delle sedi assegnate e ne consulta le statistiche. «Invita operatore» è accanto all'input email, con la stessa altezza; quando lo spazio non basta va a capo. La didascalia è associata al campo anche per gli screen reader. Permessi e modalità di abilitazione restano quelli del servizio.
4. Admin e rider condividono il deploy frontend, con ingressi, home e login per host. Ogni sessione usa cookie Secure/HttpOnly limitati all'host; autenticarsi nell'admin non autentica automaticamente il rider o la sede cliente.
5. Il servizio verifica sessione, appartenenza e assegnazione a ogni richiesta protetta; la sola visibilità di una pagina non concede accesso. Le mutazioni richiedono origine consentita; i proxy non inoltrano identità scelte dal browser e non memorizzano risposte/sessioni in cache.

Nella home operativa il cliente autenticato apre `/ordina/profilo` dall’icona utente in alto a destra sulla copertina fotografica, accanto al logo e sopra la card. L’icona usa lo sfondo bianco, il simbolo arancione primary e il bordo blu PizzaOS. La home non mostra nome account o logout. La pagina conserva le preferenze alimentari e offre il pulsante a larghezza piena «Effettua il log out». Il logout usa la sessione e il token CSRF del servizio e torna a `/accesso`; in caso di errore mostra un avviso e consente di riprovare. Anche gli ospiti vedono la stessa icona utente: il nome accessibile e il tooltip sono «Accedi» e il click apre il login. Il link testuale «Accedi» sotto il titolo non compare più. Il menu individuale apre `/accesso`; il menu di gruppo conserva il ritorno al carrello dopo il login. La sessione verificata dal servizio determina la destinazione profilo; in assenza di account si propone sempre il login. Copertura locale: `tests/e2e/customer-orders.spec.ts` (ospite e account autenticato) e suite client.

## Alternative ed errori

Nel pilota test, superadmin e operatori già abilitati collegano Codex o Claude con il proprio account e il consenso su Admin. I tool applicano i ruoli e le assegnazioni correnti. La concessione dell’accesso resta un’azione esplicita del superadmin separata dal contatto pubblico. [Demo commerciale via MCP](mcp-commercial-demo.md)

Per Codex, Claude e ChatGPT, la sessione temporanea del consenso OAuth scade dopo dieci minuti. Dopo la scadenza del token di accesso, il client può rinnovarlo senza ripetere il consenso finché la concessione e il token di rinnovo sono validi e la sessione Admin usata al collegamento è attiva. Il rinnovo ruota il token di rinnovo. Logout, revoca e perdita dei permessi impediscono di continuare a usare il collegamento.

Il superadmin può selezionare il consenso editoriale Codex dalla casella o dal testo associato. La casella è inizialmente deselezionata. Se la richiesta scade prima dell’apertura o durante la conferma, PizzaOS mostra la stessa pagina di errore senza form. Occorre riavviare il collegamento. Dopo la conferma valida la pagina finale sul callback locale è gestita da Codex.

Su Chrome il consenso Codex consente il ritorno solo allo specifico callback su `127.0.0.1` validato per quella richiesta OAuth. I controlli sull'origine del form e il callback registrato di ChatGPT restano quelli del contratto OAuth. La prova del contratto controlla la destinazione autorizzata nella risposta della pagina di consenso.

Nel profilo autenticato il cliente legge e modifica il telefono usato per i prossimi ordini: caricamento, salvataggio riuscito ed errore recuperabile sono espliciti. Il servizio salva esclusivamente sul proprio account; dati aggiuntivi o identità nel payload sono rifiutati. Le preferenze alimentari e il logout restano disponibili. Il profilo ospita anche i [dettagli fedeltà della sede](promotions-and-loyalty.md); sul pilota multisede il cliente può scegliere la sede. Dal checkout il collegamento mantiene quella corrente. Questo incremento copre contatto e wallet, senza estendere il perimetro aperto dei consensi D16/D31.

- Sessione assente: richiesta di accesso / HTTP 401; ruolo o sede non autorizzati: 403 (o 404 per risorse di una sede estranea sul sito ordini). La disattivazione del rider revoca letture e azioni.
- Guasto del servizio: nessuna shell riservata o modalità demo viene concessa come fallback. Configurazione runtime incompleta fallisce esplicitamente.
- Un sottodominio senza sede mostra sito non configurato. Callback Google e magic link devono tornare all'host autorizzato della sede; la configurazione canonica OAuth resta server-side. [Deploy](../architecture/pilot-deployment.md#sottodomini-delle-sedi).
- Il rider non riceve API di configurazione, analytics o dati Stripe. Il suo proxy ammette solo accessi e API rider; demo non disponibile sul suo host.
- L'ingresso demo sostituisce la sessione operativa sullo stesso host. Demo e dati locali non autorizzano chiamate alle API operative, né pagamenti Stripe.

## Collegamento Dot via ChatGPT

Nel pilota, un operatore apre il collegamento da ChatGPT, accede ad Admin e concede esplicitamente le funzioni MCP per una sola sede. Il consenso propone le sedi correntemente autorizzate e verifica di nuovo l'accesso al momento della conferma. Una nuova autorizzazione ChatGPT richiede una nuova scelta. Anche un superadmin usa Dot soltanto per la sede indicata e con i tool operatore.

Il bearer dura fino a 10 minuti. Ogni rinnovo riuscito ruota il refresh token e riapre la finestra di 7 giorni. Il collegamento scade comunque 30 giorni dopo il consenso. Letture e rinnovi falliti non riaprono la finestra. Per il recupero da un riuso o da una risposta persa dopo il rinnovo occorre un nuovo consenso.

Il logout Admin chiude la sessione web e lascia Dot collegato. Da `/oauth/mcp/connections`, «Collegamenti ChatGPT» permette di usare «Scollega» sulla singola concessione. Anche la revoca OAuth del client ritira la famiglia. Il writer canonico revoca i collegamenti interessati quando rimuove un permesso operatore o una sede. La verifica di ogni bearer e rinnovo rilegge account, stato della famiglia e permessi correnti. Una perdita rilevata in questa lettura è definitiva anche dopo il ripristino del permesso. Codex segue il proprio consenso e la sessione Admin.

[Prove di contratto PostgreSQL](../../../services/checkout-api/src/mcp/dot-oauth.contract.test.ts) · [Procedura di rilascio](../../../services/checkout-api/pilot-operations.md#rilascio-del-collegamento-dot).

## Verifiche e limiti

Accesso al profilo dalla home: [suite ordine individuale](../../../apps/client/src/test/individual-recovery.test.tsx). Logout nel profilo, ospite ed errore recuperabile: [suite profilo](../../../apps/client/src/test/profile-logout.test.tsx). Queste verifiche sono locali e non attestano un rilascio online.

[Auth.js/PostgreSQL](../../../services/checkout-api/src/auth-runtime.test.ts), [domini e autorizzazioni](../../../tests/operational-domains.test.ts), [proxy](../../../tests/individual-proxy.test.ts), [isolamento demo](../../../services/checkout-api/src/demo-access.test.ts), [sottodomini](../../../services/checkout-api/src/store-subdomains.test.ts), [browser domini](../../../tests/e2e/operational-domains.spec.ts). Le prove Auth reali richiedono il database locale dedicato; quelle browser isolate non certificano Google o email esterni. Profilo completo, consensi e condizioni commerciali restano nel perimetro aperto D16/D31.

Il passaggio telefono dopo accesso è coperto da `apps/client/src/test/contact-completion.test.tsx`, dall'uso del contatto nei checkout in `customer-contact-checkout.contract.test.tsx` e dal browser `playwright.checkout-profile.config.ts` (numero mancante, numero già salvato, modifica profilo e lettura da un altro contesto). Il provider Google/email esterno resta distinto dalla prova browser isolata.

Verifiche locali della modifica del 3 dicembre 2026: lint, typecheck, build client e controllo architettura riusciti; browser `checkout-profile` riuscito. La prima suite client completa ha passato 503/506 test; corrette due attese dei test al nuovo flusso e ripetute con esito positivo le suite contatti checkout (6), gruppo (44) e logout (2, senza modifiche). Passano anche completamento telefono/callback (5) e contratto HTTP contatti (6). Google/email esterni e conferma d'ordine online non sono stati rieseguiti. Il ripristino dello schema test è documentato separatamente nel [registro online](../../../services/checkout-api/online-deployment.md#ripristino-tabella-contatti-cliente--3-dicembre-2026).

## Frequenza delle richieste

L'API distingue traffico ordinario, accessi, integrazioni e webhook. La consultazione della modalità, della sessione e dello stato OTP rientra nel traffico ordinario. Le [quote configurabili](../../../services/checkout-api/README.md#limiti-http) precedono la gestione dell'operazione. Al superamento della soglia il servizio restituisce 429 e Retry-After. Dopo l'attesa, in caso di esito precedente incerto rileggere lo stato e conservare la chiave di idempotenza e le precondizioni iniziali. Nessuna quota sostituisce le verifiche di identità, firma o appartenenza alla sede.

Il menu resta pubblico. Per accedere come cliente via Google o email occorre dichiarare la maggiore età, anche al primo nuovo accesso di un account esistente. L’avvio è legato alla conferma e al flusso cliente. Il servizio registra la dichiarazione alla creazione della sessione senza importare date o dedurre consensi. Le vecchie sessioni prive di dichiarazione richiedono un nuovo accesso. Restano separati gli accessi operativi.

Per i link ai PDF prima della raccolta dei dati e la selezione del documento della sede valgono le [regole delle informative clienti](customer-profile.md#informative-clienti).
