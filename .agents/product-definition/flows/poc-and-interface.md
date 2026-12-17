# Accesso POC e interfaccia operativa

La presentazione iniziale dei caricamenti è unica nel layout: pizza centrata senza header/contenuto o messaggi visibili, firma e navbar nel viewport. I marker restano continui fra shell e catalogo; con dati validi i refresh non aggiungono una pizza o il normale messaggio connecting. Errori e retry restano visibili. [Regole e verifica dell’incremento](../../design/2026-12-05-unified-loading/design.md).

## Accesso alla demo

La chiave di sessione demo è derivata con scrypt dalla password e da un sale legato al segreto server. Una rotazione invalida i cookie demo precedenti. Il pass della landing ha una firma distinta. La prima pubblicazione della nuova derivazione richiede un nuovo accesso alle demo già aperte.

“Apri la demo” richiede nome, email, pizzeria e consenso. La città è facoltativa. POST a `/api/demo-request` valida il modulo e attende il salvataggio del lead prima di rilasciare i pass per i due POC. La prova del piano apre la registrazione della sede e la dimostrazione personalizzata apre il modulo commerciale. Il servizio verifica origine e pass destinato all'host. Il pass è valido dieci minuti e viaggia nel corpo del POST. Le richieste di contatto mantengono il loro flusso.

Cliente e operatore possono anche aprire direttamente `/poc` sul rispettivo dominio. Senza una sessione demo valida vedono la password dedicata e il collegamento all'area ordinaria. Dopo l'accesso vedono la demo esistente, con dati fittizi, reset e carta simulata. La sessione vale soltanto sull'host su cui è stata aperta. L'uscita revoca la sessione nel browser e apre l'accesso ordinario. Il rider usa il suo dominio operativo.

Una password errata torna a `/poc` con un errore. Se la password manca nella configurazione del servizio, il modulo è disabilitato. L'accesso ordinario da `/accesso`, il login demo precedente e le protezioni D72 rimangono disponibili. L'ingresso demo sostituisce la sessione operativa sullo stesso host. Usare una finestra privata per mantenere aperte entrambe le sessioni.

Senza credenziale valida il modulo non conferma il salvataggio e non consegna pass. Resta disponibile l’accesso manuale protetto da password. Un pass scaduto, alterato o destinato all'altro host non concede la sessione. [Verifica del modulo demo e delle due navigazioni](../../../tests/e2e/landing-poc.spec.ts).

