# Decisioni di prodotto

Questo è il registro canonico delle decisioni di alto livello. Aggiornarlo quando il proprietario del prodotto decide o modifica un punto; collegare ogni requisito e task dipendente all'ID di decisione. Non dedurre una decisione da mock, copy marketing o mera esistenza di un contratto. Le note di mancata pubblicazione nelle conferme datate descrivono il momento della decisione; per versione e prove correnti usare lo [stato corrente](current-state.md) e il [registro online](../../services/checkout-api/online-deployment.md). Una decisione non certifica un rilascio.

## Regola di blocco per progressive disclosure

Prima di pianificare o implementare una task:

1. Individuare il flusso in `flow-inventory.md` e leggere solo la relativa specifica.
2. Controllare in questa pagina le decisioni richieste da quel flusso.
3. Se una decisione **necessaria** è `APERTO` o `DA VALIDARE`, fermare la parte dipendente e segnalare l'ID, la scelta richiesta e le alternative concrete. Non inventare un default e non chiedere di nuovo punti già decisi.
4. Si può proseguire sulle parti indipendenti. Registrare la dipendenza nel piano della task come `Bloccata da: Dxx`.
5. Una decisione non necessaria alla task non blocca il lavoro: indicare il vincolo e rinviare la definizione alla specifica proprietaria.

Una task è sbloccata quando tutte le decisioni obbligatorie sono `DECISO` o `NON APPLICABILE`. Le decisioni di prodotto ancora aperte non si risolvono autonomamente durante l'implementazione.

Stati ammessi: `DECISO`, `APERTO`, `DA VALIDARE`, `RINVIATO`, `NON APPLICABILE`.

## Orientamento per area

