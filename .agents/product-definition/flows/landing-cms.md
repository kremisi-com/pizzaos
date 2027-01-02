# Landing e CMS

F21 collega la [landing](../../../apps/landing/src/features/showcase/README.md), il [super admin](../../../apps/admin/src/features/site-cms/README.md), il [servizio](../../../services/checkout-api/src/site-cms/README.md) e la [registrazione per sede](restaurant-onboarding.md). Le [100 decisioni](../../design/2026-12-17-landing-cms/design.md) descrivono il lancio commerciale.

## Prima apertura pubblica

La landing pubblica usa il CMS di Produzione con segreto dedicato.
La registrazione conduce al gestionale pubblico. Il modulo Contatti mantiene
la validazione e salva il contatto senza emettere pass demo. La demo conserva il modulo e il POC.
Il salvataggio del contatto nel CMS di Produzione precede il rilascio del
pass per il POC Admin o Client del Pilot dedicato. Il pass non include il
recapito raccolto. Nessun menu viene inviato automaticamente. Il cookie
di assegnazione degli esperimenti usa un nome distinto sul dominio riutilizzato.
Nessuna conversione viene inviata alle proprietà di misurazione del Pilot.

## Asporto e domicilio nella home

Il titolo SEO, la descrizione, il sottotitolo comune della hero e le FAQ sono contenuti editoriali. Le varianti attive conservano titoli e pesi. In ciascuna la dicitura sopra il titolo e il confronto dei margini comprendono asporto e domicilio. Il ritiro al banco e le fasce esaurite sono spiegati nelle FAQ. La presentazione distingue i giri da confermare e le integrazioni in arrivo dalle funzioni disponibili.

Il JSON-LD della home usa la stessa pubblicazione della pagina. Ogni piano visibile riporta il proprio canone mensile per sede in euro, inclusi i centesimi. La lista d'attesa non è acquistabile. Se i prezzi sono nascosti o assenti dalla pagina, mancano anche le offerte strutturate. L'anteprima rimane esclusa. Nessuna modifica alle condizioni di acquisto, alle assegnazioni A/B o alle scritture CMS.

## Privacy Policy

Il link Privacy Policy del footer apre `/privacy` sulla landing anche senza sessione.
La pagina offre il widget gratuito di Iubenda per consultare sul sito lo stesso
documento del modulo. Se lo script non arriva, rimane il collegamento HTML al
documento originale. Il testo resta sotto il controllo di Iubenda e non viene
copiato nel CMS. Cookie Policy, consenso, moduli e POC mantengono il comportamento
precedente. La Sandbox rimane su invito e non espone questa pagina.

Il servizio del CMS riserva lo slug `privacy` come gli altri percorsi fissi.
Il salvataggio di una pagina tematica su quel percorso deve fallire senza
cambiare la bozza. Si applicano gli stessi controlli anche agli aggiornamenti MCP.

## Pagine Tematiche

In Sito e marketing il superadmin seleziona una delle otto pagine per asporto, ordini, forno, ordini online, consegne, delivery, intelligenza artificiale e marketing. Può cambiare indirizzo, visibilità, metadati, titolo, introduzione, sezioni, immagini, FAQ e pagine correlate. I titoli e le descrizioni delle funzioni devono rispettare il catalogo pubblicato. Le versioni storiche si aprono con pagine iniziali nascoste. L’anteprima nel frame mostra anche la pagina nascosta senza invio di moduli o indicizzazione.

Il salvataggio segue le regole F21 per l’intera bozza. Due campi disgiunti della stessa pagina si possono fondere. Sezioni, FAQ e riferimenti sono liste ordinate, ciascuna indivisibile in caso di conflitto. Un indirizzo duplicato dopo una fusione invalida la scrittura intera. Dopo perdita di risposta la rilettura confronta i soli campi modificati per ID. Lo storico ripristina la bozza senza pubblicare.

Solo una pubblicazione esplicita aggiorna insieme pagine, collegamenti nel footer e fra pagine, metadati, dati strutturati e sitemap. Un indirizzo sostituito o nascosto restituisce 404. Il pulsante di demo usa il percorso esistente. Nessuna assegnazione A/B sulle pagine. Le prove sono in site-cms.contract.test.ts, site-cms.test.tsx, seo-metadata.test.ts e landing-poc.spec.ts. La verifica online richiede una pubblicazione reale e la lettura degli otto URL.

## Capacità della cucina

In home dopo le difficoltà e prima della piattaforma la fascia 20:30 passa da 28 a 30 posti su 30. Sul telefono diventa indisponibile, le 20:45 vengono consigliate e selezionate, poi passano da 16 a 18 posti. Ripartenza dopo tre secondi, ultimo stato con movimento ridotto. Nessuna prenotazione, nessun dato di clienti reali. Catalogo e confronto esclusi.

