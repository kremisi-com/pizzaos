# Piano di implementazione per i caricamenti del client PizzaOS

Stato: implementazione autorizzata da Andrea dopo conclusione delle task precedenti; verifiche e rilascio sono registrati nel riesame dell'incremento. Le evidenze dell'analisi iniziale qui sotto conservano la propria versione e i propri limiti.

## Integrazione autorizzata

Andrea richiede implementazione del piano e successivo flusso standard di commit/push/migrazione/verifica di tutte le modifiche ancora da pubblicare. Approva l'icona account visibile ma disabilitata fino alla verifica della sessione e la CTA «Conferma e paga» senza cifra quando il totale non è ancora autorevole. Il loader già approvato viene preservato, inclusa la successiva revisione da 115 px senza testo visibile (`2f0fe6e3`). I nuovi contratti definitivi delle letture sono in `letture-coordinate/PUBLIC_CONTRACT.md`; sostituiscono le firme indicative del piano iniziale.

Andrea ha risolto la divergenza multisede emersa tra shell e schermata: senza draft valido si usa la sede ricordata, sempre entro il vincolo del dominio; un draft valido conserva la propria sede. I parametri delle altre pagine non cambiano significato. Il coordinatore risiede nella composizione; i port pubblici restano iniettati nelle feature. Le richieste economiche non sono memorizzate o ritentate automaticamente. Il controllo in background della stessa epoca conserva il componente utilizzabile; contesto assente, errore, cambio sede o marker storage restano bloccanti. Le operazioni protette attendono la verifica di una sessione conosciuta ma invalidata, scartando l'intento precedente se cambia epoca. Un pagamento già avviato mantiene il proprio tentativo. Un cambio effettivo di identità/permessi ritira dati e risposte della vecchia epoca.

## Base dell'analisi e limiti

Repository analizzato: `D:\Projects\github\pizzaos`, HEAD `3abb837775b1f61e7a55685722426fec16989819`, insieme al working tree presente. Sono state lette le istruzioni root/client, i README pertinenti, le decisioni e i flussi correnti F01, F04–F11, F14, F23; applicate le skill locali `spec-driven-development` e `repository-refactoring`. Le modifiche preesistenti a profilo, menu, documentazione, configurazioni e test non sono state modificate. Non sono stati avviati server, test, build, chiamate al pilota o misurazioni del database. I risultati storici nei README non sono nuove verifiche.

Il piano iniziale usava la struttura SDD richiesta dalla skill, conservata negli output della chat durante la sola analisi. Con l'autorizzazione all'implementazione è stato trasferito nel repository. `TASKS.md` e le quattro sottocartelle distinguono requisiti, contratti e disegno interno. Nella fase di analisi non erano stati eseguiti commit, push o deploy.

Durante l'analisi sono comparsi due commit da lavoro concorrente su profilo e preferenze (`e0741a0b`, `0cfa227a`); HEAD al controllo finale è `0cfa227a8a5f3eee8e69d8f47d1ce99f84c3662c`. La riduzione delle modifiche mostrate da Git dipende da questi commit, non da ripristini eseguiti qui. Il confronto dei file centrali di shell, tema, ordinazione individuale, checkout, gruppo e shell profilo non mostra differenze tra la HEAD iniziale e quella finale. Le evidenze sul percorso di caricamento restano applicabili; una futura baseline deve comunque registrare di nuovo SHA e working tree.

## Cause verificate sul codice attuale