Controllare le [regole sostitutive](#regole-correnti-che-sostituiscono-decisioni-precedenti), cercare gli ID Dxx citati nel flusso tra le [conferme](#decisioni-confermate) e le [scelte aperte](#decisioni-aperte-o-da-validare), poi verificare gli aggiornamenti pertinenti. Questi collegamenti indicano i punti di ingresso per area.

- Accessi e sede · [Verifica telefono](#verifica-telefono-e-integrazioni-della-piattaforma), [salvataggio configurazione](#salvataggio-automatico-della-configurazione-sede)
- Catalogo · [Tipi di prodotto](#cinque-tipi-di-prodotto-e-menu-sequenziale), [pubblicazione e prezzi](#menu-pubblicato-e-garanzia-dei-prezzi)
- Ordini · [Checkout](#riallineamento-del-checkout-operativo), [gruppi](#carrello-condiviso-e-pagamenti-per-quota), [consegna](#posizione-del-rider-in-tempo-reale)
- Clienti · [Tag e regole](#clienti-tag-e-regole-di-ordinazione), [profilo, marketing e piani](#profilo-cliente-marketing-e-piani-della-sede--4-dicembre-2026)
- Piattaforma · [Onboarding e canone](#onboarding-pizzerie-e-canone-pizzaos), [analytics](#data-warehouse-e-analytics--ai), [pilota](#coordinamento-e-collaudo-del-pilota), [rilasci](#deploy-automatici-da-main)

## WhatsApp diretto e alternativa SMS

Andrea conferma WhatsApp principale tramite Meta Cloud API e SMS tramite Twilio Verify, con account/mittente e costi PizzaOS. Il superadmin gestisce due integrazioni separate: «Meta WhatsApp» e «Twilio SMS». «Non ho WhatsApp» e «Non ricevi il codice? Prova via SMS» aprono SMS senza invio automatico; invio esplicito dopo i 60 secondi condivisi. Restano verifica per numeri nuovi/modificati e legacy utilizzabili. Questa scelta supera Twilio per WhatsApp nella decisione precedente; WhatsApp marketing resta rinviato. Credenziali, attivazioni, collaudi reali e nuove suite di test seguono in fasi successive; le suite esistenti vengono riallineate. [SDD](../design/2026-12-11-meta-phone-verification/design.md).

## Verifica telefono e integrazioni della piattaforma

Andrea approva verifica SMS o WhatsApp tramite Twilio Verify, con account/mittente e costi PizzaOS senza riaddebiti alle sedi. Obbligatoria per numeri nuovi o modificati; contatti preesistenti utilizzabili senza dichiararli verificati. Il superadmin gestisce separatamente verifica, Stripe ed email, con controllo comune per il passaggio a operativo. Test e produzione mantengono dati, credenziali e risorse provider separati. La struttura accoglierà altri provider, inclusa fatturazione, senza integrare Billy ora. Collaudi reali dopo configurazione delle credenziali. Il rinvio di WhatsApp marketing resta valido: qui viene introdotta soltanto la verifica del numero. [Flusso](flows/platform-integrations.md) · [SDD](../design/2026-12-11-phone-verification-integrations/design.md).

## Ordini avviati con Dot

Andrea approva Dot come primo canale cliente per ritiro e consegna in tutte le sedi pubblicate e ordinabili del pilota test. L'account PizzaOS si collega al momento di preparare il carrello. Il sito della sede riprende la bozza, raccoglie l'indirizzo e gestisce conferma e pagamento. Il primo incremento operatore consolida i tool esistenti e la verifica di copertura in CI. L'integrazione Muse segue in un incremento dedicato. [Flusso cliente](flows/customer-ordering-and-payment.md#ordini-avviati-con-dot).

## Foto AI dal menu pubblicato — 9 dicembre 2026

Andrea richiede **Genera con AI** anche nella scheda del prodotto pubblicato. L'anteprima resta privata. **Usa questa immagine** sostituisce la foto pubblica con un salvataggio esplicito, mantenendo gli ordini attivi. [Flusso](flows/menu-ordering.md#generazione-delle-foto-del-catalogo) · [Progettazione](../design/2026-12-09-foto-ai-menu-pubblicato/design.md)

## Clienti, tag e regole di ordinazione

Andrea approva una pagina Clienti per sede, tag liberi per segmentare le campagne e due impostazioni di ordinazione indipendenti. Blacklist richiede il pagamento online. Goldenlist rende visibili i prodotti riservati nel catalogo individuale. Il gestore imposta la visibilità nella bozza e la attiva pubblicando il menu. [SDD](../design/2026-12-11-customer-classification/design.md).

## Server MCP PizzaOS per le demo commerciali — 9 dicembre 2026

Andrea approva il collegamento per gli operatori già abilitati al pannello, inclusi i superadmin. Le scritture MCP sono ammesse su qualunque sede autorizzata del pilota test con ordini disattivati. Per la prova pubblica si usa una nuova sede con dati fittizi già presenti nelle fixture PizzaOS e ordini sospesi. [Flusso](flows/mcp-commercial-demo.md) · [Progettazione](../design/2026-12-09-pizzaos-mcp/design.md)

## Caricamenti di pagina unificati — 5 dicembre 2026

Andrea approva le sei anteprime: pizza centrale come unico contenuto durante l’attesa, senza header, hero o testi visibili di caricamento; navbar e firma Powered by PizzaOS interamente visibili. Su pagina utilizzabile nessuna pizza o normale messaggio di connessione sovrapposto. Approva la continuità fra fasi iniziali sequenziali e richiede implementazione, verifica e deploy standard. Le operazioni economiche e gli errori effettivi mantengono le proprie regole. [Flusso](flows/poc-and-interface.md#caricamenti-del-client), [SDD](../design/2026-12-05-unified-loading/design.md).

## Anteprima di pubblicazione con extra correnti — 5 dicembre 2026

Andrea approva una correzione separata, prima del deploy, dell'anteprima admin che rifiutava la bozza con firma extra precedente. L'anteprima deve mostrare gli extra correnti; salvataggio e pubblicazione restano espliciti, con revisioni e permessi verificati. [Flusso proprietario](flows/menu-ordering.md), [SDD](../design/2026-12-05-menu-publication-preview/design.md). L'approvazione non attesta un rilascio o il superamento dei gate.

## Stati durante i caricamenti del client — 5 dicembre 2026

Andrea autorizza l'implementazione del piano di ottimizzazione dopo la conclusione delle task precedenti, seguita dal rilascio standard delle modifiche non ancora online. Approva CTA carta disabilitata «Conferma e paga» senza cifra prima del totale autorevole e icona profilo visibile ma disabilitata finché la sessione non determina accesso/profilo. Loader e altri testi già approvati vengono mantenuti. [Flusso proprietario](flows/customer-ordering-and-payment.md#continuità-dei-caricamenti-operativi), [SDD](../design/2026-12-05-client-loading/design.md). L'approvazione non attesta il superamento dei gate o un deploy.

Nel pilota multisede Andrea conferma la sede ricordata quando non esiste un draft valido. Il dominio resta vincolante e un draft valido mantiene la propria sede; shell e schermata devono applicare la stessa precedenza, senza scegliere sedi non ammesse.

## Migrazione e verifica prima della pubblicazione — 4 dicembre 2026

Andrea richiede migrazione e verifica dello schema prima della pubblicazione, con blocco del deploy in caso di fallimento, e sceglie GitHub Actions con credenziale amministrativa solo nella CI e deploy coordinati. Inizialmente conferma l'approvazione del run nell'environment GitHub Production; nella successiva richiesta in chat autorizza la rimozione dell'approvazione manuale e il rilascio automatico dopo migrazioni e verifiche riuscite, senza cambiare il modo di fare commit e push su main. Il branch ammesso nell'environment resta `main`. Il servizio possiede DDL, verifica e privilegi; API/admin/client/landing della stessa SHA vengono preparati senza assegnare i domini e pubblicati dopo tutti i controlli. I deploy Git automatici dei singoli progetti sono disabilitati. [Procedura e recupero](../../services/checkout-api/pilot-operations.md#rilascio-coordinato-con-github-actions), [SDD](../design/2026-12-04-release-schema-gate/design.md). La configurazione dei segreti e la verifica del primo run cloud restano evidenze distinte dall'implementazione locale.

## Interazione dei chip ingrediente — 4 dicembre 2026

Andrea richiede spaziatura e allineamento più chiari nei chip: l'intero pulsante nome/freccia apre le modalità di preparazione, mentre la X resta separata e continua a eliminare l'ingrediente. Tasto destro e tastiera mantengono il comportamento esistente. [Flusso proprietario](flows/menu-ordering.md#preparazione-degli-ingredienti-e-suggerimenti-sul-pubblicato).

## Preparazione ingredienti e suggerimenti sul pubblicato — 4 dicembre 2026

Andrea approva valore abituale nel Magazzino e deroga nella ricetta del singolo prodotto, con modalità In cottura (default), Post cottura, A parte. Nessuna didascalia sul contenitore in Magazzino; nella ricetta menu dei chip da freccia accanto alla X o tasto destro. Anteprima con ricetta e parentesi solo per post cottura/a parte; allergeni dentro Dettagli e scelte. Sul pubblicato si modificano abbinamenti e impasto consigliato, escludendo scelte che condizionino il prezzo: impasto nascosto e aggiornamento rifiutato per pizze usate da Menu/Box. [Regole correnti](flows/menu-ordering.md#preparazione-degli-ingredienti-e-suggerimenti-sul-pubblicato).

## Generazione delle foto del catalogo — 4 dicembre 2026

Andrea approva la generazione da titolo, descrizione, ingredienti e dati pertinenti del prodotto salvato, oppure da una foto di riferimento, con presentazione pubblicitaria coerente. I colori della sede configurati dall'admin sono il default della scena; cibo e confezioni mantengono i propri colori. Tutti gli operatori autorizzati usano i crediti API condivisi. Una generazione rapida per volta sul prodotto, in background e recuperabile tornando alla scheda, restituisce un'anteprima: **Rigenera** richiede una nuova generazione, **Usa questa immagine** applica soltanto alla bozza, con pubblicazione ordinaria separata. Nessuna generazione massiva o scelta tecnica del modello nell'interfaccia. [Flusso proprietario](flows/menu-ordering.md#generazione-delle-foto-del-catalogo), [SDD](../design/2026-12-04-menu-image-generation/design.md).

## Checkout delle aggiunte — 3 dicembre 2026

Andrea approva il riepilogo immediato delle sole nuove aggiunte, il calcolo automatico del totale e una sola azione principale in fondo per confermare e pagare il delta, oppure confermarlo in contanti. Il ritorno al carrello resta secondario nell'intestazione; l'avviso sui prodotti già inviati diventa compatto e conserva l'annullamento della modifica. Un errore di verifica offre Riprova mantenendo le righe visibili. Questa scelta sostituisce la verifica manuale delle aggiunte, escluse dalla precedente decisione sulla verifica implicita del checkout. Non cambia le regole economiche o il recupero dei tentativi pendenti. [Flusso corrente](flows/customer-ordering-and-payment.md#modifica-ordine-nel-carrello). La conferma non attesta un rilascio online.

## Prezzo degli impasti gratuiti — 3 dicembre 2026

Andrea richiede di lasciare vuoto il prezzo degli impasti gratuiti, senza «Incluso», e mostrare soltanto i supplementi. [Flusso proprietario](flows/menu-ordering.md).

## Verifica implicita del checkout — 3 dicembre 2026

Andrea approva in chat accesso come unica azione per l’ospite, totale aggiornato automaticamente durante la compilazione e ricontrollo alla conferma finale con dati carta già presenti. Se il riepilogo coincide si procede nello stesso clic; qualsiasi variazione del totale, in aumento o diminuzione, richiede una nuova conferma. La regola vale anche per contanti e checkout finale dell’organizzatore gruppo, inclusi anticipi e residuo. Anticipi personali, aggiunte e POC conservano i flussi esistenti. Sostituisce il passaggio esplicito di verifica del precedente allineamento. [Flusso corrente](flows/customer-ordering-and-payment.md#presentazione-del-checkout-operativo), [gruppo](flows/group-ordering.md), [SDD](../design/2026-12-03-implicit-checkout/design.md). La conferma non attesta un rilascio online.

## Identificativi PizzaOS e caricamento del carrello — 3 dicembre 2026

Andrea richiede di eliminare dai dati del prodotto il riferimento alla piattaforma sorgente del menu e approva il prefisso sostitutivo `pizzaos`, compresi identificativi persistiti e nomi immagine/documenti collegati. Richiede inoltre la correzione del caricamento del carrello: il catalogo non ancora ricevuto non deve generare avvisi di prodotto rimosso o esporre ID tecnici. [Comportamento e casi limite](flows/customer-ordering-and-payment.md#presentazione-del-checkout-operativo).

## Telefono account e dettagli fedeltà nel profilo — 2 dicembre 2026

Andrea richiede che il telefono già inserito sia precompilato dopo l'accesso e che il requisito per confermare/pagare sia evidente quando manca. Conferma il salvataggio nell'account al checkout e la modifica dal profilo, estendendo il contatto per ordine D27/D50 senza cambiare gli snapshot storici. Richiede un checkout compatto per i coupon: saldo, regole e movimenti nel profilo; conferma che la scelta del premio resta nel checkout. [Contatti e casi limite](flows/customer-ordering-and-payment.md#presentazione-del-checkout-operativo), [fedeltà](flows/promotions-and-loyalty.md), [SDD](../design/2026-12-02-checkout-profile/design.md). La conferma non attesta un rilascio online.

## Regole correnti che sostituiscono decisioni precedenti

Le righe storiche conservano la scelta registrata all'epoca. Per i punti sotto si applica la conferma successiva; una sostituzione esplicita non è un conflitto ancora aperto.

| Ambito | Regola corrente | Parte superata e fonte |
|---|---|---|
| Aggiornamenti web | Neon Realtime, revisioni e ACL atomiche; nessun polling dati o SSE, rinnovi brevi ammessi | D40 e il trasporto SSE di D54; [SDD approvato il 30 novembre](../design/2026-11-30-neon-realtime/design.md) |
| Esecuzione automatica | Job durevoli Vercel Workflow ammessi prima del commit, nessun daemon continuo | Vecchia topologia del pilota; stesso SDD |
| Dati del menu nascosti | Bonifica selettiva di Scegli l'impasto/Scegli la pizza; storico acquistato immutato | Sottoscelta di eliminazione rimasta aperta in D86; stesso SDD |
| Navigazione cliente | Storico e checkout nelle route dedicate correnti | Precedente presentazione inline; [flusso corrente](flows/customer-ordering-and-payment.md) |
| Gruppo | Carrello unico, quote e contributi persistenti senza deadline del gruppo | Gruppo iniziale con deadline e selettore carrelli; [conferma carrello unico](#carrello-unico-operativo--30-novembre-2026) |
| Componenti Box/Menu | Entrambi basati sul catalogo, categorie nascoste conservano componenti | Box proveniente direttamente dal Magazzino; [flusso corrente](flows/menu-ordering.md#configurazione-box) |
| Notifiche ordine | Push facoltative post-invio con dispatch effettivo | Rinvio delle push operative in D68; [fonte corrente](flows/order-push.md) |

Perimetro della stabilizzazione: pilota sandbox a due sedi e venti sessioni. Non approva l'apertura commerciale e non risolve D16/D31. La conferma di uscita protegge modifiche admin non salvate, in corso o fallite; confermare l'uscita non promette un salvataggio riuscito. Il [riesame](../design/2026-11-30-neon-realtime/REVIEW.md) distingue implementazione e prove locali, provider e cloud.

## Modifica ordine nel carrello — 2 dicembre 2026

Andrea approva in chat che l'aggiunta prodotti apra il carrello nel contesto dell'ordine esistente: le righe già inviate sono visibili e non modificabili; soltanto le nuove aggiunte si compongono dal menu. **Annulla modifica ordine** esce dalla modalità e ripristina i prodotti del carrello standard conservati all'ingresso, senza mescolarli alle aggiunte né annullare l'ordine. Restano le regole economiche e temporali delle aggiunte già approvate: preventivo canonico, consenso e pagamento del delta, nessuna modifica alle righe acquistate. Il ripristino vale anche dopo la conferma riuscita delle aggiunte. [Flusso corrente](flows/customer-ordering-and-payment.md#modifica-ordine-nel-carrello), [SDD](../design/2026-12-02-order-modification/design.md). La conferma non attesta un rilascio online.

## Sfondi del carrello

Andrea richiede un fondo del carrello a tutta larghezza, la rimozione del rettangolo decorativo vuoto in fondo alla pagina e delle sfumature superflue. La pulizia visiva conserva il checkout fisso e lo spazio necessario a leggere i contenuti senza sovrapposizioni. [Flusso corrente](flows/customer-ordering-and-payment.md#persistenza-e-autorità-dei-dati).

## Riallineamento del checkout operativo

Andrea approva il 27 novembre 2026 il riallineamento di `/ordina/checkout` al carrello: intestazione e sezioni coerenti, totale e prossimo passo persistenti, alternative ritiro/consegna e carta/contanti visibili, feedback di verifica, invalidazione e dati mancanti. Preventivi, fasce, benefici, Stripe e recupero dei tentativi conservano i contratti operativi esistenti. L'approvazione riguarda il checkout individuale operativo, con verifica locale distinta dalla pubblicazione. [Flusso corrente](flows/customer-ordering-and-payment.md#presentazione-del-checkout-operativo), [SDD](../design/2026-11-27-checkout-alignment/design.md).

## Scelta data e orario nel checkout — 2 dicembre 2026

Andrea approva le tre opzioni **Appena possibile**, **Scegli orario**, **Orario flessibile - 3% sconto**, gli slot singoli e le coppie consecutive del calendario admin, e il pannello **Cambia data**. Il giorno corrente è la scelta iniziale; restano ordinabili le altre date del calendario. Appena possibile conserva il messaggio sulla prima fascia disponibile e conferma nella verifica del totale. Per la coppia flessibile il servizio assegna una delle finestre disponibili nella verifica, senza capacità aggiuntiva. Il 3% si applica ai soli prodotti, dopo coupon e premi ed è cumulabile; nel gruppo riguarda solo i prodotti ancora da pagare. Le risposte esplicite in chat risolvono base, cumulabilità e momento della conferma. [Flusso](flows/customer-ordering-and-payment.md#scelta-di-data-e-orario), [SDD](../design/2026-12-02-checkout-timing/design.md). La scelta non certifica un rilascio online.

## Decisioni confermate

| ID | Decisione | Stato | Fonte |
|---|---|---|---|
| D01 | Obiettivo: prima versione utilizzabile e testabile da una pizzeria pilota, con capacità fondamentali di ordini, pagamenti e dashboard admin. | DECISO | Risposta utente 2026-09-29 |
| D02 | Funzioni considerate indispensabili per la prima versione: ordini cliente, admin, gestione menu e scorte, marketing, consegne, ordini di gruppo e abbonamenti. I teaser non vanno realizzati per ora. | DECISO | Risposta utente 2026-09-29 |
| D03 | Il cliente può iniziare l'ordine senza autenticarsi; al termine, prima di completare l'ordine, deve poter accedere o registrarsi. | DECISO | Risposta utente 2026-09-29 |
| D04 | Metodi di accesso iniziali: Google e magic link, usando Auth.js. | DECISO | Risposta utente 2026-09-29 |
| D05 | Esistono ruoli operatore distinti, ma inizialmente tutti hanno gli stessi permessi funzionali all'interno della propria sede. | DECISO | Risposta utente 2026-09-29 |
| D06 | Prima versione senza catene. Menu, orari, prezzi e disponibilità sono configurati per singola sede. | DECISO | Risposta utente 2026-09-29 |
| D07 | Solo il superadmin PizzaOS può creare sedi e invitare operatori, per ora. | DECISO | Risposta utente 2026-09-29 |
| D08 | Il ristorante deve accettare l'ordine prima che entri in preparazione. | DECISO | Risposta utente 2026-09-29 |
| D09 | Alla prima versione i metodi pagamento includono carta e contanti, con contanti alla consegna o al ritiro. | DECISO | Risposta utente 2026-09-29 |
| D10 | Prima versione con rider propri. Il ristoratore configura area/raggio di consegna, soglie di distanza, costo minimo, costo di consegna e ordine minimo. | DECISO | Risposta utente 2026-09-29 |
| D11 | Punti loyalty accreditati a ordine completato; promozioni cumulabili; programma configurabile per singolo ristorante. | DECISO | Risposta utente 2026-09-29 |
| D12 | Ordine di gruppo autorizzato come incremento successivo all’ordine individuale completato e verificato; regole D21/D61-D63. | DECISO | Conferma utente 2026-11-05 in chat sequenza gruppo/fedeltà/notifiche |
| D13 | Gli insight AI sono rinviati a versioni successive. | DECISO | Risposta utente 2026-09-29 |
| D14 | Prima versione con analitiche semplici; BI e MLOps sono prospettiva futura, non da costruire ora. Metriche e definizioni confermate successivamente in D22/D59/D60. | DECISO | Risposta utente 2026-09-29; conferma metriche 2026-11-05 |
| D15 | Due mesi per nuova sede senza carta su Essential o Grow. Complete in lista d’attesa. CMS, catalogo e test gestiti nel super admin. | DECISO | La revisione della landing supera il rinvio del 2026-09-29. [Decisioni e perimetro](../design/2026-12-17-landing-cms/design.md) |
| D16 | Per il pilota valgono le [26 decisioni T016](#t016--pilota-reale). Verificare le condizioni di esercizio del flusso F24. | PARZIALE | Andrea, T016 |
| D33 | Pagamento carta: incasso al momento dell'invio dell'ordine; se il ristorante annulla/rifiuta, avvio del rimborso. Lo stato del rimborso deve essere tracciato e comunicato senza promettere accredito immediato. | DECISO | Risposta utente 2026-09-29 |
| D34 | Il timeout è calcolato dal momento di invio in base alla distanza dall'orario richiesto: ASAP o entro 30 minuti = scadenza in 5 minuti; oltre 30 e fino a 90 minuti = 10 minuti; oltre 90 minuti = 15 minuti. Alla scadenza senza risposta, ordine annullato e rimborso avviato automaticamente. | DECISO | Risposta utente 2026-09-29 |
| D35 | Se il cliente non risponde alla proposta per un articolo indisponibile, il ristoratore può solo attendere o annullare l'intero ordine e avviare il rimborso; non può accettare il resto con rimborso parziale in assenza di risposta. | DECISO | Risposta utente 2026-09-29 |
| D36 | Solo il cliente modifica il proprio ordine. Fino allo stato accettato incluso può aggiungere articoli o modificare note; ogni aumento totale richiede conferma e pagamento del delta. Non può applicare modifiche che riducono il prezzo né alterare le righe già inviate. L'inizio della preparazione blocca nuove aggiunte e modifiche alle note. | DECISO | Risposta utente 2026-09-29, estensione allo stato accettato richiesta il 2026-12-11 |
| D37 | Il cliente deve percepire un flusso continuo durante il login/signup alla fine dell'ordine. Carrello e selezione si conservano e il carrello deve sopravvivere al reload, usando persistenza locale; prezzi e disponibilità sono convalidati prima dell'invio. | DECISO | Risposta utente 2026-09-29 |
| D38 | Per un articolo indisponibile, ristorante e cliente comunicano via email o WhatsApp (non telefono). Se concordano un'alternativa, si annulla l'ordine originale; “Ripeti ordine annullato” ricrea il carrello senza l'articolo mancante. Il cliente può modificarlo e inviare un nuovo ordine con un nuovo pagamento. L'alternativa proposta non viene inserita automaticamente. | DECISO | Risposta utente 2026-09-29 |
| D39 | Se il ristoratore aspetta la risposta del cliente per un'alternativa, non c'è scadenza automatica; la dashboard admin deve evidenziare graficamente l'ordine in attesa. | DECISO | Risposta utente 2026-09-29 |
| D40 | SSE con polling di recupero per aggiornamenti senza reload della dashboard; stesso stato consultabile nel client (D54). | DECISO | Conferma utente 2026-11-05 |
| D41 | Riserve atomiche di stock/capacità durante pagamento, confermate all’invio; rilascio su abbandono/fallimento definitivo, annullamento o scadenza. Attesa alternativa senza limite secondo D43/D45 (D51). | DECISO | Conferma utente 2026-11-05 |

| D17 | Dashboard con nuovi ordini, countdown e attese evidenziate; soglie D34 invariate. Per il primo incremento niente escalation esterna automatica (D54). | DECISO | Conferma utente 2026-11-05 |
| D18 | Carta rifiutata: conservare carrello, riprovare o scegliere contanti. Esito incerto: verifica in corso e nessun secondo pagamento fino a risoluzione. Rimborso fallito: ordine annullato, avviso admin e ritenta. Contanti secondo D46. | DECISO | Conferma utente 2026-11-05 |
| D19 | Regole di modifica definite in D36. | DECISO | Dettaglio ordine e gestione modifiche |
| D20 | Se un articolo diventa indisponibile dopo l'invio, il ristorante contatta il cliente via email o WhatsApp; se non risponde, può attendere senza scadenza o annullare e rimborsare (D35/D39). Se concordano un'alternativa, l'ordine originale viene annullato e “Ripeti ordine annullato” ricrea il carrello senza l'articolo mancante; il cliente lo modifica e invia un nuovo ordine/pagamento (D38). | DECISO | Prenotazione scorte, accettazione, conflitti checkout |
| D22 | Cinque metriche del pilota e filtri temporali approvati; definizioni in D59/D60. | DECISO | Conferma utente 2026-11-05 in chat parallela |
| D23 | Primo incremento: raggio dalla sede e fasce di distanza con costo/minimo configurabili; fuori copertura proporre ritiro (D52). | DECISO (primo incremento) | Conferma utente 2026-11-05 |
| D24 | Fasce e massimo ordini per fascia configurabili per sede; ASAP prima disponibilità. Riserva temporanea durante pagamento, trasformata alla creazione ordine, rilasciata se abbandono/fallimento definitivo (D51). | DECISO (primo incremento) | Conferma utente 2026-11-05 |
| D27 | Dopo login mantenere carrello del dispositivo, senza merge multi-device. Nome/email account, telefono ordine, indirizzo solo per consegna (D50). | DECISO (primo incremento) | Conferma utente 2026-11-05 |
| D28 | Operatori con stessi permessi nella propria sede; tassonomia dettagliata ruoli rinviata e non blocca primo incremento (D55). | DECISO (primo incremento) | Conferma utente 2026-11-05 |
| D29 | Superadmin crea sede e invita operatori per email; ristoratore configura menu, ingredienti/scorte, orari e consegna tramite admin (D55). | DECISO | Conferma utente 2026-11-05 |
| D30 | Primo incremento con contatti manuali D54; successivo incremento email operative automatiche autorizzato dopo coupon/fedeltà verificati, secondo D68/D69. WhatsApp resta manuale. | DECISO | Conferma utente 2026-11-05 |
| D21 | Gruppo con organizzatore autenticato, invitati via link e nome senza account, contributi personali, chiusura e pagamento unico; dettagli D61-D63. | DECISO | Conferma utente 2026-11-05 |
| D25 | Coupon e fedeltà autorizzati dopo il gruppo verificato; configurazione admin, regole economiche D64-D67. Non cambiano il primo incremento a prezzi ordinari D53. | DECISO | Conferma utente 2026-11-05 |
| D42 | Carrello conservato 7 giorni dall’ultima modifica. Prezzi cambiati richiedono conferma; indisponibilità/slot persi richiedono correzione prima dell’invio (D50). | DECISO | Conferma utente 2026-11-05 |
| D43 | Mantenere riservate le risorse disponibili e la capacità dello slot mentre si attende senza scadenza la risposta del cliente via email o WhatsApp, finché il ristoratore non accetta o annulla l'ordine. Se si crea il nuovo ordine con l'alternativa, rilasciare la riserva dell'originale e convalidare nuovamente disponibilità e capacità del carrello nuovo. | DECISO | Risposta utente 2026-09-29 |
| D44 | Il cliente può annullare autonomamente mentre l'ordine è in attesa di accettazione; dopo l'accettazione contatta il ristorante via email o WhatsApp per chiedere l'annullamento. | DECISO | Risposta utente 2026-09-29 |
| D45 | Se il ristoratore attende senza scadenza una risposta e passa l'orario richiesto, l'ordine resta evidenziato e le risorse restano riservate finché il ristoratore non lo risolve manualmente. | DECISO | Risposta utente 2026-09-29 |
| D46 | Per un ordine rifiutato/annullato prima dell'evasione, il pagamento in contanti non richiede rimborso; il contante viene pagato al ritiro o alla consegna. | DECISO | Risposta utente 2026-09-29 |
| D47 | Il cliente può aggiornare le note dopo l'accettazione solo prima che inizi la preparazione; l'aggiornamento deve apparire in admin. | DECISO | Risposta utente 2026-09-29 |
| D48 | Persistenza del carrello guest in localStorage: conservare carrello, personalizzazioni, note, sede, modalità e slot, senza dati di pagamento. Non sincronizzare automaticamente il carrello su altri dispositivi. | DECISO | Risposta utente 2026-09-29 |

## Decisioni aperte o da validare

| ID | Decisione necessaria | Stato | Blocca almeno |
|---|---|---|---|
| D26 | Abbonamenti restano nel perimetro del prodotto; regole e collegamento checkout rinviati a incremento successivo (D53). | RINVIATO | Incrementi successivi promozioni/abbonamenti; non blocca ordine individuale a prezzi ordinari (D53) |


## Conferme del 2026-11-05

L'utente ha confermato tutte le sette proposte per il primo flusso completo di ordine individuale e pagamento. Queste decisioni sbloccano l'incremento; non risolvono le regole delle capacità rinviate.

| ID | Decisione | Stato | Fonte |
|---|---|---|---|
| D49 | Errori pagamento: carta rifiutata conserva carrello e permette retry/contanti; esito incerto blocca nuovi pagamenti; rimborso fallito mantiene ordine annullato ed è visibile/ritentabile dall'admin. | DECISO | Conferma utente 2026-11-05 |
| D50 | Draft guest 7 giorni dall'ultima modifica; mantenere carrello del dispositivo dopo login; nome/email account, telefono per ordine e indirizzo solo delivery. Cambi prezzo da confermare, indisponibilità/slot da correggere. | DECISO | Conferma utente 2026-11-05 |
| D51 | Slot e massimo ordini configurabili per sede; ASAP prima disponibilità; riserva temporanea stock e capacità durante pagamento, consolidata all'invio e rilasciata su abbandono/fallimento definitivo. Regole precedenti su attesa alternativa e annullamento restano valide. | DECISO | Conferma utente 2026-11-05 |
| D52 | Delivery iniziale per raggio dalla sede e fasce distanza, costo e minimo configurabili; fuori copertura proporre ritiro. | DECISO | Conferma utente 2026-11-05 |
| D53 | Primo incremento con ordine individuale a prezzi ordinari; coupon, premi e abbonamenti collegati successivamente dopo definizione delle rispettive regole. Gruppo resta rinviato secondo D12/D21. | DECISO | Conferma utente 2026-11-05 |
| D54 | Stato nel client; dashboard con nuovi ordini, countdown e attese. SSE con recupero polling. Contatti email/WhatsApp manuali; notifiche automatiche da specificare successivamente. | DECISO | Conferma utente 2026-11-05 |
| D55 | Superadmin crea sedi e invita operatori per email; ristoratore configura menu, scorte, orari e consegna da admin. Stessi permessi operatori nella propria sede. | DECISO | Conferma utente 2026-11-05 |

Nessuna raccomandazione delle sette proposte è ancora in attesa di conferma. Le scelte di prodotto non coperte restano nei rispettivi flussi.

## Conferme parallele del 2026-11-05: analytics e consegne

Queste scelte aggiungono incrementi al flusso individuale in lavorazione; non ne dichiarano completata l'implementazione. D57 introduce il ruolo rider con accesso ristretto, distinto dagli operatori equiparati di D05/D55.

| ID | Decisione | Stato | Fonte |
|---|---|---|---|
| D56 | Obiettivo di verifica: ambiente di test online condiviso, utilizzabile da cliente e ristoratore su dispositivi diversi, con dati fittizi e Stripe test. L'apertura a dati e pagamenti reali è successiva e resta soggetta a D16/D31. | DECISO | Approvazione utente 2026-11-05 in questa chat |
| D57 | Gestione consegne con elenco rider e assegnazione manuale dall'admin; includere subito un accesso essenziale per il rider limitato alle proprie consegne. Il cliente vede lo stato. GPS e ottimizzazione percorsi restano fuori da questo incremento. Il rider non eredita i permessi dell'operatore. | DECISO | Approvazione utente 2026-11-05, modifica esplicita alla proposta 2 |
| D58 | Consegna non riuscita: segnalazione con nota, ordine aperto ed evidenziato; l'operatore può riassegnarlo per un nuovo tentativo oppure annullarlo con le regole di rimborso già approvate. Nessuna chiusura automatica o penale. | DECISO | Approvazione utente 2026-11-05 |
| D59 | Analytics reali per sede: numero ordini completati; vendite come valore ordini completati inclusa consegna; valore medio degli ordini completati; numero annullamenti; prodotti più venduti per quantità negli ordini completati. Vendite non rappresentano utile o saldo degli incassi. Nessuna inclusione di mock o insight AI. | DECISO | Approvazione utente 2026-11-05 |
| D60 | Filtri Oggi, Ultimi 7 giorni, Ultimi 30 giorni e intervallo personalizzato nel fuso della sede. Vendite/ordini completati attribuiti al completamento, annullamenti all'annullamento. Esportazione esclusa da questo incremento. | DECISO | Approvazione utente 2026-11-05 |

La successiva D71 conferma i sottodomini operativi e la separazione dei database tra ambienti. Hosting, DNS e collegamenti del pilota test sono ora pubblicati e verificati: il 5 novembre 2026 l'utente ha autorizzato il rilascio client e la prova completa con Stripe test, 3DS ed email operative. Il [verbale online](../../services/checkout-api/online-client-verification.md) ne registra l'esito riuscito, distinto dall'approvazione di prodotto; resta la prova su dispositivi fisici distinti prevista da D56.

## Conferme del 2026-11-05: sequenza gruppo, coupon/fedeltà, notifiche

Approvazione esplicita dell’utente in chat: «Approvo tutto. Aggiorna il registro delle decisioni e procedi in autonomia con gli agenti e SDD nella sequenza proposta, avviando ogni feature dopo che la precedente è completata e verificata». L’utente chiede anche il motivo della scadenza: serve a terminare la raccolta delle scelte, distinta dallo slot di evasione; non avvia ordini o pagamenti.

| ID | Decisione | Stato | Fonte |
|---|---|---|---|
| D61 | Organizzatore autenticato; invito tramite link, anche scansionando il QR generato dallo stesso URL. Gli invitati entrano con nome senza account e modificano soltanto i propri articoli. Prima della chiusura l’organizzatore può rimuovere partecipanti o articoli. | DECISO | Approvazione utente 2026-11-05, proposta 1; QR richiesto in chat il 2026-11-25 |
| D62 | L’organizzatore sceglie una scadenza per la raccolta e può chiuderla prima; la scadenza chiude la raccolta, senza pagamento o invio automatico. Conferma e paga tutto l’organizzatore, carta o contanti; un indirizzo, uno slot e un ordine al ristorante con articoli identificati per partecipante. Pagamenti separati rinviati. | DECISO | Approvazione utente 2026-11-05, proposta 2 e chiarimento scadenza |
| D63 | Il gruppo non riserva stock o capacità durante la raccolta. Alla chiusura si verificano prezzi e disponibilità; l’organizzatore risolve i conflitti prima del pagamento. Dopo invio solo l’organizzatore gestisce modifiche/annullamento secondo le regole dell’individuale. | DECISO | Approvazione utente 2026-11-05, proposta 3 |
| D64 | Punti a ordine completato: inizialmente 1 punto per euro netto speso sui prodotti, arrotondato per difetto, esclusi consegna/mance. Nel gruppo i punti spettano all’organizzatore pagante. Saldo e movimenti persistenti per ristorante/cliente, senza duplicare accrediti. | DECISO | Approvazione utente 2026-11-05, proposta 4 e D11 |
| D65 | Premio iniziale 100 punti = 5 euro sui prodotti; rapporto punti e premi configurabili dal ristoratore nell’admin, nessuna scadenza punti nella prima versione. Punti impegnati nel checkout e restituiti su annullamento; nessun accredito su ordini annullati. | DECISO | Approvazione utente 2026-11-05, proposta 5 |
| D66 | Coupon percentuali/importo fisso configurabili nell’admin: validità, minimo spesa, prodotti ammessi, limite complessivo e per cliente. Nessun prezzo o sconto automatico AI. | DECISO | Approvazione utente 2026-11-05, proposta 6 |
| D67 | Promozioni cumulabili: percentuali in sequenza, poi importi fissi e premio fedeltà; solo prodotti, mai sotto zero, minimo spesa prima degli sconti. Coupon consumati all’invio e ripristinati su annullamento; limiti e saldo con controllo concorrente autorevole sul server. | DECISO | Approvazione utente 2026-11-05, proposta 7 e D11 |
| D68 | Email operative per ordine ricevuto, accettato, pronto al ritiro/in consegna, annullato ed esito rimborso. Stato sempre consultabile nell’app. WhatsApp manuale; push, SMS e messaggi promozionali rinviati. | DECISO | Approvazione utente 2026-11-05, proposta 8 |
| D69 | Email al cliente che effettua l’ordine, nel gruppo all’organizzatore. Errori visibili nell’admin con retry automatico senza bloccare l’ordine. Il test usa di default una lista di destinatari di prova. Il pilota può abilitare esplicitamente gli invii all’indirizzo di ogni account cliente che effettua un ordine. | DECISO | Approvazione utente 2026-11-05, proposta 9. Apertura del pilota richiesta dall’utente il 2026-11-23. |
| D70 | Sequenza vincolante: ordine individuale completo e verificato → gruppo completo e verificato → coupon/fedeltà completi e verificati → notifiche operative. Agenti SDD con test indipendenti dall’implementazione; avviare ogni feature solo dopo il gate precedente. Autonomia autorizzata senza ripetere conferme per queste scelte. D16/D31 e abbonamenti D26 restano rinviati. | DECISO | Istruzione esplicita utente 2026-11-05 |

Piano di coordinamento e verifiche: [sequenza incrementi](../archive/2026-11-05-sequential-increments.md). D53/D54 descrivono il primo incremento e non escludono quelli successivi ora approvati.

## Conferma del 2026-11-05: domini operativi e ambienti

| ID | Decisione | Stato | Fonte |
|---|---|---|---|
| D71 | `admin.pizzaos.app` e `rider.pizzaos.app` sono gli ingressi operativi distinti della stessa applicazione `apps/admin`, serviti dallo stesso progetto e deploy frontend per ambiente. Restano tre applicazioni e tre deploy frontend, con accesso, navigazione e permessi distinti per operatori e rider; le autorizzazioni sono verificate lato servizio. Cliente, admin e rider condividono il database del servizio nello stesso ambiente; test e produzione hanno database e credenziali separati. | DECISO | Conferma esplicita utente 2026-11-05 in chat sui sottodomini admin/rider |

Configurazione e separazione degli ambienti: [architettura del deploy pilota](architecture/pilot-deployment.md). D71 registra la scelta di prodotto; la pubblicazione effettiva di client, admin/rider e backend sul test è attestata separatamente dal [verbale online del 5 novembre 2026](../../services/checkout-api/online-client-verification.md). Non equivale all'apertura commerciale o alla verifica di tutti gli scenari su dispositivi fisici distinti.

## Conferma del 2026-11-05: POC autenticato nello stesso prodotto

| ID | Decisione | Stato | Fonte |
|---|---|---|---|
| D72 | Conservare POC e funzionalità reali nello stesso codice. L'accesso dedicato con `poc@pizzaos.app` e password demo apre il POC per quella sessione; gli altri utenti usano il prodotto reale. Il servizio verifica la sessione e impedisce qualsiasi operazione reale alla demo. Il POC usa dati locali fittizi, pagamenti simulati e reset. Nessuna identità fittizia entra nell'autenticazione reale. La password è opzionale e server-only; senza configurazione la demo è disabilitata. Il ramo locale `poc` è già incluso in `client`; non occorre un ulteriore merge. | DECISO | Approvazione esplicita utente in chat 2026-11-05: «ok, puoi procedere con l'implementazione», dopo proposta di modalità per sessione e accesso email/password dedicato |

Design e verifiche: [POC per sessione](../design/2026-11-05-session-demo/design.md).

## Conferma del 2026-11-20: errori e osservabilità backend

| ID | Decisione | Stato | Fonte |
|---|---|---|---|
| D73 | Gestione sistematica degli errori backend con classificazione HTTP, correlazione richiesta, log JSON sanitizzati comuni ad API/worker e Sentry opzionale per diagnostica tecnica. Problemi operativi e retry restano negli stati canonici visibili nell'admin. Implementazione con SDD e test indipendenti; nessun nuovo servizio a pagamento o deploy implicito. Attivazione del provider, alert, retention e prova online sono distinti dalla verifica locale; D16/D31 restano aperte. | DECISO | Approvazione utente 2026-11-20 in chat: «procedi con tutto quello che hai scritto usando sdd» |
| D74 | Demo libera dalla landing senza modulo. Pass temporaneo per ciascun POC e sessione isolata di D72. Prova e richiesta di dimostrazione personalizzata sono percorsi separati. | DECISO | Sostituisce il prerequisito del modulo del 2026-11-23. [Flusso](flows/poc-and-interface.md) |
| D75 | Settimana tipo per sede con fasce da un'ora iniziali 11–15 e 18–22, capacità 5 per fascia, modifica per giorno o copia settimanale. I bordi accorpano o dividono le fasce conservando i posti. Attivazione per tutte le sedi con tutela delle date già prenotate. Checkout individuale e gruppo condividono le finestre di ritiro e consegna, da oggi ai 13 giorni successivi, selezionabili fino alla fine se hanno posti; le fasce complete restano visibili e disabilitate. Le eccezioni per data sono separate. | DECISO | Conferme in chat del 2026-11-23. [Flusso](flows/customer-ordering-and-payment.md#calendario-e-capacità) |

Fonte corrente: [errori ed esercizio](flows/backend-observability.md); specifica tecnica: [SDD](../design/2026-11-20-backend-observability/design.md).

Nelle successive conferme dell'handoff Sentry del 20 novembre 2026 l'utente ha autorizzato la creazione di `pizzaos-backend` (Node.js/Fastify) nell'organizzazione/team `kremisi`, la verifica del collegamento, il login Vercel dedicato, la diagnosi del guasto corrente e il rilascio di backend/worker sul pilota test, l'alert email per nuovi errori/regressioni (team Kremisi, massimo ogni 30 minuti) e la risoluzione dell'issue di prova. Stato ed evidenze sono nel [verbale Sentry](../design/2026-11-20-backend-observability/SENTRY_VERIFICATION.md), senza upgrade automatici.

La scelta del 20 novembre di sospendere il worker e attendere il reset gratuito è conservata nel [piano archiviato](../archive/2026-11-20-restore-test-after-quota.md). È stata superata operativamente dall'upgrade Neon Launch eseguito dall'utente e dal ripristino del 23 novembre; il worker è stato fermato dopo il collaudo. Non esiste un'attesa corrente del reset del 1 dicembre. Per versioni ed evidenze vale il [registro online](../../services/checkout-api/online-deployment.md).

## Sottodomini del sito ordini

| ID | Decisione | Stato | Fonte |
|---|---|---|---|
| D76 | Il superadmin assegna una sola etichetta pubblica per sede nel Profilo. I sottodomini `*.pizzaos.app` usano lo stesso deploy client. Per ogni sottodominio assegnato il servizio identifica una sola sede e limita menu, ordini e gruppi. La pagina cliente della sede non mostra il selettore. | DECISO | Conferma utente del 2026-11-23. [Flusso](flows/customer-ordering-and-payment.md#sottodomini-delle-sedi) |

## Indirizzo di consegna nel client

| ID | Decisione | Stato | Fonte |
|---|---|---|---|
| D77 | Il cliente inserisce l’indirizzo di consegna in un campo di testo con autocompletamento di vie e civici oppure lo compila con «Usa La Mia Posizione». Il client ricava il punto dall’indirizzo ottenuto. | DECISO | Richiesta utente del 2026-11-23. Il 2026-12-03 Andrea approva il passaggio a Google Maps per gli indirizzi di consegna e la card nascosta con tastiera aperta. Il 2026-12-07 chiede la compilazione da GPS. [Flusso](flows/customer-ordering-and-payment.md#indirizzo-di-consegna) |

## Provider per la ricerca indirizzi

| ID | Decisione | Stato | Fonte |
|---|---|---|---|
| D78 | PizzaOS usa Geoapify per la ricerca dell'indirizzo della sede e per i suggerimenti degli indirizzi di consegna. Il gestore conferma la sede prima di salvare le coordinate. | DECISO | Conferma utente del 2026-11-23. [Requisiti sede](../design/2026-11-06-store-address/address-confirmation/REQUIREMENTS.md) |

## Menu operativo e percorso cliente

| ID | Decisione | Stato | Fonte |
|---|---|---|---|
| D79 | Il gestore configura bozze per sede e pubblica manualmente un menu. Il cliente usa la composizione e gli sconti sugli extra del PoC con foto statiche, allergeni e preferenze salvabili, incluso il flusso di gruppo e il post-ordine. La mancia è rinviata. Nel pilota, il menu da screenshot viene salvato in bozza prima della validazione del gestore. | DECISO | Conferme utente in chat del 2026-11-23. [Flusso](flows/menu-ordering.md) |
| D80 | Il catalogo distingue impasti, basi Rossa/Bianca, formati, topping, gusti e formule. Le pizze da gusto partono dalla ricetta inclusa; Simple, Wild e Savage partono tutte senza gusto predefinito. Il prezzo completo include impasto/base/formato standard, con differenziali per alternative e nessuna riduzione per rimozioni. Il frontend mantiene UX/UI del PoC. Il modello esplicito resta nello snapshot PostgreSQL; migrazione fisica relazionale esclusa da questo incremento. | DECISO | Conferme utente in chat del 2026-11-24. [Disegno](../design/2026-11-24-pizza-composition/design.md) |

## Decisioni che richiedono una ricerca o conferma esterna

- D31 — Obblighi legali/fiscali e gestione privacy per il mercato iniziale. Per il pilota si applicano [T016](#t016--pilota-reale) e le verifiche ancora aperte in F24.
- D32 — Pratiche correnti dei prodotti concorrenti: usare solo come input comparativo, mai come decisioni automatiche per PizzaOS. DA VALIDARE.

## Fonti e assunzioni da non confondere

- Risposte dell'utente in chat del 2026-09-29: fonte per D01-D16.
- Le pratiche di settore conservate nella [ricerca iniziale](../archive/2026-09-29-initial-research.md) sono esempi osservati, non policy PizzaOS.
- `ClientApiContract` e `checkout-api` attestano basi tecniche esistenti, non approvazione di ogni dettaglio di processo.


- Conferma utente in chat del 2026-11-05: fonte per D49-D55 e aggiornamento delle decisioni richiamate.

## Identità grafica admin e client

| ID | Decisione | Stato | Fonte |
|---|---|---|---|
| D81 | Allineare completamente admin e client al kit ufficiale PizzaOS fornito in external: logo geometrico, palette sabbia/arancio/blu, tipografia coerente, componenti e icone browser; incluse demo, accessi e area rider. Espressioni operative e ordinazione restano distinte. Attuazione tramite SDD, test indipendenti, verifica locale e commit/push; nessun nuovo rilascio online attestato da questa decisione. | DECISO | Conferma utente 2026-11-24: «ok procedi con tutto usando SDD», riferita al piano di audit del brand. [SDD](../design/2026-11-24-brand-alignment/design.md) |

| D82 | Semplificare Menu Admin secondo le grafiche approvate, con scheda destra per pizza oppure impasti/basi/formati, standard comuni a tutte le voci senza eccezioni, Pizza custom con nomi e regole liberi. Magazzino possiede Possibile extra/prezzo/dose; prezzi e scelte commerciali cambiano solo pubblicando. Disattivazione conserva formule. Client operativo riprende menu e dettaglio del POC con brand ufficiale; carrello e checkout persistenti restano. | DECISO | Scelte utente 2026-11-24 e piano approvato. [SDD](../design/2026-11-24-menu-editor-client/design.md). Verifiche locali e online distinte nel relativo REVIEW. |
| D83 | Unico ingresso Aggiungi prodotto con spunta Pizza derivata dall'identità esistente. Tutte le pizze ereditano gli extra abilitati nel Magazzino, indipendentemente da Pizza custom. Riclassificazione esplicita in bozza con riepilogo/conferma, conservazione dei contenuti e delle scelte specifiche; ricette incompatibili con gli standard e configurazioni non rappresentabili si correggono prima della conversione. I prodotti ordinari conservano gruppi facoltativi propri. Prezzi e dosi cambiano solo pubblicando, scorte correnti. | DECISO | Conferma utente 2026-11-24: «Procedi con tutte le proposte usando sdd». [SDD](../design/2026-11-24-menu-product-classification/design.md). |
| D84 | Rimuovere la creazione manuale dei gruppi di scelta da tutte le schede, comprese pizze, prodotti ordinari e creazione sede. Salse e aggiunte si gestiscono come prodotti tramite Abbinamenti consigliati o categorie dedicate. Gli extra automatici pizza e le scelte già configurate si conservano; queste ultime restano modificabili senza creare nuovi gruppi. | DECISO | Richiesta utente 2026-11-24: «Rimuovi da ovunque, le salse si possono aggiungere da \"Abbinamenti consigliati\" o da una categoria in più». |
| D85 | Rimuovere la sezione manuale allergeni dalle schede del Menu: allergeni e tracce di ogni pizza/prodotto derivano dall’unione degli ingredienti gestiti nel Magazzino. | DECISO | Richiesta utente 2026-11-24: rimuovere la tab; allergeni inseriti dai prodotti del magazzino ed ereditati dagli ingredienti. |
| D86 | Ricetta base usa una selezione multipla degli ingredienti, con una sola unità per ingrediente nella pizza. I controlli precedenti Scegli l'impasto e Scegli la pizza vengono rimossi dall'editor; l'eliminazione dei dati salvati resta da confermare. Le quantità numeriche non sono più modificabili nella scheda pizza; la configurazione dei componenti comuni è successivamente semplificata da D87. | DECISO | Richiesta utente 2026-11-24: multiselect in Ricetta base e impossibilità di selezionare più di una unità per pizza. |
| D87 | Rimuovere Basi e Ricette e dosi dal Magazzino dalla configurazione comune. La base è un ingrediente ordinario; ogni impasto associa una sola voce di Magazzino con selezione filtrabile e ogni formato determina la quantità da scalare da quella voce per pizza. Restano standard e supplementi; rimuovere le due frasi introduttive indicate dall'utente. Gli snapshot precedenti restano leggibili e la bozza conserva gli ingredienti della base standard, senza nuove quantità inventate. Sostituisce queste parti di D80/D82/D86. | DECISO | Richiesta utente in chat del 2026-11-24. [SDD](../design/2026-11-24-dough-stock/design.md). |

## Stabilizzazione e punto zero

Andrea richiede il carrello CLIENT funzionante con esperienza come il POC e Stripe sandbox. Il carrello operativo riprende la presentazione e i controlli del POC, mantenendo draft, preventivo e ordine operativi; il checkout usa Stripe Elements sandbox e il POC autenticato conserva pagamenti simulati. [Flusso corrente](flows/customer-ordering-and-payment.md#persistenza-e-autorità-dei-dati), [incremento](../design/2026-11-26-client-cart/design.md).

Andrea richiede la rimozione di **Salva configurazione** dal Magazzino e il salvataggio automatico al cambio di focus come nel Menu. Il [flusso configurazione sede](flows/store-configuration.md#salvataggi-concorrenti) descrive implementazione, errori e verifiche; Profilo e creazione sede mantengono il salvataggio manuale.

La richiesta utente del 25 novembre 2026 autorizza correzione dei problemi emersi, consolidamento dello stato corrente e archiviazione dei documenti superati, senza interferire con modifiche in corso. Il [disegno](../design/2026-11-25-stabilization/design.md) delimita la base isolata e la protezione dei salvataggi concorrenti. Non modifica D16/D31, non autorizza apertura commerciale e non attesta un nuovo deploy.


Su richiesta esplicita di Andrea, il Client operativo omette il nome del menu pubblicato, l’introduzione generica «Scegli dal menu»/«Scopri le proposte della pizzeria.» e il pannello «Allergeni e preferenze alimentari». Le preferenze restano gestibili dal profilo e gli avvisi restano sulle schede. La dicitura «Aggiornamenti in tempo reale» non viene mostrata; il meccanismo di aggiornamento rimane attivo. Comportamento corrente nel [flusso menu](flows/menu-ordering.md).

Su richiesta esplicita di Andrea, il Client operativo mantiene «Il menu» e rimuove il blocco introduttivo fino ai selettori preventivi di impasto/base inclusi. L’impasto si sceglie soltanto dopo aver selezionato un prodotto con identità pizza, nella sua personalizzazione; categorie e prodotti restano disponibili. Questa scelta sostituisce la selezione iniziale del menu prevista in precedenza. [Flusso corrente](flows/menu-ordering.md).

Su richiesta esplicita di Andrea, le schede del menu Client mostrano solo gli ingredienti sotto la descrizione, in forma minimale. Questa scelta sostituisce la precedente indicazione di mantenere gli avvisi alimentari sulle schede del menu; dettaglio e carrello conservano le informazioni alimentari. [Flusso corrente](flows/menu-ordering.md).

Su richiesta esplicita di Andrea, il dettaglio pizza omette la scelta di impasto e formato quando non vi è più di una opzione disponibile. Correggere inoltre il contrasto del testo nella scelta attiva/con focus. [Flusso corrente](flows/menu-ordering.md).

Andrea richiede per le card del menu client il prezzo in alto a destra allineato al titolo, la rimozione del pulsante + e l'intera card cliccabile per ridurne l'altezza. Il comportamento corrente e i casi limite sono nella [specifica del menu](flows/menu-ordering.md).

Su richiesta esplicita di Andrea, il dettaglio pizza operativo rimuove tutto il riquadro superiore, comprese anteprima, emoji e «La tua pizza prende forma qui.», mantenendo soltanto il ritorno al menu prima del nome della pizza. Rimuove inoltre «Informazione da verificare». Questa scelta aggiorna la presentazione prevista da D80/D82. [Flusso corrente](flows/menu-ordering.md).

Andrea conferma il pannello bianco con angoli superiori arrotondati per la CTA fissa del dettaglio pizza, al posto della sfumatura. Nel configuratore operativo il pannello si ancora al fondo senza il distacco della navigazione PoC, rispettando la safe area. [Flusso corrente](flows/menu-ordering.md).

La richiesta utente del 25 novembre 2026 aggiorna la gestione Magazzino di D85: la sezione **Allergeni** parte chiusa, senza suffisso né checkbox di verifica; le dichiarazioni sono verificate di default. **Contiene** e **Può contenere** usano multiselect filtrabili come nel Menu, senza card interne. [Flusso corrente](flows/store-configuration.md).

Andrea richiede di togliere la voce di Magazzino dell’impasto dall’elenco ingredienti e di gestire nell’admin un impasto consigliato per pizza, fra quelli del menu. Conferma che il consiglio è **solo indicazione**, senza preselezione; compare nella sezione Impasto soltanto se diverso dallo standard. Richiede inoltre di nascondere **Avvertenze del menu** nell’admin. [Flusso corrente](flows/menu-ordering.md).

Andrea conferma che gli extra abilitati nel Magazzino devono apparire subito nel menu cliente, senza pubblicazione, ed essere ordinabili con scorta «Da verificare» o positiva. Lo zero esplicito li nasconde. Questa scelta aggiorna la precedente gestione commerciale degli extra di D85. Prezzo e dose restano necessari; le scorte note rispettano le riserve e quelle ignote restano null anche al completamento. [Flusso corrente](flows/menu-ordering.md).

Andrea conferma che dosi ricetta mancanti, incluse dosi degli extra e quantità impasto, non devono bloccare pubblicazione o ordinazione. Si mantengono null senza consumi o riserve fittizi; ingredienti e allergeni restano presenti. Le scorte incidono sulla disponibilità cliente secondo la policy già scelta in Profilo; zero è esaurito, scorta null è non tracciata. Questa conferma supera il precedente obbligo di dose completa, compreso quello degli extra. Prezzi e riferimenti validi restano obbligatori. [Flusso corrente](flows/menu-ordering.md).

La richiesta di Andrea del 26 novembre 2026 aggiorna l’azione della card client: anche i prodotti diversi dalle pizze aprono la scheda prima dell’aggiunta. Il cliente conferma dal dettaglio generico; chiudere non modifica il carrello. [Flusso corrente](flows/menu-ordering.md).

## Cinque tipi di prodotto e Menu sequenziale

Andrea approva il 26 novembre 2026 Pizza, Panino, Prodotto, Box e Menu, scelti una sola volta tramite Aggiungi prodotto. Non è consentito cambiare tipo: supera spunta e conversione D83. Panino mantiene ricetta/rimozioni/extra come Pizza senza impasti e formati, con terminologia propria. Box conserva scelte dal Magazzino, quantità e ripetizioni, con creazione gruppi dal pannello, aggiornando D84.

Menu collega prodotti della stessa bozza in fasi ordinate, una scelta obbligatoria per fase: solo Pizza con ricetta, Panino e Prodotto; esclusi Box, Menu e Pizza custom. Prezzo fisso con variazioni positive/negative. Ricetta automatica, pizza con impasto consigliato o standard se manca e formato standard. Consigliato indisponibile senza fallback. Personalizzazione interna limitata a rimozioni degli ingredienti inclusi e note cucina. Dati precedenti classificati strutturalmente senza nomi. [Flusso proprietario](flows/menu-ordering.md#tipi-di-prodotto-panino-box-e-menu), [SDD](../design/2026-11-26-product-types/design.md). Nessun rilascio online attestato.

## Deploy automatici da main

Andrea autorizza il 26 novembre 2026 il collegamento Git e i deploy automatici del backend, con tutti i rilasci su main per ora, e chiede di pubblicare subito la versione corrente. Il progetto e gli alias esistenti restano quelli del pilota test. Il worker conserva lo stato fermo. Configurazione, controlli ed evidenze sono distinti: [architettura del pilota](architecture/pilot-deployment.md), [runbook](../../services/checkout-api/pilot-operations.md), [registro online](../../services/checkout-api/online-deployment.md).

## Permessi dell'organizzatore sui contributi altrui

Andrea conferma il 26 novembre 2026 che l'organizzatore può rimuovere articoli o ridurre quantità dei contributi altrui, conservandone personalizzazioni e note. Il client operativo non deve offrire l'editor di personalizzazione su quelle righe; conserva la personalizzazione del proprio contributo. La correzione allinea la UI ai permessi esistenti del servizio. Precisa D61/D63; [flusso corrente](flows/group-ordering.md).

## Conferma delle personalizzazioni obsolete

Andrea approva il recupero delle opzioni rimosse o esaurite con proposta locale, avviso e una sola **Conferma modifica** con prezzo corrente, senza ulteriori finestre o checkbox. Chiudere senza confermare conserva la riga originale; una scelta obbligatoria mancante richiede un'alternativa esplicita. Quote, revisioni gruppo, idempotenza e snapshot ordini restano autorevoli nel servizio. Il cambio di significato di un'opzione mantenendo lo stesso ID è esplicitamente escluso per ora. [Flusso corrente](flows/menu-ordering.md#recupero-delle-personalizzazioni-obsolete), [SDD](../design/2026-11-26-customization-recovery/design.md).


## Coerenza delle schede prodotto e personalizzazione Menu

Andrea conferma il 27 novembre 2026 che Panino deve usare struttura, sezioni espandibili, controlli e riepilogo della creazione Pizza, con sole opzioni pertinenti. Gli abbinamenti consigliati compaiono esclusivamente nelle schede prodotto, sotto Extra per Pizza e Panino, e sono rimossi dalla home e dalla vista menu. Nel Menu il comando pizza diventa **Personalizza Scelta**, a larghezza piena con colori migliorati; **Scelta Successiva** sostituisce Avanti, a larghezza piena con fondo bianco e bordo colorato. L'esclusione degli ingredienti nelle fasi è riservata a Pizza e Panino; i Prodotti ordinari conservano le note. [Flusso proprietario](flows/menu-ordering.md#schede-prodotto-abbinamenti-e-comandi-delle-fasi).


## Accesso allo storico dalla navbar

Andrea richiede di distanziare il pulsante Carrello dall’ultima categoria e di rimuovere dal fondo del menu la sezione «I tuoi ordini» con «Aggiorna ordini». L’accesso allo storico avviene dalla navbar inferiore; restano validi i collegamenti diretti agli ordini. [Flusso proprietario](flows/customer-ordering-and-payment.md#percorso-approvato).

Andrea richiede di rimuovere la stessa sezione «I tuoi ordini», incluso «Aggiorna ordini», anche dal fondo della pagina checkout. La conferma dell'invio mantiene l'accesso allo stato tramite «Segui l'ordine».


## Salvataggio automatico della configurazione sede

Andrea richiede il 27 novembre 2026 di rimuovere **Salva configurazione** da **Configurazione della sede**, salvando automaticamente ogni modifica come Menu e Magazzino. Il Profilo salva testi e numeri all'uscita dal campo, selezioni e azioni subito; conserva la conferma dell'indirizzo, le validazioni e le protezioni dai conflitti. Aggiorna la precedente esclusione del Profilo dall'autosalvataggio; la creazione sede resta esplicita. [Flusso corrente](flows/store-configuration.md#salvataggi-concorrenti).



Andrea richiede che ogni extra sia selezionabile al massimo una volta per prodotto, rimuovendo il contatore dal dettaglio Pizza e Panino e mantenendo Incluso/Escluso. La scelta aggiorna la precedente possibilità di ripetere gli extra; quantità delle righe e gruppi Box restano quelle previste. [Flusso corrente](flows/menu-ordering.md#gusti-e-formule-di-composizione).

Andrea richiede di rimuovere il pulsante extra accanto agli ingredienti escludibili delle schede Pizza e Panino: gli extra si aggiungono soltanto dalla sezione **Extra** già esistente. [Flusso corrente](flows/menu-ordering.md#gusti-e-formule-di-composizione).


## Carrello condiviso e pagamenti per quota

Andrea approva il 27 novembre 2026 la conversione automatica del carrello corrente tramite Ordine di gruppo, senza nome o scadenza richiesti. Account usa nome esistente; ospite nome alimentare generato e modificabile. Menu/Carrello seguono il gruppo attivo, con ritorno al carrello individuale senza cancellarlo. Inviti trasferiscono automaticamente righe della stessa sede. Pagina con testo richiesto, QR subito visibile, link/condivisione e partecipanti espandibili, senza menu/checkout o terminologia Raccolta.

Creazione/partecipazione ospite con capability privata; account richiesto ai paganti e al creatore alla conferma finale anche a saldo zero. Il creatore modifica integralmente scelte non pagate altrui; pagate bloccate. Accesso collega la partecipazione; perdita cookie recuperabile solo tramite account già collegato. Nome/invito non recuperano permessi.

Ognuno paga anticipatamente con carta la propria quota: prezzo e ingredienti riservati senza scadenza. Primo incasso mostra alla pizzeria «Ordine di gruppo ancora in corso», senza preparazione fino all'invio finale. Creatore copre residuo carta/contanti e consegna; coupon/premio solo su prodotti non pagati, punti al creatore. Anticipi sotto minimo provider nel residuo; residuo sotto minimo saldato in contanti. Nessuna scadenza automatica per anticipi; rimborso su richiesta.

Prima invio rimborsano pagante e pizzeria, non creatore per quote altrui. Rimborso elimina scelte/partecipazione invitato, libera riserve e richiede nuovo ingresso nel gruppo (non logout account); creatore conserva ruolo. La pizzeria rimborsa per quota o intero con azioni dirette. Dopo invio rimborso monetario conserva comanda/cronologia e torna al finanziatore effettivo. Annullamento completo restituisce tutti i pagamenti. Aggiorna D61–D63, D64/D69 e i permessi del 26 novembre. [Flusso](flows/group-ordering.md), [SDD](../design/2026-11-27-shared-cart/design.md).



## Pagina Ordini cliente del 27 novembre 2026

Andrea approva una pagina Ordini dedicata, con UI/UX ripresa dal POC e dati reali. Include storico, avanzamento e azioni già supportate dal servizio, con riordino nel carrello operativo. Tracking GPS, feedback e centro notifiche restano fuori da questo incremento. [Flusso corrente](flows/customer-ordering-and-payment.md#pagina-ordini-cliente); [SDD](../design/2026-11-27-customer-orders/design.md). Nessuna pubblicazione online attestata dalla decisione.

Andrea richiede che nelle schede Ordini operative la data e ora sostituiscano il codice nell’intestazione, senza ripeterle sotto i prodotti: `2 dicembre 2026 - 16:43`. Il codice completo resta nei dettagli sotto «Codice Ordine:», su una nuova riga.

Andrea approva il 3 dicembre 2026 l’anteprima dello storico operativo con stato sotto il totale nella colonna destra e «Riordina» come azione solo testo senza bordo, in colore secondary, sulla stessa riga di «Vedi dettagli». [Flusso corrente](flows/customer-ordering-and-payment.md#pagina-ordini-cliente).

## Creazione Menu nella scheda condivisa

Andrea approva il 27 novembre 2026 la creazione Menu nella stessa scheda a pagina intera di Pizza e Panino: sezioni espandibili per tutte le fasi, riepilogo della scelta nelle sezioni chiuse, avanzamento automatico dopo la selezione e riapertura senza perdita di dati. La personalizzazione è interna alla scelta, con rimozioni solo per Pizza/Panino e note per gli altri prodotti. Il riepilogo fisso abilita Aggiungi al carrello quando tutte le fasi sono complete. Gli abbinamenti sono quelli del Menu completo, dopo le fasi e prima delle note finali; quelli dei singoli prodotti non sono ereditati. Aggiungerli crea articoli separati conservando il Menu aperto. Questa approvazione supera i pulsanti Personalizza Scelta e Scelta Successiva del percorso precedente. [Flusso corrente](flows/menu-ordering.md#schede-prodotto-abbinamenti-e-comandi-delle-fasi).


## Allineamento UI del carrello condiviso

Andrea approva il 27 novembre 2026 menu, carrello e checkout del gruppo coerenti con il percorso individuale, mantenendo partecipanti, quote, permessi, snapshot pagati e recuperi. Il blocco fisso del creatore mostra il riepilogo del gruppo con accesso al checkout; quello dell'invitato mostra la propria quota con accesso, anticipo facoltativo, conferma o recupero. Il creatore mantiene la possibilità di anticipare la propria quota. La pagina QR conserva funzione dedicata e testi esistenti. [Flusso proprietario](flows/group-ordering.md#presentazione-di-menu-carrello-e-checkout), [SDD](../design/2026-11-27-group-ui-alignment/design.md). Nessuna nuova prova online attestata.

## Editor Box dedicato

Il 30 novembre 2026 Andrea approva l'implementazione del [piano UX Box](../design/2026-11-27-box-editor-ux/design.md): stessa scheda operativa, contenuto fisso denominato **Sempre incluso nella box**, gruppi **Scelte del cliente** con riepilogo delle regole, quantità esatta/intervallo e aggiunta guidata dal Magazzino con conferma esplicita. Il supplemento iniziale è zero, indipendente dal prezzo del Magazzino. Le alternative complesse e i gruppi precedenti mantengono i dati e i dettagli modificabili. Il riepilogo descrive la bozza locale e i supplementi per unità, senza sostituire il preventivo del servizio. Foto e abbinamenti sono secondari; gli abbinamenti restano acquisti separati. Solo nella Box l'etichetta Nome prodotto perde l'indice della riga. Non cambia la distinzione Box dal Magazzino / Menu da prodotti del catalogo. [Flusso](flows/menu-ordering.md#configurazione-box).

## Visibilità della ricetta nel menu cliente

Andrea richiede il checkbox **visualizza ricetta nel menu** sotto **Ricetta base**, prima della ricetta, e conferma il 30 novembre 2026 che sia selezionato di default. Togliendo la spunta si nasconde la riga ingredienti nel menu cliente; la ricetta rimane salvata. La scelta segue bozza e pubblicazione. [Flusso corrente](flows/menu-ordering.md).


## Scheda dedicata della scelta Menu

Il 30 novembre 2026 Andrea approva il piano che sostituisce la personalizzazione interna alla fase: selezionare un'alternativa apre una scheda a pagina intera dell'istanza in quella fase. **Aggiungi al menu** conferma e avanza soltanto alla prima scelta; modifiche/sostituzioni tornano alla fase corrente. Chiudere/Escape scarta la preparazione e conserva l'eventuale scelta confermata. Nome cliccabile con pennino e **Personalizza Scelta** riaprono la scheda. Restano rimozioni solo Pizza/Panino, note per tutti, impasto/formato automatici e nessun extra. Solo nei prezzi del Menu il supplemento zero resta vuoto; Incluso/Escluso ingredienti invariato. Conferma finale del Menu e prezzo fisso più variazioni restano quelli correnti. [Flusso](flows/menu-ordering.md#schede-prodotto-abbinamenti-e-comandi-delle-fasi), [SDD](../design/2026-11-30-meal-choice-detail/design.md).

## Box e Menu basati sul catalogo

Il 30 novembre 2026 Andrea richiede di basare anche le Box sui prodotti disponibili nella bozza del menu, unificando la logica generale con i Menu. La fonte diretta Magazzino della precedente decisione Box è superata: entrambi referenziano Pizza con ricetta, Panino e Prodotto del catalogo, con prezzo base e variazioni. Le Box mantengono quantità/intervalli e ripetizioni; Menu mantiene una scelta per fase. Le voci fisse della Box sono prodotti di catalogo. Prodotti non presenti nel menu corrente sono una valutazione successiva, esclusa dall'incremento. Nessuna corrispondenza automatica viene inventata per i box precedenti. [Flusso corrente](flows/menu-ordering.md#configurazione-box), [SDD](../design/2026-11-30-catalog-boxes/design.md). Nessun rilascio online attestato.

## Categorie non visibili e vendita dei componenti

Il 30 novembre 2026 Andrea approva categorie non visibili per mantenere prodotti piccoli, come il singolo supplì, nel catalogo delle composizioni senza offrirli singolarmente. Richiede uno switch accanto a **Modifica nome**, con occhio a sinistra (visibile) e occhio sbarrato a destra (nascosta). La scelta segue bozza/autosalvataggio e pubblicazione. Nell'admin le categorie restano modificabili e selezionabili in Box/Menu. Un prodotto presente anche in una categoria visibile rimane acquistabile singolarmente; se appartiene soltanto a categorie nascoste resta un componente Box/Menu, con ricette e scorte indipendenti dalla visibilità. Abbinamenti, aggiunte e API rispettano il divieto di acquisto singolo. Gli snapshot confermati o pagati restano validi. Questa scelta estende la composizione dal catalogo senza introdurre prodotti esterni alla bozza corrente. [Flusso](flows/menu-ordering.md#categorie-non-visibili), [SDD](../design/2026-11-30-hidden-menu-categories/design.md). Nessun nuovo rilascio online attestato.


## Carrello unico operativo — 30 novembre 2026

Andrea approva un unico carrello per identità e sede, individuale fino alla creazione o all’ingresso in un gruppo. Questa scelta supera sospensione/riattivazione e selettore dei carrelli del 27 novembre. La home individuale mantiene Sfoglia il menu/Ordine di gruppo; quella condivisa conserva il riquadro approvato con nome del gruppo alimentare sostantivo–aggettivo, senza cambio modalità. Account non rinominabile nel carrello; guest modificabile.

Ingresso da invito con prodotti: conferma prima del trasferimento. Uscita invitato: elimina proprie scelte e riparte vuoto; con quota pagata prima rimborso riuscito. Organizzatore: può annullare per tutti, richiede rimborsi e riparte subito vuoto, mantenendo storico e stati economici. Altro invito: prima uscita esplicita. Riordino nel gruppo: conferma e aggiunta al proprio contributo modificabile. Pagamenti incerti si recuperano prima delle transizioni incompatibili.

Autorizzata la bonifica dei gruppi non inviati già presenti nell’ambiente di sviluppo: annullamento e rimborsi senza wipe del database o cancellazione degli ordini inviati. Le prove locali e la bonifica effettiva devono essere documentate separatamente da eventuali pubblicazioni. [Flusso proprietario](flows/group-ordering.md#uscita-annullamento-e-riordino-carrello-unico), [SDD](../design/2026-11-30-single-cart/design.md).

## Informazioni pubbliche della sede — 30 novembre 2026

Andrea richiede una pagina informazioni del locale nel client, accessibile da un punto di domanda a sinistra del profilo, e approva la soluzione completa con i campi mancanti gestibili dal Profilo della sede admin. Nome, contatti, indirizzo e calendario esistenti restano le fonti; avviso, sito/social, testo allergeni, servizi e pagamenti descrittivi diventano configurazione facoltativa. Non si copiano i dati del locale del riferimento. [Flusso proprietario](flows/store-configuration.md#informazioni-pubbliche-del-locale), [SDD](../design/2026-11-30-store-information/design.md). Nessuna pubblicazione online attestata.


## Notifiche push ordine — 30 novembre 2026

Il 2 dicembre 2026 Andrea approva la presentazione dell'invito come modale sopra tutta l'interfaccia, con fondo oscurato, e una pagina di conferma dell'invio al posto delle due schede di esito e del checkout vuoto. Si mantengono testi e colori del client, **Segui l'ordine** e **Menu**; nessun logo o nome aggiuntivo. La conferma non anticipa l'accettazione del ristorante e non interrompe i pagamenti ancora da completare. [Flusso di conferma](flows/customer-ordering-and-payment.md#invito-alle-notifiche-dopo-linvio), [consenso push](flows/order-push.md).

Andrea approva banner facoltativo dopo l’invio riuscito individuale e finale gruppo: «Attiva le notifiche per restare aggiornato in tempo reale sul tuo ordine», Ok e Non ora. Ok apre il consenso nativo; Non ora chiude per ordine e ripropone al successivo. Include invio push effettivo per stati principali all’acquirente/organizzatore (accettazione, preparazione, pronto/in consegna, completamento, annullamento, attesa contatto ed esito rimborso). Su iPhone/iPad non installati mostrare istruzioni Home, con recupero attivazione dalla pagina Ordini. Iscrizione valida anche per ordini futuri fino al logout su quel browser. Supera il rinvio delle push operative D68; SMS, marketing e WhatsApp automatico restano esclusi. [Flusso corrente](flows/order-push.md), [SDD](../design/2026-11-30-order-push/design.md). Rilascio e prova push su dispositivi fisici non attestati da questa decisione.


## Attribuzione del traffico alla landing dalle sedi — 30 novembre 2026

Andrea approva link del footer con provenienza della sede, conservazione del referrer tramite `noopener`, misura della visita, dell'apertura del modulo e della richiesta demo riuscita nella proprietà Analytics della landing. Testo e aspetto del footer rimangono invariati; nessuna modifica alla strategia commerciale D15 o all'accesso demo D74. Il tracciamento non usa i dati compilati del lead e non modifica i consensi esistenti. [Comportamento e casi limite F21](flows/poc-and-interface.md#acquisizione-della-landing-dalle-sedi-f21).

## Copertina delle schede prodotto — 2 dicembre 2026

Andrea approva la foto pubblicata dell’articolo in alto, come fascia a tutta larghezza con ritaglio centrale e contenuto bianco arrotondato sovrapposto, coerente con la copertina del menu. Vale per tutte le schede operative, comprese scelte interne e modifica dal carrello, individuale e gruppo. Senza foto resta il layout attuale. La copertina usa la foto associata, senza anteprime dinamiche della composizione. [Comportamento corrente](flows/menu-ordering.md#copertina-delle-schede-prodotto).

## Selezione diretta delle scelte Menu — 2 dicembre 2026

Andrea richiede di aprire la personalizzazione dei prodotti di tipo Menu soltanto da **personalizza scelta**, sotto il nome della scelta effettuata. La selezione dell’alternativa aggiorna direttamente la bozza; il nome non apre la scheda. Solo pizze e panini mostrano impasto quando previsto e ingredienti sotto il nome. Andrea richiede inoltre che la prima selezione dell’ultima fase richiuda anche quella tendina, lasciando visibile la scelta confermata. Supera l’apertura automatica e il nome cliccabile approvati il 30 novembre; le altre regole restano invariate. [Flusso corrente](flows/menu-ordering.md#schede-prodotto-abbinamenti-e-comandi-delle-fasi).


## Impasto delle pizze nei Menu e nelle Box — 2 dicembre 2026

Andrea approva la scelta impasto nella scheda della pizza nelle fasi Menu e nelle Scelte del cliente Box. Consigliato, oppure standard, incluso; listino esistente e supplemento pari alla sola differenza positiva rispetto all'incluso, senza riduzione per impasti più economici. Le pizze sempre incluse nella Box conservano la ricetta automatica. Se l'incluso è esaurito ma esiste un'alternativa, richiedere scelta esplicita e mostrare l'eventuale supplemento prima di confermare. Supera il divieto di cambio impasto delle precedenti decisioni Menu/Box; formato ed extra mantengono le regole precedenti. [Flusso corrente](flows/menu-ordering.md#impasto-delle-pizze-nei-menu-e-nelle-box), [SDD](../design/2026-12-02-meal-dough/design.md).


## Quantità e dettaglio dei prodotti semplici — 2 dicembre 2026

Andrea richiede la rimozione della dicitura «Quantità max disponibile: X» dalle card del client. Conferma che rimozione delle note cucina e contatore accanto al prezzo valgono soltanto per i prodotti semplici, come acqua e patatine. La scheda mostra gli ingredienti sotto la descrizione e omette la fascia centrale giallina. Le schede Pizza, Panino, Menu e Box mantengono i controlli previsti. [Comportamento e casi limite](flows/menu-ordering.md).

## Logo nelle informazioni del locale

Il 2 dicembre 2026 Andrea conferma l’allineamento del riquadro del logo nella pagina informazioni al menu: stesso riempimento cover, sfondo e ritaglio configurati nel Profilo admin. [Flusso proprietario](flows/store-configuration.md#informazioni-pubbliche-del-locale).

## Palette del client configurabile per sede — 2 dicembre 2026

Andrea approva due colori nel Profilo admin accanto al logo: primario per azioni/link/selezioni, secondario per accenti e Carrello flottante. Sfumature, hover, sfondi tenui, ombre, bordi, focus e testo contrastante sono derivati automaticamente, senza campi separati. Anteprima nel pannello e ripristino PizzaOS; admin e colori semantici conservano il proprio tema. [Flusso](flows/store-configuration.md#palette-del-client), [SDD](../design/2026-12-02-store-palette/design.md).


## Filtri del Magazzino — 2 dicembre 2026

Andrea approva l'implementazione della proposta grafica con ricerca e filtri combinabili per utilizzo nel menu, allergeni, disponibilità, possibile extra e possibili duplicati. Si conservano schede e autosalvataggio; liste allergeni vuote sono presentate come **Allergeni non dichiarati**. [Regole e casi limite](flows/store-configuration.md#ricerca-e-filtri-del-magazzino).

## Dettaglio allergeni nel client — 2 dicembre 2026

Andrea approva le icone degli allergeni presenti e delle possibili tracce affiancate, senza la dicitura «Può contenere:», con il piccolo comando sottolineato **Allergeni** sotto e senza eccessivo spazio bianco. Il comando apre una schermata dedicata con icone e testi uno sotto l'altro, esplicitando **Contiene** e **Può contenere** per la composizione selezionata. Il ritorno alla scheda conserva le personalizzazioni. [Flusso proprietario](flows/menu-ordering.md).

## Eliminazione guidata degli ingredienti — 2 dicembre 2026

Andrea richiede un modal per risolvere ogni riferimento prima di eliminare una voce dal Magazzino: rimuovere l'ingrediente dalla ricetta oppure sostituirlo tramite select che esclude la voce eliminata. Conferma l'applicazione al menu pubblicato e a tutte le bozze salvate, con menu di appartenenza visibile; scelta unica per ogni componente condiviso con elenco dei prodotti coinvolti; quantità del sostituto già presente conservata; sostituzione obbligatoria per gli impasti collegati. Conferma inoltre che l'extra generato automaticamente dalla spunta Possibile extra scompare dall'offerta: le sostituzioni del modal riguardano le ricette incluse. [Flusso e casi limite](flows/store-configuration.md#eliminazione-guidata-di-un-ingrediente), [SDD](../design/2026-12-02-ingredient-removal/design.md).

## Utilizzi ingredienti dal Magazzino — 2 dicembre 2026

Andrea approva **Visualizza utilizzi** accanto a **Possibile extra**: tabella richiudibile **Menu / Prodotto** con pubblicato e tutte le bozze. Ogni prodotto apre una nuova scheda: modifica sulla bozza corretta, sola consultazione sul pubblicato. I menu con nome uguale mostrano anche l'identificativo; nessuna rinomina automatica. Supera il riepilogo testuale mostrato soltanto con il filtro duplicati. [Regole e casi limite](flows/store-configuration.md#ricerca-e-filtri-del-magazzino).

## Pannello allergeni compatto nel Magazzino — 2 dicembre 2026

Andrea approva la proposta grafica con **Contiene** e **Può contenere** affiancati e pulsanti selezionabili su più righe, evidenziati in terracotta con spunta. Si rimuovono filtro, menu a tendina e lista verticale con scorrimento, mantenendo tutti gli allergeni previsti e le eventuali voci già salvate. Questa scelta aggiorna la presentazione del 25 novembre collegata a D85; autosalvataggio ed esclusività tra le due liste restano invariati. [Flusso corrente](flows/store-configuration.md).

## Accesso dalla copertina client — 2 dicembre 2026

Andrea approva la rimozione del link testuale «Accedi» dalla home operativa: l’icona persona resta visibile e apre il login per l’ospite, il profilo per l’account autenticato. [Flusso proprietario](flows/identity-and-access.md).

## Riepilogo Box nel carrello — 2 dicembre 2026

Andrea approva il titolo della Box una sola volta e, sotto, i prodotti senza ripetizioni, mantenendo quantità, personalizzazioni, supplementi e note cucina. Il client omette i titoli dei gruppi sulle singole righe e il dettaglio ingrediente che ripete il nome del prodotto; nessuna rinomina nel pannello admin. [Flusso proprietario](flows/menu-ordering.md#configurazione-box).

Andrea richiede la stessa coerenza nel riepilogo del checkout dopo la verifica disponibilità: la conferma del preventivo deve conservare la presentazione compatta delle Box già applicata al carrello, anche nel riepilogo condiviso dal checkout gruppo.

## Indirizzo fuori zona nel checkout — 2 dicembre 2026

Andrea richiede il messaggio di indirizzo fuori dal raggio di consegna in rosso e lo scorrimento automatico alla scelta «Ritiro in pizzeria», così da rendere evidente dove cambiare modalità. [Flusso proprietario](flows/customer-ordering-and-payment.md#indirizzo-di-consegna).

## Persistenza per entità e concorrenza — 2 dicembre 2026

Andrea richiede l'implementazione del piano per eliminare snapshot JSON globale e lock globale delle mutazioni. Approva il ritiro del contratto eventi residuo se privo di consumer runtime, delega il dimensionamento di un punto uno con100sedi e autorizza una breve sospensione delle mutazioni sandbox, inclusi job/webhook, con recupero verificato per il cambio del writer. Nessuna cancellazione dello storico, nuova policy di retention, modifica commerciale o apertura live è implicita. [SDD e stato dell'implementazione](../design/2026-12-02-entity-persistence/design.md).

Il target tecnico scelto nella delega è100sedi/1000sessioni/20mutazioni al secondo aggregate con picco5/s sulla medesima sede, oltre alla baseline due sedi/20sessioni. È un obiettivo di prova, non capacità certificata né autorizzazione a nuovi piani a pagamento. Implementazione, verifiche locali e attivazione/collaudo cloud rimangono distinti.


## Telefono dopo l’accesso — 3 dicembre 2026

Andrea richiede di togliere l'inserimento del telefono dal checkout e conferma la raccolta subito dopo Google/email solo quando manca nell'account, anche per account già esistenti, con ritorno al carrello/percorso precedente. Ai successivi ordini si usa il numero salvato; la modifica resta nella pagina profilo. Il checkout non salva nuovamente il contatto a ogni conferma. [Accesso](flows/identity-and-access.md), [checkout](flows/customer-ordering-and-payment.md).

## Extra e ordine dal Magazzino — 3 dicembre 2026

Andrea conferma: mozzarella senza lattosio come extra ordinario, esclusione manuale della mozzarella standard in Ingredienti, rimozione del gruppo Varianti dal menu interessato. In Magazzino **Imposta ordine extra** consente di ordinare tramite drag e drop tutti gli ingredienti Possibile extra. Posizioni persistenti per sede, comuni alle proiezioni Pizza/Panino; autosalvataggio e disponibilità seguono i flussi esistenti. [Regole](flows/store-configuration.md#ordinamento-degli-extra-nel-magazzino).

Andrea approva l’anteprima grafica e richiede l’implementazione del trascinamento con card visibile e spostamento fluido delle righe vicine, salvataggio a ogni riordino con toast, chiusura cliccando sullo sfondo e X fissa dentro il modal in alto a destra.

## Cause di esaurimento nella preview admin — 3 dicembre 2026

Andrea richiede anche lo stato delle singole alternative nei dettagli aperti di **Mostra fasi**. Precisa di distinguere gli ingredienti esauriti dai prodotti disattivati, indicando per nome le alternative che bloccano ciascuna fase, anche con cause miste; il generico **Esaurito** non deve attribuire alle scorte un blocco manuale con scorte null.

Andrea mantiene le regole attuali di disponibilità cliente e richiede nell'anteprima del menu pubblicato un indicatore **Esaurito** compatto, con cause e voci di Magazzino mancanti apribili al clic. Per i Menu l'indicatore deve stare sotto **Mostra fasi**, non a destra; esclusi i riquadri di avviso estesi della prima proposta grafica. [Flusso proprietario](flows/menu-ordering.md).

## Conferma dell’aggiunta degli abbinamenti

Andrea approva la conferma degli abbinamenti nel client con testo in grassetto nel colore attuale, piccola spunta verde prima della scritta e spazio inferiore ridotto rispetto al mock. Nessun riquadro aggiuntivo. [Flusso proprietario](flows/menu-ordering.md#schede-prodotto-abbinamenti-e-comandi-delle-fasi).


## Pane e impasti comuni dei panini — 3 dicembre 2026

Andrea approva una configurazione comune a tutti i panini di ogni bozza menu: Nessuna scelta, Tipi di pane dedicati, Impasti delle pizze. Segue salvataggio e pubblicazione del menu. Pani dedicati collegati al Magazzino, standard incluso; modalità pizza condivide impasti e quantità del formato pizza standard, senza formato cliente. La scelta vale anche per i panini selezionabili nei Menu/Box, con le regole supplementi delle pizze; contenuti fissi automatici. Admin e client riusano UX/UI degli impasti. Assenza configurazione conserva comportamento precedente. [Flusso proprietario](flows/menu-ordering.md#pane-e-impasti-comuni-dei-panini), [SDD](../design/2026-12-03-sandwich-dough/design.md). Supera la precedente esclusione degli impasti per i panini; nessuna nuova evidenza online.


## Gruppi nella tabella Ordini admin - 4 dicembre 2026

Andrea approva un elenco misto nella pagina Ordini, senza i riquadri estesi dei gruppi sopra la tabella, con dettaglio selezionato a destra e Dashboard generale invariata. Prima dell'invio: ID gruppo, creatore, tipo Ordine di gruppo, stato esistente, trattini per telefono/orario mancanti e anticipi attualmente pagati con indicazione Pagato. Ricerca, filtro e paginazione comuni; contatori cucina limitati agli ordini confermati. Cronologia decrescente comune: il servizio registra la creazione per i nuovi gruppi; quelli storici senza data restano in fondo, in ordine stabile, senza date inventate. La conferma finale sostituisce la riga gruppo con il canonico e conserva la selezione. [Flusso proprietario](flows/group-ordering.md#gruppi-nella-tabella-ordini-delladmin).

## Sintesi gruppi e prima riga Dashboard admin - 4 dicembre 2026

Andrea richiede di rimuovere dalla Dashboard le schede estese dei gruppi e aggiungere Gruppi aperti in Ordini Live. Conferma tutti i gruppi visibili non ancora inviati, anche con raccolta chiusa, escludendo annullati e confermati. Richiede un layout piu chiaro di Richiede attenzione e altezza uniforme per le tre card della prima riga, pari alla card piu alta (Azioni rapide nel layout corrente). Aggiorna la precedente conservazione dei riquadri nella Dashboard. [Flusso proprietario](flows/group-ordering.md#sintesi-gruppi-nella-dashboard-operativa).


## Grafica della foto prodotto admin - 4 dicembre 2026

Andrea approva il mockup della card foto: immagine quadrata protagonista, comandi Genera con AI e Carica foto sotto, controllo di caricamento personalizzato, rimozione discreta. La proposta generata si distingue dalla foto applicata e mostra Usa questa immagine e Rigenera. Chiede di omettere la frase «Scegli se usarla come foto del prodotto». Restano invariati generazione, salvataggio in bozza e pubblicazione separata. [Flusso proprietario](flows/menu-ordering.md#generazione-delle-foto-del-catalogo).

## Profilo cliente, marketing e piani della sede — 4 dicembre 2026

Andrea approva il profilo mobile a sette sezioni espandibili: dati personali, preferenze alimentari, fedeltà/coupon, abbonamento, comunicazioni, dati fiscali e accesso. Nome/telefono autosalvati; email/metodi consultabili. Nascita completa facoltativa con prima conferma e correzione riservata all'operatore di una sede collegata, con audit. Rubrica fiscale unica privata/azienda soltanto salvata, senza emissione o richiesta fattura.

Coupon personali assegnati dall'admin e coupon esplicitamente pubblici, con sola copia del codice nel profilo. Campagne manuali immediate/programmate e compleanno, destinatari tutti idonei o selezionati; preferenze per sede/canale e un solo canale per cliente. Priorità WhatsApp/email/push, con WhatsApp rinviato alla scelta provider e futuro telefono account verificato; oggi email/push. Fallback solo dopo rifiuto certo. Compleanno configurabile prima/dopo, almeno un canale attivo, un beneficio per anno del compleanno; 29 febbraio trattato come 28 febbraio e attivazione tardiva senza proroga della finestra.

Piani per singola sede, card prepagate e rinnovo automatico, durata in mesi, sconto percentuale/fisso su prodotti configurabili e limite ordini opzionale, senza minimi/tetti aggiuntivi. Un piano attivo per cliente/sede; condizioni acquistate conservate ai rinnovi. Acquisto separato carta senza coupon/punti, sconto del piano prima di coupon/premio e, nei gruppi, sul residuo non pagato. Disdetta a fine periodo, sospensione senza pagamento, rimborso assistito intero periodo senza riscrivere gli ordini. Utilizzo restituito all'annullamento/fallimento definitivo, non al rimborso monetario di un ordine conservato. [Flusso proprietario](flows/customer-profile.md); le prove locali non attestano un rilascio o la chiusura di D16/D31.

## Promozioni attivabili con catalogo e immagini AI — 4 dicembre 2026

Andrea approva gestione Marketing con elenco/editor e anteprima mobile, bozza autosalvata e pubblicazione esplicita, immagine caricabile o generabile con AI come le foto menu. Home con banner sotto Ordine di gruppo: carosello quando ci sono più promozioni, pallini a sinistra e link Visualizza promozioni a destra sulla stessa riga. Didascalia visualmente abbreviata con ellissi.

Le offerte si attivano esplicitamente aprendo il configuratore del prodotto oppure Menu/Box del catalogo, anche da categorie nascoste; non si applicano automaticamente alle normali righe del carrello. Le combinazioni restano gestite dal Menu/Box esistente, senza tipi aggiuntivi o motore a soglie. Prezzo totale oppure sconto percentuale/fisso sul solo prezzo base; extra e supplementi esclusi. Segue il cumulo con abbonamento, coupon, premio e orario flessibile, senza consegna e senza netto negativo.

Ogni persona può attivare tutte le volte che vuole; nel gruppo le attivazioni appartengono al singolo partecipante e valgono anche per il proprio anticipo. Una unità per attivazione, conservata nel trasferimento al gruppo. Dopo conferma del servizio condizioni e prezzi restano validi fino all'invio dell'ordine, senza scadenza, anche dopo sospensione o termine della promozione; le scelte originariamente ammesse sono modificabili mantenendo i termini, mentre un'altra unità richiede nuova attivazione. Disponibilità e scorte restano da verificare. Pubblicare un menu che invalida i riferimenti sospende atomicamente le promozioni coinvolte, riepilogandole prima della conferma. [Flusso proprietario](flows/promotions-and-loyalty.md#promozioni-attivabili-della-sede), [SDD](../design/2026-12-04-store-promotions/design.md). Nessuna promozione simulata è creata automaticamente e nessun rilascio online è implicito.

## Richiesta recensione Google dopo ordine — 4 dicembre 2026

Andrea approva l'invio email promozionale alle 10:00 del giorno locale successivo al completamento effettivo, sia domicilio sia ritiro. Consenso email promozionali esistente per cliente/sede, verificato al completamento e prima dell'invio; nessun consenso implicito dalla privacy generica o dalla push. Massimo una email riuscita ogni 180 giorni per cliente e sede; una richiesta pendente o incerta blocca duplicati. Dopo la scadenza serve un nuovo ordine. Nei gruppi riceve soltanto l'organizzatore; nessun recupero storico.

Configurazione per sede in Marketing, titolo «Richiesta recensione Google», interruttore inizialmente disattivato e link Google richiesto per attivare. La disattivazione ferma nuove programmazioni ma conserva quelle pendenti. Link congelato alla programmazione; modifiche successive valgono per nuove richieste. Se l'invio previsto non è eseguibile, recupero alle 10 della mattina seguente. Esito SMTP incerto: riconciliazione, senza reinvii alla cieca.

Testo fisso approvato. Oggetto: «Com’è stata la tua esperienza con {nome sede}?». Corpo: «Ciao {nome}, grazie per aver scelto {nome sede}! Com’è stata la tua esperienza? Se ti va, raccontala con una recensione su Google: {link Google}. Grazie per il tuo tempo! Il team di {nome sede}.». Nome sede dai dati salvati; senza nome cliente, saluto «Ciao!». [Flusso proprietario](flows/customer-profile.md#richiesta-recensione-google-dopo-ordine), [SDD](../design/2026-12-04-review-request/design.md). La scelta supera l'esclusione della sola richiesta recensione dopo ordine; non approva altre campagne automatiche, raccolta/moderazione delle recensioni o un rilascio online.

## Coupon automatici per inattività e dopo ordine, orari per tipo — 4 dicembre 2026

Andrea approva il piano e ne richiede l'implementazione. Conferma esplicitamente l'uso dei coupon di «Coupon e fedeltà», separati dalle offerte della nuova sezione «Promozioni». Configurazione per sede, inizialmente disattivata. Recupero inattività dopo 30/60/90 giorni locali dall'ultimo completamento, includendo clienti già inattivi ed escludendo chi non ha completamenti; un beneficio per periodo. Un completamento precedente al claim annulla la pendente; un ordine successivo avvia un nuovo periodo. Titolo/testo, modello, durata e orario configurabili; email prima di push, WhatsApp ancora rinviato.

Coupon dopo ordine soltanto insieme alla richiesta recensione già prevista: stesso consenso email e limite 180 giorni, interruttore beneficio indipendente. Modello invalido non impedisce la recensione. Blocco coupon separato dal testo fisso, con condizioni e disponibilità indipendente dal rilascio della recensione. Coupon personali a uso singolo derivati da modello attivo e temporalmente valido, pubblico oppure nascosto; condizioni economiche correnti all'assegnazione e durata configurabile separata, inizialmente 14 giorni. Benefici già assegnati immutabili, automazioni indipendenti e cumulabilità checkout esistente.

Tre orari per sede distinti, inizialmente 10:00: inattività, compleanno e recensione. Compleanno assegna subito nella finestra, messaggio al prossimo orario utile dentro la finestra; campagne manuali mantengono data/ora. Modifiche e disattivazione fermano solo nuove programmazioni; pendenti conservano configurazione/orario e ricontrollano idoneità, consensi e modello. Questa scelta estende la precedente decisione sulla richiesta recensione; raccolta/moderazione delle recensioni resta esclusa. [Flusso proprietario](flows/customer-profile.md#coupon-automatici-per-inattività-e-dopo-ordine), [SDD](../design/2026-12-04-marketing-automations/design.md). Nessuna attivazione, migrazione remota, spedizione reale o pubblicazione online implicita.

## Cliente del mese — 11 dicembre 2026

Andrea sceglie i punti guadagnati nel mese precedente, poi il numero di ordini e l'istante di raggiungimento del punteggio. Partecipano solo account raggiungibili con email o push promozionale e sono ammesse vittorie consecutive. Il gestore può scegliere un coupon personale oppure una promozione pubblicata come modello riservato, per una sola unità al vincitore. [Flusso](flows/promotions-and-loyalty.md#cliente-del-mese) · [SDD](../design/2026-12-11-customer-of-month/design.md).

## Conflitti del checkout di gruppo — 5 dicembre 2026

Andrea approva la verifica della personalizzazione rifiutata e la correzione del checkout di gruppo: **Correggi il carrello** per i conflitti delle scelte, retry soltanto per errori tecnici. Le scelte non vengono sostituite automaticamente. [Flusso proprietario](flows/group-ordering.md#verifica-implicita-del-checkout-finale).

## Conferma dei dati personali cliente — 5 dicembre 2026

Andrea conferma nome, telefono e prima data di nascita salvati insieme tramite «Conferma nuovi dati», senza autosalvataggio al blur. Email e nascita già impostata sono bloccate; la presentazione deve distinguere i campi modificabili. Per il pilota [T016](#t016--pilota-reale) sostituisce la precedente indicazione sul compleanno e richiede anche il consenso specifico della sede. Testo storico approvato: «Ogni compleanno ricevi un buono regalo, se la promozione compleanno è attiva in questa sede e hai acconsentito alle comunicazioni promozionali». Aggiorna il salvataggio dei dati personali approvato il 4 dicembre; regole, permessi e gestione dei conflitti restano nel [flusso proprietario](flows/customer-profile.md).


## Pillole delle intolleranze nel client — 5 dicembre 2026

Andrea approva la grafica generata e ne richiede l'implementazione: sostituire i checkbox delle intolleranze con pillole nello stile dei controlli ingredienti, nome all'interno, inizialmente non selezionate e attivabili al clic. Pulsanti Salva e Cancella affiancati al 50% dello spazio disponibile. Le preferenze esistenti restano recuperate dal servizio. [Flusso proprietario](flows/customer-profile.md#selezione-delle-intolleranze).


## Fine della modifica dopo accettazione — 5 dicembre 2026

Andrea richiede un modal che comunichi l’accettazione dell’ordine e l’impossibilità di modificarlo, con annullamento della modifica e ritorno al carrello standard. La chiusura dell’avviso ripristina il carrello conservato; il recupero dei pagamenti già avviati resta disponibile. [Flusso proprietario](flows/customer-ordering-and-payment.md#modifica-ordine-nel-carrello).

## Controllo delle scelte prima del checkout gruppo — 5 dicembre 2026

Andrea richiede di impedire il passaggio dal carrello al checkout in presenza di scelte invalide e conferma il controllo al clic per procedere, con prodotto, partecipante e motivo sulla riga e accesso alla sua modifica. **Correggi il carrello** appartiene a questo passaggio; i conflitti successivi nel checkout restano raggiungibili dal riepilogo fisso. Nessuna sostituzione automatica delle scelte. [Flusso proprietario](flows/group-ordering.md#controllo-delle-scelte-prima-di-entrare), [SDD](../design/2026-12-05-group-cart-readiness/design.md).

## Selezione dei prodotti Box senza ripetizioni — 5 dicembre 2026

Andrea approva l'anteprima e richiede di applicarla ai gruppi Box che non consentono più unità dello stesso prodotto: pillole con fondo bianco, bordo e testo nel colore primary, senza pallino, etichetta «Aggiungi» con spazio interno sufficiente. I gruppi ripetibili conservano i contatori. [Flusso proprietario](flows/menu-ordering.md#configurazione-box).

## Posizione del rider in tempo reale

Andrea sceglie la mappa Google nel dettaglio Ordini con percorso stradale e stima di arrivo. Il rider sceglie il mezzo e **Avvia consegna** avvia la condivisione della prima tappa dopo il permesso del browser. Si condivide una sola tappa mentre la pagina rider è visibile. Scooter e auto usano il profilo auto di Google. Per la barra nel centro notifiche è sufficiente il ripiego concordato sulla mappa nella pagina Ordini. [Flusso cliente](flows/customer-ordering-and-payment.md#posizione-del-rider-e-arrivo-stimato) · [Flusso rider](flows/operations-and-delivery.md#condivisione-della-posizione)

## Scelta del rider all'avvio della consegna

Il 7 dicembre 2026 Andrea conferma la scelta del rider dal dettaglio dell'ordine prima della partenza da admin. In assenza di un rider già assegnato e abilitato, l'admin propone l'unico rider abilitato oppure quello dell'ultima consegna completata con assegnazione, se ancora abilitato. La partenza manuale **Senza rider** è una scelta esplicita anche quando ci sono rider abilitati. [Flusso](flows/operations-and-delivery.md#scelta-del-rider-allavvio) · [SDD](../design/2026-12-07-dispatch-rider/design.md)

## Onboarding pizzerie e canone PizzaOS

Andrea approva la gestione del canone nella scheda Abbonamento del titolare. La scheda consente disdetta a fine periodo, ripristino del rinnovo prima della scadenza, cambio della carta, aggiornamento di ragione sociale, email di fatturazione, indirizzo e partita IVA, consultazione e saldo fatture. Il titolare può saldare una fattura con la carta del rinnovo oppure con un’altra carta per il solo pagamento. Stripe gestisce l’eventuale verifica bancaria. [Flusso](flows/restaurant-onboarding.md#abbonamento-e-controllo-della-piattaforma) · [SDD](../design/2026-12-08-restaurant-subscription-self-service/design.md)

Andrea approva l'ingresso da link condivisibile e la registrazione con nome e cognome, email verificata, telefono, nome e indirizzo della pizzeria. Il piano unico è Grow a 99 €/mese con primo addebito e autorinnovo. Il titolare può preparare la sede dopo il pagamento e collegare Stripe esistente oppure nuovo. Il super admin pubblica a configurazione completa e Stripe operativo. La dashboard globale mostra canoni, insoluti, rinnovi, fatture e avanzamento. Il super admin può programmare la disdetta e ripristinare il rinnovo prima della scadenza. Entrando in una sede vede il nome nella fascia di contesto. Integrazioni ospita Stripe per gli ordini ed email operative. Abbonamento ha una scheda dedicata. I rinnovi falliti hanno 7 giorni di tolleranza. Dopo una restrizione Stripe della carta, i contanti continuano a funzionare se la sede li prevede e il canone consente ordini. D16/D31 restano aperte per l'attivazione commerciale. [Flusso](flows/restaurant-onboarding.md) · [SDD](../design/2026-12-08-restaurant-onboarding/design.md)

## Menu pubblicato e garanzia dei prezzi

Andrea approva modifiche immediate a tutto il menu pubblicato da Admin e Dot. Se una modifica invalida una promozione pubblicata, il gestore deve correggere o sospendere la promozione prima di riprovare. Nei carrelli individuali e condivisi il primo articolo avvia una garanzia di 15 minuti, prorogabile una volta di 5 minuti prima della scadenza. Riaprendo si ritrova il tempo residuo. Alla scadenza il cliente conserva le scelte e verifica il nuovo listino o svuota il carrello. Una variazione di composizione richiede di verificare la riga coinvolta. Il gruppo eredita l'eventuale garanzia individuale e qualsiasi partecipante può prorogarla o rinnovarla per tutti. Le quote incassate e i pagamenti già avviati mantengono gli importi. [Flussi e specifiche](../design/2026-12-09-live-menu-prices/design.md).

Andrea aggiorna la presentazione del carrello: nessuna fascia o promessa di prezzi garantiti, nessun popup o comando di proroga. Rimane in alto a destra l’icona con il tempo residuo numerico. Ordine individuale e condiviso mostrano soltanto gli avvisi di verifica e variazione e l’azione «Conferma gli aggiornamenti», mantenendo controlli e regole del servizio. Questa scelta sostituisce le precedenti indicazioni sulla presentazione di timer, proroga e scadenza; i contratti economici restano invariati.

## Zoom del logo sotto il cover

Andrea approva il piano con zoom minimo al 25% del cover. Nell'editor le diagonali grigie indicano lo spazio attorno all'immagine, che nel logo applicato mostra il colore scelto nel Profilo. [Flusso](flows/store-configuration.md#logo-della-sede).

## Mance dopo la consegna

Andrea approva l'incasso da parte di ciascun locale tramite Stripe Connect, con attivazione da parte del team PizzaOS e commissioni Stripe a carico del locale. La mancia operativa è successiva alla consegna, senza scadenza e inclusiva dello storico. L'intestatario sceglie 1 €, 2 €, 5 € o un importo da 1 € a 20 €. Il destinatario può essere rider, locale o entrambi, con il centesimo dispari al rider. Per un ordine di gruppo agisce l'organizzatore. Il gestore registra la liquidazione da **Consegne → Mance**. Il rinvio di D79 è superato per questo flusso operativo. [Specifiche](flows/customer-ordering-and-payment.md#mancia-dopo-la-consegna) · [SDD](../design/2026-12-07-delivery-tips/design.md).

## Data warehouse e Analytics & AI

Andrea ha approvato la vista per sede e il consolidato delle sedi autorizzate dello stesso marchio, vendite e carico aggiornati entro 15 minuti durante il servizio e forecast notturno per fascia del giorno seguente. Dot è consultabile in Admin e via ChatGPT per la sola sede autorizzata. Le proposte richiedono conferma in Admin. Queste decisioni estendono D59/D60 al warehouse e conservano la conferma umana del prezzo. [Flusso](flows/analytics.md#data-warehouse-e-dot) · [Disegno](../design/2026-12-11-analytics-warehouse/design.md)

## Visualizzazione Operativa e pianificazione

Andrea approva l'accesso da **Ordini**, la rimozione della navigazione laterale dalla vista operativa e il ritorno alla stessa coda dalla fascia blu. Il superadmin mantiene separato il ritorno alla console. Approva l'ora limite di avvio come criterio primario e la precedenza Ritiro/Consegna solo a parità di orario. La configurazione copre reparti e capacità condivise, rider in servizio e tempi su strada con ripiego stimato. Per il ritiro il riferimento è l'inizio della fascia. L'operatore conferma partenza e nuovo orario del cliente. [Flusso](flows/operations-and-delivery.md#visualizzazione-operativa) · [Disegno](../design/2026-12-11-visualizzazione-operativa/design.md)

## Personale a pranzo e a cena

Andrea approva quattro valori per sede, con personalizzazioni per giorno, servizio, fascia e data. Il confine iniziale è alle 16:00 e il mezzo iniziale è l’auto, entrambi configurabili. I posti senza nominativo restano utilizzabili durante il servizio e i turni nominativi occupano i posti previsti. [Pianificazione](flows/operations-and-delivery.md#personale-a-pranzo-e-a-cena)

## Coordinamento e collaudo del pilota

Andrea conferma T076 per tutte le 77 attività, comprese le future condizionali.
Usare il connettore Sheets nella verifica giornaliera esistente, mantenere
le assegnazioni e proporre quelle nuove per competenza. Conservare il registro
valido in caso di errore. Solo Andrea decide gli sviluppi.

Per T021–T023, solo in collaudo, il referente di turno della pizzeria gestisce
clienti, sospensioni e rimborsi. Andrea segue gli avvisi tecnici via email
durante il servizio. La sede riapre dopo verifica tecnica e riconciliazione.
Confermare con la sede prima dell'esercizio reale.
Prima di stabilire gli obiettivi di recupero misurare i tempi disponibili.
Nel pilota limitare le email operative ai destinatari di prova autorizzati.

## Proposte private

Andrea approva inviti personali senza login prima e dopo la registrazione, con anagrafica ibrida, fatturazione, tre documenti e offerta distinta. Verifica manuale della rappresentanza. Piano Complete privato senza limiti, monitoraggio e avvisi AI riservati. Listino pubblico invariato. Canone personalizzabile, gratuità dalla prima pubblicazione o da data scelta, sconto temporaneo, attivazione, condizioni particolari, Stripe ricorrente o bonifico con promemoria. Per una sede già pubblicata la data è scelta esplicitamente senza toccare canoni attivi. Niente modelli riutilizzabili. Andrea compilerà e invierà personalmente l’eventuale proposta reale. [Flusso](flows/restaurant-proposals.md).

## T016 · Pilota reale

Decisioni di Andrea per La Pizza Speciale. Precisano D16 e D31 e prevalgono, per il pilota, sulle indicazioni precedenti relative a promozioni e compleanno. Lo stato di adozione, le prove necessarie e le verifiche di esercizio sono distinte nel [flusso F24](flows/pilot-obligations.md). I numeri seguenti sono locali a T016.

1. PizzaOS centralizza le richieste per i trattamenti propri e risponde per conto della pizzeria seguendo le sue istruzioni.
2. Il cliente può agire dal profilo oppure scrivere a privacy@pizzaos.app anche senza accesso.
3. Dal primo giorno la pizzeria può inviare promozioni via email e push con scelte facoltative distinte e revocabili.
4. L'analisi degli acquisti a fini di profilazione richiede una scelta separata dal canale di invio.
5. Le offerte di compleanno sono disponibili dal primo giorno con scelta dedicata e solo giorno e mese, nella stessa schermata.
6. La proposta segue il completamento del primo ordine. Il profilo permette di modificare le preferenze.
7. Ogni sede riparte con tutte le opzioni deselezionate, senza ereditare le scelte di altre pizzerie.
8. Il marketing proprio di PizzaOS resta disattivato. Per attivarlo in futuro occorrerà un consenso distinto.
9. Le richieste ordinarie sono automatizzate. Andrea interviene sui casi particolari o complessi.
10. Il cliente può chiedere in autonomia la cancellazione dell'account oppure dei dati presso una sola pizzeria, salvi gli obblighi di conservazione.
11. La cancellazione comporta la decadenza di punti fedeltà e coupon promozionali inutilizzati nell'ambito scelto, con avviso e conferma esplicita, nel rispetto dei diritti applicabili.
12. Il perimetro del primo giorno include l'acquisto di abbonamenti e card prepagate della sede.
13. Alla cancellazione interrompere il rinnovo automatico e consentire l'utilizzo del periodo pagato fino alla scadenza con i soli dati necessari.
14. Per le card esistenti restano fruibili tutti gli utilizzi pagati fino all'esaurimento o alla scadenza prevista, conservando solo i dati necessari. Nessun portafoglio in euro.
15. La pizzeria conserva il proprio sistema per documenti commerciali e fatture. PizzaOS fornisce i dati dell'ordine.
16. Durante il pilota consegnano soltanto dipendenti o collaboratori gestiti direttamente dalla pizzeria.
17. Dal primo giorno ChatGPT può preparare il carrello previa autorizzazione esplicita e revocabile del cliente. Conferma e pagamento avvengono sul sito della sede.
18. Nessuna importazione di dati personali da XMenu. Ciascun cliente si registra e sceglie in autonomia.
19. Solo titolare o legale rappresentante accetta i documenti della sede. Registrare identità, data, ora e versione dei documenti.
20. Verifica manuale tramite visura all'approvazione della sede nel SuperAdmin, senza bloccare l'onboarding e senza OTP aggiuntivo.
21. Richiedere la nuova accettazione delle modifiche sostanziali alle condizioni della sede prima dell'entrata in vigore.
22. Se manca alla scadenza, segnalare al SuperAdmin per valutazione manuale e mantenere il servizio operativo, senza attribuire una firma.
23. Preavviso contrattuale di 30 giorni per la sede, fatti salvi i termini applicabili.
24. Alla registrazione del cliente distinguere accettazione dei termini e presa visione dell'informativa. Le scelte promozionali restano facoltative e separate.
25. Al checkout mostrare chiaramente il collegamento all'informativa della singola sede senza checkbox aggiuntiva.
26. Per modifiche sostanziali ai termini cliente chiedere la nuova accettazione prima del primo nuovo ordine. Preservare storico, ordini in corso, profilo e funzioni privacy.

Andrea rinvia la revisione legale professionale a una fase successiva di crescita. Il suo rinvio, da solo, non impedisce la chiusura di T016. Restano da verificare gli obblighi concreti del pilota.

Integrazione approvata da Andrea durante l’attuazione di T016. Per card e abbonamenti includere la richiesta di recesso online, con conferma e ricevuta. La pizzeria valuta gli effetti economici. Tenere distinti il recesso, la disdetta del rinnovo e la cancellazione dei dati.