Le verifiche comprendono [accesso manuale in Playwright](../../../tests/e2e/session-demo.spec.ts), [test del servizio](../../../services/checkout-api/src/demo-landing-handoff.test.ts) e [riscontri online per l'accesso dalla landing](../../../services/checkout-api/online-deployment.md#accesso-dalla-landing-del-23-novembre-2026). Il POC usa il checkout simulato. Catalogo, ordini, pagamenti e stati operativi delle viste ordinarie provengono dai contratti persistenti.

Il carrello demo carica dal proprio port le righe conservate nel browser dopo il caricamento iniziale della pagina, mantenendo coerenti markup server e prima resa client. Quantità, note e contenuto persistito restano conservati; il server non accede allo storage del browser. [Regressione di idratazione](../../../apps/client/src/test/cart-hydration.contract.test.tsx). Il carrello operativo persistente resta un flusso separato.

## Interfaccia operativa

Le superfici di ordinazione e il pannello Menu seguono [il flusso D79](menu-ordering.md). Foto statiche, sezioni, menu pubblicati, personalizzazioni e sconti per gli extra provengono dal catalogo persistente. La timeline e lo storico usano gli ordini reali e l'ordine con amici usa la raccolta persistente. La demo autenticata rimane disponibile con il proprio catalogo e pagamenti simulati.

Restano da collegare al prodotto le funzioni demo di recensione, abbonamenti, mappa GPS e le viste promozionali estese. Dashboard, magazzino, marketing e insight sono descritti nell'[inventario corrente](../flow-inventory.md).

### Sidebar admin e ripristino

L'operatore apre una voce della sidebar o una scorciatoia della Dashboard: la composizione admin aggiorna l'URL a `/operazioni/<sezione>` e visualizza la sezione corrispondente. Nella demo il prefisso è `/poc`. Ricaricando o aprendo direttamente quel percorso, viene ripristinata la stessa sezione dopo la verifica dell'accesso; avanti e indietro seguono la cronologia. Gli ingressi senza sezione conservano la Dashboard. Una sezione inesistente restituisce 404; le nuove pagine riusano le verifiche di sessione e host degli ingressi esistenti.

La sede selezionata nel pilota viene ricordata in localStorage. Prima di ripristinarla, l'app verifica che sia ancora tra le sedi autorizzate dal servizio per l'utente corrente. Una sede rimossa o non più accessibile viene sostituita dalla prima disponibile; senza sedi resta lo stato «Nessuna sede assegnata». Se lo storage non è disponibile, il cambio sede funziona comunque, senza persistenza. La demo conserva separatamente il proprio stato locale. La preferenza browser non modifica autorizzazioni o dati del servizio.

[Verifica browser di ricaricamento e cronologia](../../../tests/e2e/individual-ordering.spec.ts) e [test locali della navigazione e della preferenza sede](../../../apps/admin/src/test/admin-navigation.test.tsx). Le prove locali non attestano un rilascio online.

### Identità visiva condivisa (D81)

Admin, rider e client usano il kit ufficiale PizzaOS: pittogramma geometrico, sabbia `#DDB785`, arancio `#CF5430`, blu `#0A384F`, font Poppins distribuito dalle app. La variante scura dell'arancio sostiene testo bianco leggibile nelle azioni. Il nome e i contenuti della sede provengono sempre dal servizio. Admin privilegia densità e struttura; client superfici calde e uso mobile. Login ordinario e demo presentano lo stesso logo ufficiale; stato demo, errori e stati degli ordini restano riconoscibili.

Logo, pittogramma, varianti monocromatiche e pattern appartengono a `@pizzaos/brand`; il componente accessibile appartiene a `@pizzaos/ui`. Il pattern è decorativo e non copre controlli o informazioni. La foto della copertina resta decorativa, mentre il logo ha nome accessibile PizzaOS. Font non disponibile: fallback di sistema senza bloccare l'ordine; caricamento e verifica dei font locali sono separati dal funzionamento del servizio. Dettagli e prove locali nel [SDD di allineamento](../../design/2026-11-24-brand-alignment/design.md), senza estendere le precedenti evidenze online a questa revisione.

La barra demo occupa spazio nel layout e non copre logo o dati della dashboard. La sidebar conserva un comando di riapertura raggiungibile anche quando compressa; la navigazione continua a usare link con URL persistenti. [Verifica visuale e browser del brand](../../../tests/e2e/brand-alignment.spec.ts).

### Caricamenti del client

Andrea approva la pizza bold nella palette PizzaOS, con ingredienti circolari e diametro di 115 px: gli otto tranci si staccano e scompaiono in sequenza, poi ricompongono la pizza. Le attese iniziali di menu, carrello, gruppo, storico, profilo, promozioni e informazioni del locale usano una sola presentazione nel layout. Non compare una scritta sotto la pizza: il messaggio italiano già previsto resta accessibile come stato; l’illustrazione è decorativa, senza annunci per fotogramma. I pannelli già utilizzabili mantengono lo stato accessibile compatto senza aggiungere una pizza visibile.

Durante l’attesa bloccante la route non mostra header, hero, descrizioni, menu parziali o carrello vuoto temporaneo. La pizza è centrata nell’area del viewport sopra la navbar; la firma Powered by PizzaOS resta interamente visibile sopra la navigazione, anche su schermi corti, senza scroll. Lo stesso elemento grafico del layout rimane montato fra fallback route, shell e fasi della feature: contesto/sessione e catalogo non fanno comparire una schermata intermedia. Non si aggiunge una durata minima artificiale. Con movimento ridotto la pizza resta intera e ferma.

Le riletture con dati validi mantengono contenuto, draft e pagamento montati senza grafica aggiunta o messaggio ordinario di connessione iniziale. Vere interruzioni/errori conservano avvisi e recupero; un errore iniziale non resta coperto da una pizza perpetua. I pulsanti occupati e il pagamento sicuro mantengono i propri feedback e blocchi. Importi autorevoli, permessi, revisione e precondizioni delle scritture restano nel servizio. Le quote già pagate restano consultabili dai propri dati congelati anche prima del catalogo corrente.

Implementazione: [feature loading](../../../apps/client/src/features/loading/README.md). Verifiche locali: [contratto accessibile e rendering server](../../../apps/client/src/test/pizza-loading.test.tsx) e [catalogo lento nel browser](../../../tests/e2e/individual-cart.spec.ts), comprendente animazione, movimento ridotto, navigazione e rimozione dopo l'arrivo del catalogo. Non costituiscono prova di rilascio o prestazioni online.


## Acquisizione della landing dalle sedi (F21)

Andrea approva l'attribuzione del traffico dalle sedi e la misura del percorso visita → apertura modulo → richiesta demo riuscita, conservando testo e aspetto del footer. Il client apre direttamente l'origine canonica della landing con UTM: sorgente uguale all'hostname pubblico della sede disponibile; ingressi generici e demo restano distinti. `noopener` conserva la sicurezza della nuova scheda senza sopprimere il referrer; la policy invia soltanto l'origine fra domini.

La landing usa il page view del tag esistente ed emette `demo_form_open` e `generate_lead` per la dimostrazione personalizzata con UTM validi. Il secondo evento richiede la conferma del salvataggio del contatto; validazione fallita, errore di rete o risposta negativa non contano come lead. Un doppio invio durante una richiesta in corso non produce un secondo invio o evento. Gli errori Analytics non impediscono l'accesso al modulo o ai pulsanti demo; il caricamento tardivo del tag conserva gli eventi in memoria fino alla sua configurazione. Nessun dato compilato dal lead viene aggiunto ai parametri degli eventi, nessuna nuova persistenza e nessuna associazione fra identità cliente e visitatore landing.

Configurazione e consenso di Google Analytics/Iubenda restano quelli esistenti. Il checkbox delle policy del modulo non concede consenso Analytics. Query rimossa, blocco degli script e scelte di consenso possono impedire attribuzione o raccolta. Gli UTM descrivono una provenienza dichiarata nel link, non provano un'identità e possono essere modificati dal visitatore. I contatti registrati e le conversioni misurate non sono necessariamente uguali.

[Contratto del footer](../../../apps/client/src/test/powered-by.test.tsx) e [test del percorso landing](../../../tests/landing-acquisition.test.tsx) verificano localmente questi casi. L'eventuale impostazione di `generate_lead` come evento chiave e delle dimensioni personalizzate appartiene al pannello GA4. Ricezione online, impostazioni del consenso e contenuto effettivo dei report richiedono una verifica separata nella proprietà; nessuna nuova prova online è implicita nei test locali.