| Evidenza locale | Conseguenza dimostrabile | Limite dell'evidenza |
|---|---|---|
| `src/composition/individual-ordering-shell.tsx:64–82`: `stores()` → selezione → `groupsApi.context(selected)`; a riga 100 restituisce solo «Caricamento del carrello…» finché manca il contesto | La schermata operativa non monta prima di entrambe le letture; la verifica della modalità individuale/condivisa è una dipendenza reale | Durata effettiva non misurata |
| `src/features/individual-ordering/components/individual-ordering-screen.tsx:164–203`: dopo il mount, `Promise.all(session(), stores())`; dal risultato aggiorna il carrello; un effect avvia `catalog(storeId)` | Seconda lettura sedi; catalogo ritardato anche dalla sessione, benché la sede possa essere già nota alla shell | Non prova un collo di bottiglia nel servizio |
| Stesso file: menu/carrello impostano `loaded` prima di attendere `orders()`; checkout lo imposta dopo | Lo storico NON è più una dipendenza del primo menu/carrello; resta un controllo di sicurezza del checkout | Eliminare questa attesa al checkout senza un controllo equivalente sarebbe una regressione |
| `src/composition/client-theme-provider.tsx:34–42`: lettura sedi e poi catalogo al mount, cambio pathname e revisione; pubblicazione della feature non evita l'avvio di queste richieste | Altro percorso di lettura degli stessi dati; il controllo dell'owner impedisce applicazioni inappropriate, non deduplica il trasporto | Eventi e scheduling determinano il conteggio reale |
| `src/composition/api/individual-api.ts` e `group-ordering-api.ts`: fetch `no-store`, factory distinte, nessuna deduplica applicativa di queste letture | Non esiste un coordinatore comune tra i tre percorsi | `no-store` va conservato sul trasporto; non equivale a vietare riuso controllato in memoria |
| `apps/client/app/ordina/{page,carrello/page,checkout/page}.tsx` montano shell separate; la shell usa key dipendente dalla vista | Il passaggio di route non conserva lo stato locale della schermata come un unico editor persistente | `BottomNav.tsx:97` usa già `router.push`; non è corretto attribuire tutto a un reload completo |
| `individual-ordering-shell.tsx`: ogni callback realtime aumenta `refreshVersion`; solo alcuni topic aumentano anche `contextVersion`. La schermata rilegge catalogo e ordini sulla versione generica; il tema incrementa la revisione per ogni segnale ricevuto | Invalidation ampia e possibilità di riletture non pertinenti; focus/storage possono aggiungere richieste | Il package realtime deduplica già revisioni e multiplexa il trasporto: non va descritto come assente |
| `persistent-group-screen.tsx:235–248,254–269`: rilegge il gruppo anche con `initialGroup`, poi il catalogo; lettura identità separata | Anche il ramo condiviso contiene una sequenza da coordinare; `initialGroup` non elimina il refresh | La funzione locale chiamata `poll` non prova polling periodico: qui è invocata dall'effect |
| `individual-ordering-screen.tsx`: catalogo protetto da flag `current`, storico realtime da `active`; `load()`/`reloadOrders()` non hanno la stessa protezione di generazione | Esistono difese parziali, da rendere coerenti su retry, cambio risorsa e sessione | Nessuna race riprodotta in questa analisi statica |

Sul primo ingresso individuale esistono tre call site indipendenti di `stores()` e due di `catalog()` considerando tema, shell e schermata. È una previsione strutturale, non un conteggio Network misurato: Strict Mode, segnali iniziali realtime e remount possono cambiarlo.

La catena dati attuale, esclusi rendering e rete server iniziale, è approssimativamente:

`sedi shell → contesto → mount schermata → max(sessione, sedi schermata) → catalogo`.

Il layout root svolge anche risoluzione host/modalità/identità prima di restituire la pagina. `ordering-host.ts` deduplica la lettura del dominio con `React.cache` nella richiesta server: questa capacità esiste già, ma non alimenta il catalogo operativo nel browser. Misurare separatamente il tempo prima dell'idratazione.

## Valori temporanei e protezioni già presenti

- `individual-checkout.tsx:191` forma il testo carta con `quote?.totalCents ?? estimate ?? 0`. In assenza di preventivo il pulsante è disabilitato: è un rischio di rappresentazione ingannevole, non evidenza che si possa addebitare zero. Il vero totale zero confermato dal servizio deve restare valido.
- `individual-ordering-screen.tsx:436` sceglie inizialmente destinazione/etichetta dell'icona account con sessione ancora `null`; prima della risposta può apparire il comportamento ospite. Lo stato «identità da verificare» deve essere distinto da «ospite confermato».
- `loaded` viene impostato anche nel catch di `load()`: un errore iniziale con `stores=[]` può convivere con «Menu non ancora disponibile», confondendo errore e assenza reale di sedi. Un errore globale può inoltre far scomparire il contenuto della shell pur avendo dati precedenti.
- `features/cart/components/individual-cart.tsx:23` attende già il catalogo della sede corretta prima di mostrare le righe. Preservare questa regola: niente ID tecnici, prodotti dichiarati rimossi o carrello vuoto mentre mancano dati.
- Il menu mostra nome e apertura solo se esiste `store`; il fallback logo PizzaOS quando manca/fallisce il logo è previsto dalle specifiche. Non eliminarlo come se fosse un dato fittizio.
- Il profilo corrente usa «—» per saldo/abbonamento non ricevuti. Non è stato osservato un saldo fittizio online. Se il riuso viene esteso a profilo/ordini, coprire letture, errori e salvataggi senza riscrivere le modifiche già presenti.

