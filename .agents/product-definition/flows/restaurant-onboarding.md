# Onboarding pizzerie e canone PizzaOS

F20 e F26. Il servizio Checkout API gestisce registrazioni, canoni, Stripe Connect e abilitazione agli ordini. L'admin gestisce il percorso del titolare, il lavoro sulla singola sede e la dashboard della piattaforma.

## Registrazione, canone e configurazione

1. Il titolare apre il link diretto `/registrazione` sull'host admin e verifica l'email con Google o magic link. Invia nome, cognome, telefono, nome e indirizzo della pizzeria. Lo stesso account ritrova la propria registrazione dopo un nuovo accesso. Nel primo rilascio ogni registrazione e ogni canone corrispondono a una sede.
2. Sceglie Grow a 99 €/mese, con tutte le funzionalità disponibili, primo addebito immediato e autorinnovo. Stripe Checkout raccoglie i dati per fattura e pagamento. Una sessione Checkout aperta è riprendibile, una scaduta può essere rigenerata. Il ritorno da Stripe mostra lo stato letto dal servizio. La prima fattura pagata crea la sede e concede il permesso operativo al titolare. Prima della pubblicazione può configurarla e confermare la posizione dell'indirizzo tramite la ricerca del Profilo.
3. In **Integrazioni** il titolare avvia su Stripe un conto nuovo o autorizza un conto esistente compatibile. Le richieste di verifica e i dati bancari restano su Stripe. Il titolare può riprendere la verifica. Gli stati riflettono i dati confermati del conto. Il collegamento già associato alla sede può essere ripreso sullo stesso conto. Un conto assegnato a un'altra sede richiede un intervento di assistenza. Le email operative restano consultabili nella stessa pagina.
4. Il super admin pubblica con un sottodominio disponibile dopo che Stripe ha abilitato carte e versamenti, il canone è attivo, l'indirizzo è confermato e il menu pubblicato contiene un prodotto disponibile in una categoria visibile. Configurazione e disponibilità continuano a determinare quando la sede accetta ordini.

## Onboarding manuale nel Profilo

Il gestore di una sede già assegnata apre **Profilo** e seleziona **Onboarding**. L’azione è disponibile anche per una sede già configurata. Registrazione, login, pagamento, link diretti e ricaricamento non avviano il percorso. La creazione sede e la demo restano separate.

La guida mostra **Vendi panini?**. Solo una risposta positiva mostra il collegamento al Menu. Pane, impasti e uso del forno si configurano interamente nel Menu. Il collegamento non sceglie, modifica o pubblica bozze.

