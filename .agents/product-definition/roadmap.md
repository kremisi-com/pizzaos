# Lavoro residuo e criteri di rilascio

Verifica telefono e integrazioni: completare P0-2 verificando approvazione del modello italiano, utilizzo dal mittente di prova Meta e tariffazione. Twilio Verify trial verificato dalla console e dal profilo del pilota test fino al salvataggio del telefono. Checkout SMS raggiunto con riepilogo verificato e invio abilitato. Collaudare il percorso WhatsApp completo. Concordare destinatari e budget prima di eventuali invii a pagamento. Verificare separatamente Stripe produzione, Connect, canoni ed email nel rispettivo ambiente. [Flusso](flows/platform-integrations.md) · [SDD corrente](../design/2026-12-11-meta-phone-verification/design.md). La configurazione locale non attesta consegna online o abilitazione commerciale. Provider di fatturazione ancora da selezionare e integrare.

Ordini avviati con Dot: collaudare il collegamento al plugin cliente e l'apertura del carrello sul dominio della sede dopo l'abilitazione sandbox. Preparare la pubblicazione nella directory quando l'ambiente operativo è disponibile. [Flusso](flows/customer-ordering-and-payment.md#ordini-avviati-con-dot).

[Ordini avviati con Muse](flows/customer-ordering-and-payment.md#ordini-avviati-con-muse). Verificare la registrazione OAuth con Meta, predisporre l'account di prova, collaudare conferma, pagamenti, ripresa e annullamento nel pilota prima della candidatura. Verificare separatamente approvazione e pubblicazione.

Promozioni attivabili della sede: il [flusso proprietario](flows/promotions-and-loyalty.md#promozioni-attivabili-della-sede) comprende editor Marketing, immagini AI, pubblicazione esplicita, carosello/elenco/dettaglio e attivazioni personali prodotto/Menu/Box. [Avanzamento e verifiche dell'incremento](../design/2026-12-04-store-promotions/design.md). Le condizioni confermate restano valide fino all'invio; provider AI reale e rilascio coordinato richiedono evidenza online separata, non attestata dalle prove locali.

Banner collegati al menu e campagne promozionali: collaudare email con il provider configurato e Web Push su dispositivo fisico prima del rilascio. WhatsApp resta il secondo incremento. [Flussi e prove locali](../design/2026-12-11-promotion-campaigns/design.md).

Preparazione ingredienti e suggerimenti sul pubblicato: incremento locale del 4 dicembre 2026, con tre schermate e scritture condizionali; impasto consigliato escluso per pizze usate da Menu/Box. [Riesame e limiti](../design/2026-12-04-ingredient-preparation/REVIEW.md). Rilascio e verifica online non attestati da questo incremento.

Punto zero del 25 novembre 2026, aggiornato alle prove della candidata Realtime del 1 dicembre. Il [perimetro corrente](current-state.md) e l'[inventario dei flussi](flow-inventory.md) distinguono implementazione e lacune; la precedente [tabella degli incrementi](../archive/2026-11-25-pilot-progress.md) è archiviata. Questo ordine tecnico non modifica decisioni commerciali.

## Versione candidata per un pilota controllato

| Passo | Condizione osservabile | Stato / fonte |
|---|---|---|
| Stabilizzazione locale | Suite raccolte, calendario deterministico, salvataggi sede atomici, chiamanti coerenti | Gate locale completo nella candidata integrata; il [riesame del 25 novembre](../design/2026-11-25-stabilization/REVIEW.md) resta storico. Rilascio effettivo nel [registro online](../../services/checkout-api/online-deployment.md) |
| Integrazione dei lavori paralleli | Realtime, logo, informazioni della sede, push ordine e attribuzione landing convivono su una revisione precisa | Runtime verificato `f4faf8a3da9940a19c8d5461a63cf549abd78c5d`,2144 test e 102 esecuzioni browser passati, quattro progetti pubblicati (API, client, admin/rider, landing); [riesame corrente](../design/2026-11-30-neon-realtime/REVIEW.md) |
| Contratto servizio/admin | API e admin della candidata pubblicati insieme, vecchie sessioni/configurazioni rilette | `configurationRevision` obbligatoria per aggiornare sedi esistenti; [flusso](flows/store-configuration.md) |
| Storage concorrente | Nessuno snapshot globale nelle mutazioni; risorse indipendenti committano insieme, invarianti ed effetti atomici conservati | Implementato e pubblicato nel pilota test `4d327bb`, conversione/confronto e recupero pre-uso verificati. [Verbale](../design/2026-12-02-entity-persistence/REVIEW.md).100sedi misurate localmente, capacità/costi cloud ancora da certificare; storico/paginazione/retention consumano [lo stesso storage](../design/2026-12-02-entity-persistence/HISTORY_BOUNDARY.md) |
| Dati della sede | Menu, prezzi, dosi, scorte, allergeni e foto verificati dal gestore e pubblicati dal pannello | Bozze/importazioni non certificano i dati; [menu](flows/menu-ordering.md) |
| Esecuzione automatica | Dispatcher e job Workflow del rilascio attivi; scadenze, riconciliazioni e outbox avanzano con browser chiusi | Smoke Workflow cloud passato; bootstrap8 job, 3 ordini oltre deadline annullati ed email senza pending con browser chiusi. Nuovi acquisti/3DS/rimborsi sono verificati separatamente; un incasso già concluso prima della chiusura non viene dichiarato autonomo |
| Aggiornamenti push e carico | Due sedi/venti sessioni,1000 ordini/100 gruppi/5000 email; p95≤3s, recupero≤5s, un'ora senza errori; riduzione Fluid Memory≥90% | PASS sul runtime `f4faf8a`: nuova ora SDK continua, 240 campioni e zero errori: segnale p95 1547 ms, rilettura p95 2188 ms, recupero massimo 3507 ms; poi le stesse 20 sessioni nelle app reali, 36 mutazioni e 72 riscontri DOM, p95 1965 ms e massimo 2075 ms; cleanup0. [Misura precedente dei consumi](../design/2026-11-30-neon-realtime/evidence/cost-comparison.json):19,4→0,23 GB-ore visualizzate, circa−98,8%, non importi di fattura; non attribuita retroattivamente alla nuova SHA |
| Collaudo candidato | Cliente, operatore e rider su dispositivi fisici distinti: login, sottodominio, indirizzo, carta/3DS, contanti, consegna/ritiro, email | PASS su browser sandbox: nuovo ordine contanti completato, carta individuale con 3DS reale e rimborso, primo anticipo del gruppo con 3DS e rimborso misto Stripe/contanti di 150 centesimi ciascuno su un totale di 300 centesimi, comanda conservata. Dispositivi fisici distinti e Web Push restano aperti |
| Errori e isolamento | Conflitto scorte/configurazioni, ultimo slot, doppio invio, pagamento incerto, annullamento/rimborso/retry, revoca rider e altra sede | Test locali distinti dal collaudo cloud della stessa versione |
| Esercizio misurato | Traffico Neon in finestre comparabili, `x-request-id` dai proxy pubblicati, alert ricevuti e retention verificata | [Misura provider conclusa](../design/2026-11-30-neon-realtime/evidence/cost-comparison.json):1114→909 CU-secondi,83.784.867→24.153.408 byte egress. Header x-request-id dei tre proxy verificati; nuovo recapito e retention alert restano distinti |

## Prima dell'apertura a utenti e pagamenti reali

D16/D31 restano rinviate: privacy, obblighi operativi/fiscali e conservazione dei dati vanno definiti senza considerarli risolti dalle prove con dati fittizi. Mancano inoltre una procedura di backup con ripristino provato, monitoraggio presidiato, supporto e gestione delle anomalie economiche. La produzione separata deve essere preparata e collaudata con configurazioni proprie; l'alias Vercel Production del pilota serve oggi ambiente test.

## Capacità fuori dal perimetro operativo corrente

La generazione delle [foto del catalogo F04](flows/menu-ordering.md#generazione-delle-foto-del-catalogo) è un incremento approvato specifico, con [implementazione e verifiche](../design/2026-12-04-menu-image-generation/REVIEW.md) distinte dalla generica AI/BI avanzata. Non comprende generazioni massive o pubblicazione automatica; l'evidenza del provider e del rilascio resta distinta dai test locali.

L'[onboarding self-service con fatturazione PizzaOS](flows/restaurant-onboarding.md) ha implementazione per Stripe test. Restano il collaudo con conti Stripe test esterni, l'emissione fiscale e l'apertura commerciale secondo D16/D31. Altre campagne dopo ordine oltre alla richiesta recensione con coupon, gestione delle recensioni, export analytics, GPS/ottimizzazione, POS e contabilità restano da definire secondo il [registro decisioni](decisions.md). [CMS, acquisizione e prova per sede](flows/landing-cms.md) hanno implementazione locale. Verificare online pubblicazione, attribuzione e incassi. Restano aperti i limiti commerciali nei servizi operativi, il cambio piano dopo il passaggio a Stripe e il recupero dei dati della sede per 90 giorni. Il [profilo cliente con piani della sede e campagne manuali/compleanno](flows/customer-profile.md) ha implementazione locale propria. La [richiesta automatica di recensione Google](flows/customer-profile.md#richiesta-recensione-google-dopo-ordine) è un incremento distinto: orario configurabile del giorno successivo, consenso email, limite 180 giorni e controllo admin; non comprende raccolta o moderazione delle recensioni. Configurazione dei provider e collaudo online restano distinti dalle verifiche locali. Coupon/fedeltà, gruppo, email operative e aggiunte con delta sono già nel perimetro implementato.

Ogni avanzamento aggiorna la fonte proprietaria, il criterio residuo e l'evidenza con versione e ambiente. Una prova locale non chiude una riga che richiede il rilascio online.

## Incremento cinque tipi di prodotto

L'incremento [carrello condiviso e pagamenti per quota](../design/2026-11-27-shared-cart/design.md) sostituisce il gruppo con deadline e unico pagante ed è pubblicato nella candidata integrata. I job durevoli del rilascio sono verificati online; commerce con anticipo carta, residuo contanti e rimborso misto è PASS, distinto da smoke Workflow e test locali. Il gruppo storico autorizzato è stato annullato tramite API conservando la storia economica.

Il [carrello unico operativo](../design/2026-11-30-single-cart/design.md) del 30 novembre sostituisce sospensione e selezione di carrelli paralleli con ingresso confermato, uscita e annullamento espliciti. La bonifica dei quattro gruppi di sviluppo è registrata separatamente dalle verifiche del nuovo flusso; la prova online della nuova navigazione e dei recuperi su dispositivi fisici resta distinta dalle suite locali.

Pizza, Panino, Prodotto, Box e Menu sequenziale sono approvati nella [specifica proprietaria](flows/menu-ordering.md#tipi-di-prodotto-panino-box-e-menu). Il [riesame SDD del 26 novembre](../design/2026-11-26-product-types/REVIEW.md) attesta implementazione e verifiche locali di quell'incremento; il successivo rilascio coordinato API/admin/client è nella candidata `0cfb954` del 30 novembre. Il collaudo economico corrente è registrato separatamente nella nuova candidata corretta.


## Notifiche push ordine

L’incremento [push operative F15](flows/order-push.md) comprende consenso post-invio individuale/gruppo e dispatch durevole. Client/servizio rilasciati insieme e VAPID configurato nel sandbox. Rimane la prova di ricezione a pagina chiusa su desktop/Android e iPhone dalla Home: test automatici con provider simulato e configurazione cloud non la certificano.

Il [recupero inattività, coupon con richiesta recensione e orari per tipo](flows/customer-profile.md#coupon-automatici-per-inattività-e-dopo-ordine) hanno implementazione locale dedicata: [verifiche e limiti](../design/2026-12-04-marketing-automations/REVIEW.md). Restano distinti attivazione delle configurazioni e collaudo con provider reali.

Il [Cliente del mese](flows/promotions-and-loyalty.md#cliente-del-mese) aggiunge l'assegnazione mensile per punti e la scelta del premio nel pannello Marketing. Collaudo dei recapiti email e push reali e rilascio online restano distinti dalle prove locali.

Il [warehouse per Analytics & AI](flows/analytics.md#data-warehouse-e-dot) ha implementazione e prove locali. Restano bootstrap e riconciliazione online, verifica del ritardo durante il servizio, qualità previsionale con storico reale e collegamento delle future fonti operative di magazzino, fiscalità e consegne. L'attivazione della telemetria oltre il test ha un perimetro di rilascio separato.