Nel CMS il super admin controlla separatamente “Più pizze, meno caos. Anche il sabato sera.” (capacityStoryVisible) e la piattaforma (sections.capacity.visible). Tutte e quattro le combinazioni devono funzionare in anteprima e dopo pubblicazione. Versioni precedenti prive del campo mostrano la nuova storia senza cambiare la piattaforma. Nessuna riscrittura dello storico. Omissione e null non ammessi nei salvataggi completi. MCP mantiene i campi non toccati. Il servizio CMS salva una sola versione di bozza con il lock e la verifica dello snapshot esistenti, conserva modifiche disgiunte e rifiuta modifiche incompatibili. Pubblicazione vincolata alle due revisioni. Ripristino privato. Valgono le stesse regole di rilettura per esito incerto, blocco delle modifiche in corso e cambio editor. Verifiche in showcase.test.tsx, landing-poc.spec.ts, site-cms.test.tsx e site-cms.contract.test.ts.

## Percorso

- Il visitatore legge l’ultima pubblicazione. Nel catalogo può cercare per disponibilità e piano. Le conversazioni AI e la capacità della cucina usano dati locali. Si ripetono dopo tre secondi senza barra di riproduzione. Con movimento ridotto si vede la conversazione completa. La navbar affianca demo e prova gratuita. Contatti porta al modulo originale con recapito email o telefonico. La demo apre le due esperienze [POC isolate](poc-and-interface.md).
- La hero corrente occupa con la testata almeno una schermata e cresce se il contenuto richiede spazio. Senza immagine CMS mostra la dashboard, il telefono e la scheda di consegna originali al posto della simulazione. Titolo, testo e pulsanti restano quelli della variante pubblicata. Testi e azioni entrano gradualmente, le immagini appaiono in sequenza (dashboard, telefono, consegna). Con movimento ridotto gli elementi sono subito visibili.
- Il pulsante WhatsApp mantiene 18 px di distanza dai bordi destro e inferiore, oltre all’area sicura inferiore. A fine pagina i link legali restano sopra il pulsante.
- Una nuova sede può iniziare con Essential o Grow. Complete espone prezzo e lista d’attesa. Il confronto illustrato dei margini precede le schede. “Confronta tutti i piani” apre /confronta-piani con la tabella completa e il ritorno alle offerte, conservando gli UTM. In ogni categoria le funzioni principali vengono prima e quelle senza alcun piano già disponibile vanno in fondo, anche se il CMS le elenca per prime. La lista d’attesa di Complete da sola non sposta le funzioni incluse in Essential o Grow. Senza prezzi pubblicati la pagina restituisce 404.
- Il super admin prepara le modifiche, verifica l’anteprima e pubblica con entrambe le revisioni attese. Lo storico ripristina in bozza anche prezzi e varianti. Le condizioni già assegnate alla sede restano fissate. La hero conserva la variante originale opzionale. La home applica gli esperimenti a hero, AI e piani. Le altre illustrazioni riprendono la grafica precedente in ordine fisso. Il catalogo dedicato conserva i filtri e la propria variante.
- Le richieste di contatto, dimostrazione, catene e lista d’attesa includono la provenienza e le varianti quando disponibili. Il servizio salva il lead e notifica via email ogni nuovo inserimento, con un secondo tentativo se necessario. In Produzione pubblica il solo destinatario è info@pizzaos.app tramite SMTP del server. I dati del visitatore compaiono solo nel testo. Dopo esito SMTP incerto non si ritenta per evitare duplicati. Replay e conflitti non generano email. Un guasto email non annulla il salvataggio e non impedisce la demo. Il ricontatto è manuale e l’esportazione CSV è riservata al super admin. Un clic esterno senza modulo non identifica un contatto.
- Nella mail il destinatario legge su righe distinte il tipo di richiesta, il nome della pizzeria se compilato e il punto del sito da cui è stato aperto il modulo, se riconosciuto. Sorgente, mezzo e campagna compaiono singolarmente quando disponibili nell’attribuzione salvata. Se la revisione indicata è inesistente, la mail conserva i dati del modulo e omette l’attribuzione. Le varianti restano fuori dalla mail. Le prove in `notify-lead.test.ts` e `site-cms.contract.test.ts` verificano il testo inviato al servizio di posta simulato, inclusi tentativi ripetuti e dati mancanti.
- Il test iniziale distribuisce le varianti A e D della Hero con peso uguale. I conteggi per esperimento sono cumulativi. Visite e clic non sono visitatori unici. Dati di provenienza dichiarati dal browser, blocco degli script, ricaricamenti e più visite della stessa persona limitano l’interpretazione statistica. Usare un nuovo test per un’altra ipotesi e non sommare ricavi di esperimenti diversi. Il vincitore è scelto dall’operatore. Nessun aggiornamento automatico dei prezzi.

## Confini del lancio