## Ipotesi da misurare, non cause accertate

Latenza/cold start API o database, payload catalogo, elaborazione server/serializzazione, proxy, JavaScript/idratazione, immagini/font e costo delle sottoscrizioni possono contribuire. Non risultano misure attuali per attribuire percentuali o promettere secondi risparmiati. Non pianificare indici SQL, nuove cache server, endpoint aggregati o librerie aggiuntive prima dei risultati. Nessuna consultazione online è stata svolta.

## Misurazioni iniziali e criteri osservabili

Primo incremento: riprodurre in build di produzione isolata, non usare tempi del dev server come baseline. Identico dispositivo, build, fixture, catalogo, rete e CPU prima/dopo. Scenari separati: ingresso freddo; menu → carrello → checkout → ritorno caldo; ospite/account; individuale/gruppo; host sede/pilota multisede; cambio sede; modifica ordine; ripresa tentativo; focus/reconnect e burst realtime; errore di ciascuna dipendenza. Eseguire almeno 20 ripetizioni per scenario prestazionale principale; pubblicare campioni, mediana, p95 e variabilità, senza aggregare freddo e caldo. Contare le richieste anche quando non terminano.

Rilevare navigation start o click route, shell visibile, fine verifica contesto, draft ripristinato, catalogo della sede pronto, menu/carrello utilizzabile, checkout pronto ai controlli richiesti. «Utilizzabile» esclude l'abilitazione economica finché mancano verifiche obbligatorie. Annotare inizio/fine e initiator delle richieste, byte, errore/status, dipendenze, numero di richieste per chiave e generazione; separare sottoscrizione/rinnovo da richieste dati. Misurare TTFB, LCP, CLS e lavoro sul main thread senza sostituire i tempi di task con i soli Web Vitals.

Correlare gli errori con `x-request-id` già inoltrato dal proxy. Per discriminare tempo rete, proxy, API e database servono log/tracce del servizio della stessa richiesta; non inferire durata DB dal solo TTFB. Se mancano tali span, prevedere un successivo incremento osservabilità di proprietà del servizio. Non raccogliere body, contatti, capability o segreti; HAR e schermate vanno sanitizzati.

Gate deterministici per gli incrementi 2–4:

1. Due consumatori simultanei della stessa risorsa e identità producono una sola richiesta in volo; il tema non aggiunge una seconda lettura catalogo.
2. Primo ingresso: una lettura sedi per generazione, una sessione, un contesto per sede/identità, un catalogo per sede; le riletture legittime dopo invalidazione sono conteggiate a parte.
3. Ritorno caldo a menu/carrello nella stessa generazione valida: contenuto riusato senza una nuova attesa dati a schermo intero e senza rileggere il catalogo per il solo pathname. Un contesto da riconciliare può bloccare le azioni, senza fingere una modalità individuale.
4. Catalogo e sessione partono appena note le loro vere dipendenze; il catalogo non aspetta la conclusione della sessione o il mount della feature. Lo storico non blocca menu/carrello; il checkout conserva il controllo sui tentativi pendenti.
5. Segnale `orders` non rilegge catalogo/tema in assenza di invalidazioni pertinenti; un burst della stessa revisione non crea richieste duplicate. Un'invalidazione arrivata durante la lettura non viene persa.
6. Zero ID tecnici, prezzi zero sostitutivi, falsi vuoti/indisponibilità e cambio account apparente durante le attese coperte dai test. Errore e risultato vuoto sono distinguibili.
7. Test di correttezza e sicurezza passati; nessuna regressione nel p95 a parità di scenario. Pubblicare il delta effettivo prima/dopo: un obiettivo numerico in millisecondi o percentuale sarà da concordare con Andrea dopo la baseline, non viene approvato qui.

Le stesse prove online andranno ripetute sulla versione effettivamente pubblicata, con rete/dispositivo e identità di test documentati. Un test locale con fixture non misura Neon, cold start Vercel o Stripe/Google reali. Il piano non autorizza deploy, acquisti o modifiche ai dati online.

## Ownership e architettura proposta