1. Nel [Profilo](store-configuration.md) verifica identità e contatti, conferma l’indirizzo, imposta aperture e zone di consegna. I collegamenti interni portano ai campi del form corrente. Restano attivi l’autosalvataggio e le conferme dei singoli campi. Con la guida aperta anche **Pianificazione di cucina e consegne** nel calendario porta al secondo passo. Fuori dalla guida rimane il collegamento ordinario alle Regole.
2. In [Regole della bacheca](operations-and-delivery.md#visualizzazione-operativa) configura reparti, capacità, smistamento, priorità e rider. La sezione di pianificazione dello stesso editor raccoglie fascia normale e flessibile, intervallo delle proposte, sconto, preparazione e margine, capienza della borsa, consegne per giro, soste e tempo massimo dalla sfornata. Con gli orari del Profilo salvati, **Pranzo e cena** permette di indicare pizzaioli e rider per ciascun servizio aperto. Il gestore regola **Inizio cena** (16:00) e **Mezzo predefinito** (auto), quindi può aprire **Personalizza la settimana** per modificare soltanto alcuni giorni o fasce. Le regole dei [posti senza nominativo](operations-and-delivery.md#personale-a-pranzo-e-a-cena) si applicano con la pianificazione attiva. Le eccezioni valgono per la sola data scelta. Il gestore applica le modifiche con **Salva regole**. Attivare la pianificazione richiede una scelta esplicita.

Apertura, passaggio tra le sezioni e chiusura non salvano configurazioni né abilitano gli ordini. La bozza del Profilo rimane montata mentre si consultano le Regole. Un errore di lettura consente un nuovo tentativo. Una modifica concorrente incompatibile blocca l’invio delle Regole e una risposta incerta richiede la rilettura. L’uscita dalle Regole chiede conferma per le relative modifiche pendenti. Annullando si conserva la bozza. Cambiare sezione o sede dopo la conferma chiude la guida. Il percorso si può riaprire dal primo passo e non persiste avanzamento.

[Test del pannello](../../../apps/admin/src/test/manual-onboarding.test.tsx) · [Percorso Chromium con servizio isolato](../../../tests/e2e/operational-board.spec.ts) · [Requisiti e verifiche](../../design/2026-12-15-manual-onboarding/design.md)

## Abbonamento e controllo della piattaforma

La sezione **Abbonamento** rilegge periodicamente il riepilogo mentre la pagina è visibile e quando torna visibile. Se il caricamento fallisce, mostra l’errore e il pulsante **Riprova**. Il pulsante scompare durante il nuovo tentativo e dopo una lettura riuscita. Il [test UI](../../../apps/admin/src/test/restaurant-onboarding-ui.contract.test.tsx) verifica la disponibilità del pulsante e l’avvio del nuovo tentativo.

In **Abbonamento** il titolare consulta il piano, le scadenze e le fatture della sede, scarica i PDF e può programmare la disdetta o riattivare il rinnovo prima della fine del periodo. Può cambiare la carta di rinnovo con il modulo Stripe integrato e aggiornare ragione sociale, email di fatturazione, indirizzo e partita IVA. Le fatture già finalizzate conservano i dati di emissione.

Il primo tentativo fallito di un rinnovo apre 7 giorni di tolleranza. I tentativi successivi conservano la scadenza. Durante la tolleranza e la sospensione l'admin mostra al titolare un avviso con collegamento ad **Abbonamento**. Una fattura aperta e pagabile si salda con la carta di rinnovo o un’altra carta. Stripe conferma l’addebito, gestisce l’eventuale verifica bancaria e mantiene la scelta della carta di rinnovo. La conferma di pagamento ripristina l'abilitazione secondo la configurazione della sede. Il pagamento di un insoluto dopo la scadenza del canone salda il documento senza riattivare il servizio. La fine della tolleranza o la scadenza del periodo disdetto bloccano i nuovi impegni economici. Storico, gestione degli ordini già ricevuti e riconciliazioni restano disponibili. A canone operativo, una restrizione Stripe della carta lascia disponibili i contanti nelle sedi che li prevedono.

La console del super admin ha tre viste. **Dashboard PizzaOS** mostra indicatori e anteprima delle pizzerie. **Pizzerie** mostra ricerca, filtri e dettaglio laterale della sede selezionata, raggiungibile anche tramite URL. Il dettaglio mostra i requisiti mancanti per la pubblicazione, incluse le fasi di primo pagamento e creazione sede, e le azioni disponibili. Le sedi pilota seguono il loro flusso di configurazione. **Canoni PizzaOS** mostra le fatture Stripe del canone di tutte le pizzerie per data di emissione e permette di aprire il documento e il dettaglio della sede. Il dettaglio conserva lo storico delle fatture della singola pizzeria.

Gli incassi sommano i pagamenti fattura confermati nel periodo selezionato, nel fuso Europe/Rome. Una fattura emessa in un mese e saldata nel successivo compare nella tabella del primo e contribuisce agli incassi del secondo. Gli insoluti derivano dalle fatture aperte e inesigibili. I rinnovi imminenti comprendono i canoni attivi con rinnovo nei prossimi 30 giorni. Gli incassi degli ordini confluiscono direttamente nello Stripe della pizzeria. Le fatture del canone appartengono allo Stripe PizzaOS.

Il super admin può disdire a fine periodo o ripristinare il rinnovo prima della scadenza. Se Stripe ha già cambiato lo stato, la dashboard mostra lo stato riconciliato e richiede una nuova azione. Quando il super admin entra nella sede, la fascia con il nome della pizzeria rimane visibile e offre il ritorno alla piattaforma. I collaboratori conservano l'accesso operativo sulle sedi assegnate. Fatture e azioni finanziarie sono riservate ai ruoli previsti dal contratto.

## Oscuramento del sito di una sede

In **Pizzerie**, il superadmin apre una sede già creata e conferma **Oscura sito**. L’elenco mostra **Sito oscurato**. Il menu, le promozioni e le immagini pubbliche diventano indisponibili e il servizio rifiuta nuovi ordini e pagamenti. Gli operatori possono continuare a lavorare dalla sede. I clienti autorizzati possono accedere allo storico, seguire gli ordini e completare i pagamenti già impegnati.

Il client carica i media delle sedi attraverso il proxy ordini per applicare il controllo di visibilità a ogni richiesta. Next.js ottimizza solo le risorse statiche incluse nell’app.

**Riattiva sito** ripristina le regole ordinarie di pubblicazione e ordinazione della sede. Il servizio mantiene l’indirizzo pubblico e i dati e confronta la revisione dell’oscuramento nella stessa transazione che aggiorna la sede. Dopo un conflitto o una risposta persa, il pannello rilegge lo stato prima di consentire un altro comando.

## Consumo AI della piattaforma

**Dashboard PizzaOS → Consumo AI** mostra i token rilevati in ingresso, in uscita e in totale per il mese corrente in Europe/Rome. Indica l’inizio della rilevazione e quante richieste inviate nel mese sono prive di conteggio. Le generazioni per catalogo e promozioni contribuiscono allo stesso riepilogo. La funzione è di monitoraggio. **Apri fatturazione OpenAI** apre il saldo prepagato nel portale del provider.

I [contratti locali](../../../services/checkout-api/src/superadmin-store-ai.contract.test.ts) verificano permessi, revisione, accesso agli ordini e conteggio con risposte simulate. Il [flusso browser](../../../tests/e2e/operational-domains.spec.ts) verifica i comandi e il riquadro nel pannello. Il collaudo nel pilota richiede il rilascio coordinato e una generazione reale.

## Associazione di una sede già pubblicata nel pilota

Per una sede pilota già pubblicata l'operazione amministrativa può preparare Grow sull'ID esistente, con un account titolare già verificato e abilitato sulla sede. Il titolare usa il Checkout sandbox del flusso di registrazione e collega Stripe per gli ordini dalla schermata Integrazioni. Il sito continua a usare le regole del pilota mentre manca uno dei due passaggi. Quando il servizio ha confermato il primo pagamento, il canone attivo e l'abilitazione del conto Connect, Billing o Connect attivano le regole Grow nella propria transazione. Gli ordini successivi seguono le regole del canone. Identità, sottodominio, menu, permessi e storico appartengono alla sede originaria.

Il superadmin può aprire lo stesso Checkout sandbox dal dettaglio della sede predisposta. La suite locale PostgreSQL verifica il passaggio in entrambi gli ordini di conferma Stripe, la ripresa del Checkout e la continuità del sito. [Test del collegamento](../../../services/checkout-api/src/restaurant-merchant-fulfillment.postgres.contract.test.ts)

## Casi limite e verifica

- Sessioni scadute e link Connect interrotti consentono di riprendere il percorso dopo l'accesso. Il callback richiede la stessa identità titolare che ha avviato la richiesta. L'abilitazione del conto si basa sulle capacità confermate da Stripe.
- Doppio invio, webhook duplicati, risposta inattesa e aggiornamenti fuori ordine preservano una singola registrazione e un solo addebito iniziale. Il servizio protegge la transizione di pubblicazione e le prenotazioni economiche con precondizioni nella transazione di scrittura.
- Se un requisito di pubblicazione cambia dopo la lettura, la transazione verifica lo stato corrente. La console conserva il sottodominio inserito e rilegge la sede prima di un nuovo invio in caso di esito incerto. La verifica locale usa PostgreSQL e Stripe simulato. Il recupero delle date storiche da Stripe test è documentato nella configurazione del servizio.
- Le modifiche di fatturazione preservano i campi indipendenti e segnalano i conflitti sullo stesso campo. Dopo un esito incerto si verifica il risultato prima di ripetere una scrittura. La sostituzione della partita IVA può riprendere la stessa operazione dopo un’interruzione. Il pagamento riprende l’intento Stripe della fattura e mostra l’esito pagato dopo la conferma del documento.
- Stripe test è il perimetro di attivazione. Il collaudo con Google, email e Stripe esterni e l'apertura commerciale restano evidenze distinte. D16/D31 includono la decisione sul trattamento IVA e sugli adempimenti fiscali.

Per la console, la verifica locale copre il contratto della UI, i requisiti nel servizio con PostgreSQL e Stripe simulato, e la navigazione sui domini admin e rider. Il recupero dello storico sul progetto Stripe test richiede le credenziali dell'ambiente associato.

[Disegno SDD dell'onboarding](../../design/2026-12-08-restaurant-onboarding/design.md) · [Verifiche locali dell'onboarding](../../design/2026-12-08-restaurant-onboarding/REVIEW.md) · [Disegno SDD della console](../../design/2026-12-08-platform-console/design.md) · [Test UI della console](../../../apps/admin/src/test/restaurant-onboarding-ui.contract.test.tsx) · [Test di pubblicazione](../../../services/checkout-api/src/restaurant-merchant-fulfillment.postgres.contract.test.ts) · [Test delle fatture](../../../services/checkout-api/src/restaurant-onboarding.lifecycle.test.ts) · [Test browser](../../../tests/e2e/operational-domains.spec.ts) · [Configurazione del servizio](../../../services/checkout-api/src/restaurant-onboarding/README.md)