Il catalogo presenta le disponibilità concordate per il lancio. La creazione degli ordini al telefono e al banco è un prerequisito operativo separato, definito nel piano della domanda. La Visualizzazione Operativa esistente gestisce già le comande. Restano separati l’inserimento da Ordini anche per date future, l’inserimento per oggi dalla Visualizzazione Operativa e la conferma automatica. Previsioni della domanda e assegnazione automatica dei rider non sono promesse in questa pubblicazione.

Le quote di verifiche 50, 200 e 500 e i crediti foto sono configurazione commerciale. I contatori e l’acquisto dei pacchetti, la restrizione di ciascuna funzione per piano, il cambio piano Stripe e il recupero a 90 giorni richiedono completamento nei servizi proprietari. I controlli online, le prove con provider e il consenso per la misurazione sono verifiche distinte dal collaudo locale.

## Operazioni editoriali da Codex

Il [contratto MCP](../../../services/checkout-api/mcp-pilot.md#accesso-editoriale-della-landing) consente al superadmin con consenso specifico di leggere e modificare bozza, immagini, storico e pubblicazione. Esclude contatti commerciali, note, autori e metriche. Non ereditano il privilegio le sessioni precedenti, Claude, ChatGPT o il client cliente. Riconnettere Codex con consenso esplicito. La perdita del ruolo o della sessione nega l'accesso.

Il servizio conserva revisioni e semantica del pannello. Campi disgiunti si fondono, conflitti sullo stesso campo e riordini concorrenti richiedono confronto. Ripristinare una versione non la pubblica. Prima di pubblicare confrontare tutte le differenze, incluse bozze di altri editor. In caso di timeout rileggere, mantenere la modifica locale e non riprovare con precondizioni aggiornate implicitamente. Prove in site-cms.contract.test.ts, mcp-oauth.contract.test.ts e mcp/registry.contract.test.ts. La verifica locale non certifica il collegamento OAuth reale.

## Recapito pubblico di PizzaOS

Nel footer compare PizzaOS. Il contatto iniziale e quello di riserva delle FAQ usano info@pizzaos.app, anche nel collegamento email. Lo stesso recapito serve per l’assistenza negli avvisi di inattività. Una pubblicazione personalizzata resta autorevole. Verificare che il sito pubblico non esponga marchio, indirizzo o link di Kremisi. Il servizio di recapito interno e i destinatari dei moduli restano separati.

Prima del passaggio verificare la ricezione del nuovo indirizzo. Il superadmin modifica solo contact.email tramite il CMS, con snapshot atteso. Verificare l’anteprima e pubblicare soltanto la modifica autorizzata con entrambe le revisioni attese. Se ci sono modifiche altrui non pubblicarle. Su errore o risposta incerta rileggere bozza e pubblicazione prima di riprovare. Non riscrivere lo storico.

### T024 — destinazioni

Sul pilota la registrazione di collaudo resta disponibile su admin.pizzaos.app.
La landing operativa richiede un binding di produzione approvato per registrazione
e anteprima CMS. I link demo sono separati e non determinano l’autorità di registrazione.
Una richiesta di dimostrazione resta un lead. Nessuna iscrizione automatica da demo.
La landing commerciale resta bloccata in assenza di attivazione. Prove locali
in destinations.test.ts, showcase.test.tsx e scripts/release-isolation.test.mjs.
[Contratto e limiti del preflight](../architecture/pilot-deployment.md#t024--contratto-di-separazione).

## F21 · Accesso alle due demo simulate in Sandbox

Su sandbox.pizzaos.app il modulo esistente con consenso è l'unico ingresso.
Non pubblica una seconda copia del CMS. Nessuna registrazione, profilazione,
email, attributo di campagna, né apertura diretta delle app. La landing
invia la richiesta al solo proxy del sito Sandbox. Solo dopo un 200 con
ok confermato emette due inviti vincolati alle rispettive origini, validi
dieci minuti. La sessione demo rimane sul singolo host. Un ingresso senza
invito e senza sessione valida riporta alla landing Sandbox. Un pass non
valido non crea alcuna sessione. La disconnessione chiude la sessione locale.

POST /v1/site/leads è l'unica scrittura persistente. Stessa transazione e
confronto idempotente del CMS, contatto conservato in pizzaos_sandbox.
Nessuna esposizione di elenco o note in Sandbox. Nessuna sincronizzazione
con il pilota. Campi obbligatori requestId, kind demo, name, contact, store,
message con conferma consenso. Campi ulteriori e null rifiutati. Dopo
timeout conservare il modulo e verificare lo stesso invio con l'ID iniziale.
Un conflitto non sovrascrive i dati. Nessuna scelta di demo senza risposta
confermata. Verifiche in sandbox-landing.test.ts, sandbox-api.test.ts e
sandbox-demo-web.test.ts. Per il rilascio seguire la procedura
[dedicata](../architecture/pilot-deployment.md#pubblicazione-manuale-delle-sole-demo-simulate).