La composizione client possiede il coordinamento delle letture e la selezione del contesto, con un ciclo di vita superiore alle singole route. Le feature ricevono dati/stati e port pubblici; non leggono internals della composizione, né diventano proprietarie di una seconda cache. `@pizzaos/realtime` mantiene lifecycle connessione/revisioni; `@pizzaos/domain` mantiene i contratti di dominio; il servizio mantiene autorizzazioni, prezzi, riserve e transazioni. Nessun contenuto amministrabile viene spostato dal pannello al codice.

Albero target indicativo, da introdurre solo su richiesta di implementazione:

```text
apps/client/app/layout.tsx                   # monta provider operativo isolato dalla demo
apps/client/src/composition/
  ordering-data/                             # nuovo owner del ciclo letture operative
    index.ts                                 # entry pubblico app-local
    provider.tsx
    resources.ts
    README.md
  individual-ordering-shell.tsx              # adatta contesto e stati alle feature
  client-theme-provider.tsx                  # consuma identità/catalogo coordinati
  api/{individual-api,group-ordering-api}.ts  # trasporto pubblico già esistente
apps/client/src/features/
  individual-ordering/                       # draft, quote, tentativi e pagamento invariati
  group-order/                              # gruppo e quote con revisioni autorevoli
  cart/, menu/, identity/                    # presentazione e contratti pubblici
```

Il nome dei nuovi moduli è tecnico/proposto e non cambia titoli o etichette dell'interfaccia. Non occorre riscrivere le schermate né mantenerle tutte montate: il riuso delle letture ha un owner persistente, mentre draft e tentativi conservano i proprietari attuali. L'iniezione nelle feature deve preservare anche la vista `all` e gli adapter usati dai test, evitando import profondi tra feature.

### Riuso sicuro e invalidazioni

Memoria limitata alla singola istanza browser dell'app, nessun singleton server condiviso tra richieste e nessuna nuova persistenza locale di snapshot. Chiavi: ambiente/host e modalità, epoca di sessione, tipo risorsa, sede e gruppo quando pertinenti. `customer:self` non è una chiave sufficiente attraverso login/logout. Anche le risorse pubbliche vanno delimitate per host e visibilità; non presumere che `/stores` sia identico per ogni sessione. L'identità server iniziale può riempire solo identità/tema, non dichiarare pronto un catalogo o un permesso.

Stati distinti: iniziale, caricamento, pronto, aggiornamento con ultimo snapshot, errore con/senza snapshot, invalido. Il successo vuoto è un risultato esplicito, non il valore iniziale. Dati vecchi della stessa chiave possono sostenere presentazione già verificata; non autorizzano prezzi finali, scritture o accessi revocati. Cambio account/host/modalità/sede non mostra dati privati della chiave precedente. Su accesso revocato oscurare i dati protetti e invalidare; su semplice errore rete conservare contenuto pubblico/snapshot ammesso con stato di aggiornamento fallito.

La validità dipende da epoche, revisioni e riconciliazioni, non da una TTL inventata. Prima che la sottoscrizione sia affidabile, al ritorno focus/rete e dopo buchi di connessione segnare stale e riconciliare. Le azioni sensibili restano subordinate ai port autorevoli. Se serve un limite temporale aggiuntivo, misurarlo e sottoporlo alla scelta prevista, senza una promessa di freschezza arbitraria.

| Evento | Invalidazione / azione |
|---|---|
| `catalog`, `configuration` della sede | Catalogo e identità/tema pertinenti; invalidare quote se cambiano termini rilevanti, non il draft |
| `context`, `groups` | Invalidare e riconciliare contesto e gruppi. Mantenere l'ultimo snapshot noto fino al nuovo esito; il servizio valida atomicamente la modalità di ogni comando. Bloccare quando manca un contesto valido, dopo errore o cambio sede/marker; ritirare la vecchia modalità al nuovo snapshot |
| `orders` | Ordini dell'identità/sede pertinente e controlli pendenti checkout; non catalogo per default |
| `promotions`, `wallet` | Risorse commerciali pertinenti e quote dipendenti secondo i contratti correnti; nessuna perdita delle attivazioni congelate |
| `access`, 401/403 | Epoca autorizzativa e dati protetti da riconciliare/invalidare; rinnovare scope, non riproporre dati di altro account |
| Refresh senza segnali, reconnect/focus | Riconciliare risorse attive autorizzate con deduplica; includere sessione e contesto, perché possono essere cambiati |
| Storage cart/group/modifica | Rileggere marker/draft con helper esistenti, verificare contesto servizio; storage non autorizza un gruppo |
| Scrittura riuscita o esito incerto | Applicare risultato autorevole o invalidare la risorsa; esito incerto riconcilia lo stesso tentativo prima di retry |

Prima dell'implementazione completare la matrice con i topic/scope emessi effettivamente dal servizio; un topic sconosciuto nello scope corrente deve attivare riconciliazione conservativa, non essere ignorato. Revisioni sono stringhe opache: non ordinarle lessicograficamente. Riconoscere uguaglianza; per letture concorrenti usare generazioni/richieste e le revisioni di dominio quando previste.

La deduplica condivide solo letture equivalenti. Se un'invalidazione arriva durante la lettura, quella risposta non può segnare fresca la nuova generazione: programmare una sola rilettura successiva. Un consumer che smonta non annulla il lavoro ancora usato da altri. Abort è ottimizzazione; il controllo chiave/epoca/generazione è la garanzia contro risposte tardive. Le mutazioni, quote legate al draft e operazioni economiche non passano in una deduplica generica per URL.

## Incrementi e dipendenze

1. **Misurazione**: baseline e contratti osservabili, nessuna modifica funzionale. Owner composizione/test client; servizio solo se servono nuove tracce. Gate: riproduzione e conteggi confrontabili.
2. **Letture coordinate**: provider persistente, selezione coerente, sessione/sedi/context/catalogo condivisi tra shell, feature e tema. Catalogo anticipato appena la sede è validata; render della modalità sempre dopo il contesto. Owner composizione, con aggiornamento degli entry pubblici delle feature coinvolte. Gate: richieste deduplicate, dipendenze eliminate e comportamento invariato.
3. **Continuità e realtime**: riuso tra route, matrice invalidazioni, epoche sessione e generazioni, integrazione ramo gruppo e salvaguardie economiche. Owner composizione; realtime package solo se manca una primitiva generale dimostrata. Gate: navigazioni e race coperte, autorizzazioni e pagamenti preservati.
4. **Stati e verifica completa**: stato per risorsa, retry mirato, assenza di falsi valori e stabilità del layout; confronto baseline e documentazione. Owner feature/presentazione e composizione. Gate: prove locali complete e rapporto prima/dopo; prova online resta separata.

Le misure dell'incremento 1 guidano i successivi: se emerge un costo backend dominante, registrarlo e pianificare separatamente il lavoro del servizio invece di promettere che la sola deduplica lo risolva. Non migrare tutte le feature in un unico passaggio: iniziare da menu/carrello/checkout e tema, poi estendere a pagine senza catalogo proprio solo dove necessario per la continuità misurata.

## Invarianti da mantenere

- Una sede selezionata e un solo contesto operativo autorevole; nessun flash individuale prima di scoprire un gruppo, nessun secondo carrello selezionabile.
- Draft con scadenza, quantità, note, personalizzazioni, benefici e promozioni conservati; reset/acknowledge solo nelle transizioni confermate e per lo snapshot corretto. Draft modifica ordine e standard restano distinti.
- Sessione assente, errore di sessione e sessione non ancora letta sono stati diversi. Logout/login o revoca scartano snapshot privati precedenti; nessun cookie/capability/clientSecret in storage.
- Preventivo, stock, consegna, fasce, permessi, contributi pagati, prezzi congelati e saldo restano autorevoli nel servizio. Ogni variazione rilevante invalida il preventivo; dati equivalenti non richiedono un clic aggiuntivo.
- Tentativi incerti mantengono payload/account/idempotenza originali e impediscono nuovo invio; doppio clic e perdita risposta non duplicano ordini o addebiti. Non applicare cache alle scritture.
- Stripe Elements/3DS rimangono montati durante refresh e conferma; conferma ordine solo dopo esito autorevole. Contanti e totale zero verificato conservano il percorso attuale.
- Risposta A dopo cambio a sede/account B, vecchio retry dopo nuovo retry, unmount e invalidazione durante lettura non sovrascrivono lo stato corrente.

## Rischi e verifiche pertinenti

| Rischio | Prova necessaria |
|---|---|
| Cache sbagliata tra host/account/demo | Due sessioni e due sedi con risposte invertite; logout/login e 401/403; isolamento `/poc` |
| Risparmio di rete a costo di dati superati | Burst, invalidazione durante fetch, reconnect, focus e revoca; un solo refetch finale con snapshot corrente |
| Cambi sede incoerenti | Confrontare selezione shell/schermata/tema su draft valido, hint, query, storefront e fallback attuali; eventuale conflitto di precedenze va sottoposto ad Andrea |
| Draft o modalità persi tra route/schede | Menu→carrello→checkout→back, reload, storage negato, trasferimento con risposta persa, uscita/annullamento gruppo e modifica ordine |
| Checkout abilitato troppo presto | Storico/contatto/catalogo sospesi o falliti, tentativo incerto, prezzo cambiato in entrambe le direzioni, gruppo con contributo pagato |
| Pagamento interrotto dal refresh | Realtime durante carta/3DS, reconcile e risposta persa; stesso tentativo, nessun remount dei campi sicuri |
| UI «veloce» ma falsa | Campionare DOM durante ogni risposta differita; niente zero sostitutivo, vuoto, indisponibilità o accesso ospite presunto; retry recupera la sola dipendenza fallita |

Test di contratto nuovi: due consumer simultanei; ritorno caldo; retry concorrenti; risposte invertite; invalidazione nel mezzo; identità/host cambiati; risorsa vuota vs errore; mancata sottoscrizione. Verificare attraverso API pubblica e risultati osservabili, senza imporre Map, hook o libreria specifica. In una successiva implementazione SDD, l'agente dei test riceverà solo REQUIREMENTS e CONTRACT_DESIGN, non il disegno interno; qui non sono stati delegati test né implementazione.

Regressioni esistenti da riusare: `individual-cart.test.tsx`, `individual-draft.test.ts`, `shared-cart-bootstrap.test.ts`, `individual-recovery.test.tsx`, `operational-checkout*.test.tsx`, `individual-payment-live-update.contract.test.tsx`, `share-payment-live-update.test.tsx`, `persistent-group.test.tsx`, `client-palette.test.tsx`, contatti e modifica ordine. `cart-hydration.contract.test.tsx` riguarda il carrello demo: da solo non certifica l'operativo.

Gate locali previsti dalla root: `pnpm --filter @pizzaos/client lint`, `typecheck`, `test`, `build` (ognuno con il prefisso completo), `pnpm architecture:check`. Build con `PIZZAOS_BUILD_DIRECTORY` isolata. E2E con `pnpm exec playwright test --config <config>`: `playwright.checkout-alignment.config.ts`/`operational-checkout.spec.ts`, `playwright.group-ordering.config.ts`/`persistent-group.spec.ts`, `playwright.checkout-timing.config.ts`, `playwright.session-demo.config.ts`, `playwright.individual-cart.config.ts` e `playwright.store-client-palette.config.ts`, tutti presenti nel repository analizzato. Aggiungere conteggi network e risposte differite alle suite operative. Coprire profilo/ordini se migrati; non modificare test preesistenti per nascondere fallimenti.

## Documentazione e scelte ancora da approvare

Aggiornare con l'implementazione, dal proprietario verso l'alto: nuovo README delle letture; `src/composition/README.md`; README di individual-ordering, group-order, cart, menu e identity quando cambia il contratto; `apps/client/README.md` per architettura/comandi; flussi `customer-ordering-and-payment.md`, `group-ordering.md`, `identity-and-access.md` e tema in `store-configuration.md`. Aggiornare profilo solo se coinvolto, coordinandosi con le modifiche già presenti. `backend-observability.md` solo se cambia diagnostica; inventario/roadmap solo per copertura/stato realmente cambiati. Registrare requisiti → test → esito locale; separare verbale online con SHA, ambiente e limiti. Nessuna decisione tecnica deve essere registrata come approvazione di Andrea.

Questo piano non cambia nomi, titoli, date o etichette visibili. Prima dell'implementazione delle nuove rappresentazioni proporre ad Andrea copy e aspetto degli stati che richiedono una scelta UX; i requisiti già richiesti (nessun prezzo falso, errore/retry coerenti) restano definiti senza inventare il design. Se la centralizzazione fa emergere precedenze diverse della sede, fermare la parte dipendente e chiedere la regola da usare. D16/D31 restano fuori ambito e non vengono risolte dal lavoro prestazionale.

La pizza animata con otto tranci SVG/CSS non è approvata ed è esclusa dagli incrementi. Un eventuale loader richiede scelta separata e verifica accessibilità/movimento ridotto; non costituisce un criterio di ottimizzazione né sostituisce le misure.
