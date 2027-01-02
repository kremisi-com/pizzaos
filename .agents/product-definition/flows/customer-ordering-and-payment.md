# Ordinazione cliente e pagamento

Nel profilo pubblico con PIZZAOS_PAYMENTS_DISABLED=true Stripe resta disattivato.
Il SuperAdmin può [autorizzare la singola sede](restaurant-onboarding.md#ordini-in-contanti-in-produzione)
agli ordini in contanti. Senza autorizzazione il catalogo resta chiuso, anche
se la sede aveva già attiva l'accettazione. Con autorizzazione, indirizzo,
menu, visibilità, canone, preferenza operativa e regole cliente restano vincolanti.
Si possono attivare offerte e inviare ordini individuali, di gruppo e al banco.
Una carta rifiutata non congela il gruppo. Sono esclusi anticipi online, incasso
esterno e abbonamenti. Dopo la revoca si possono completare o annullare gli
ordini accettati, senza richiedere un pagamento elettronico. Una conferma
ripetuta con la stessa chiave ritrova l'ordine già salvato.
La raccolta contatti della landing resta disponibile.

Anche con Stripe Live, in Produzione una sede senza Connect operativo ha
bisogno del permesso per i contanti. Una sede con Connect pronto mantiene
il proprio flusso. Il vincolo di incasso di una comanda manuale resta valido
per cassa e rider anche dopo un cambio del conto. Il checkout in contanti
omette l'avviso sul rimborso elettronico. Una quota carta già pagata resta
rimborsabile sul conto originale se Connect diventa indisponibile.

Sul client generale del pilota, sia storico sia su client.pilot.pizzaos.app,
un account con più ruoli opera come cliente. La sessione omette i permessi
di gestione e gli ordini sono personali. Il servizio rifiuta l'accesso
alle operazioni riservate, ai canali operatore e alle azioni su ordini
altrui. Il sito della singola pizzeria limita inoltre le letture alla sede.
L'operatore accede separatamente su Admin. [Ingressi T024](../architecture/pilot-deployment.md#ingressi-permanenti-del-pilota-tecnico).

Per nuovi ordini il servizio ricontrolla il telefono dell'account nella stessa transazione dell'impegno economico, con lock condiviso con il profilo: contatto legacy utilizzabile oppure numero verificato. Numeri nuovi/modificati seguono la [verifica SMS/WhatsApp](platform-integrations.md#verifica-del-numero-cliente). Un cambiamento concorrente impedisce di inviare uno snapshot di contatto superato; il recupero di tentativi esistenti conserva il numero originale.

Quando il superadmin [oscura il sito](restaurant-onboarding.md#oscuramento-del-sito-di-una-sede), il cliente può seguire gli ordini già ricevuti e recuperare i relativi pagamenti attraverso **Ordini**. Il servizio rifiuta nuovi ordini e nuovi impegni economici.

La presentazione iniziale dei caricamenti è unica nel layout: pizza centrata senza header/contenuto o messaggi visibili, firma e navbar nel viewport. I marker restano continui fra shell e catalogo; con dati validi i refresh non aggiungono una pizza o il normale messaggio connecting. Errori e retry restano visibili. [Regole e verifica dell’incremento](../../design/2026-12-05-unified-loading/design.md).

## Continuità dei caricamenti operativi

Le route menu/carrello/checkout condividono le letture di sessione, sedi, catalogo e contesto tramite la composizione client. Il catalogo parte appena la sede è validata, senza attendere la sessione o il mount della schermata. La modalità individuale/condivisa dipende ancora dal contesto autorevole. Menu/carrello non attendono lo storico; un nuovo checkout attende la prima lettura autorevole degli ordini. Prezzi finali, disponibilità e permessi rimangono verificati dal servizio.

Nel pilota multisede un draft valido mantiene la propria sede; senza draft si usa la sede ricordata se ancora ammessa, altrimenti la prima disponibile. Il dominio rimane vincolante. Il ritorno caldo con snapshot completi e validi mostra subito le righe note, senza un passaggio da carrello vuoto o caricamento a schermo intero.

Se una risposta checkout arriva dopo lo smontaggio della schermata, non avvia una conferma provider o una riconciliazione dalla schermata chiusa e non ripulisce né sovrascrive draft e marker correnti. Il tentativo originale resta recuperabile tramite il flusso esistente; una risposta tardiva non equivale a un fallimento del servizio. [Casi indipendenti](../../../apps/client/src/test/individual-payment-live-update.contract.test.tsx).

Un cambio route con risorse valide riusa i dati in memoria; revisioni pertinenti, focus/rete e cambio identità provocano riconciliazione. Un errore iniziale non diventa un menu vuoto. Un controllo in background con ultimo contesto riuscito della stessa epoca conserva schermata utilizzabile, draft e campi sicuri: non annulla il clic che riattiva la finestra. Contesto assente, errore precedente, cambio sede o marker storage richiedono invece il recupero prima di nuove azioni. Una sessione conosciuta ma invalidata viene verificata prima di contesti, letture protette o scritture; un cambio epoca scarta il vecchio intento prima della delega, senza inviarlo per il nuovo account. Il servizio verifica atomicamente modalità carrello, permessi, revisione e prezzi. Un errore del controllo blocca e consente retry senza perdere il draft; un pagamento già avviato conserva il proprio tentativo. Il cambio identità/permessi e la revoca ritirano i dati privati della precedente epoca; risposte tardive non possono ripristinarli.

L'icona account resta visibile ma disabilitata finché la sessione non è verificata. La CTA carta mostra «Conferma e paga» senza cifra prima del preventivo autorevole; le stime restano nel riepilogo etichettato. Totale zero confermato, Stripe/3DS, idempotenza e recupero dei tentativi mantengono le proprie regole. Contratti indipendenti `ordering-data.contract.test.ts` e `ordering-loading-states.contract.test.tsx`; [misure, gate e limiti](../../design/2026-12-05-client-loading/design.md).

Prima dell’invio da due schede sullo stesso carrello individuale, il client ricontrolla la bozza e il tentativo salvato. Con Web Locks protegge la prenotazione locale della chiave, la richiesta in corso e gli aggiornamenti del tentativo. Mentre l’invio attende una risposta, anche il recupero da un’altra scheda si ferma. Il secondo checkout ritrova il tentativo già avviato o si ferma se la bozza è superata. La ripresa verifica che la chiave sia ancora attuale prima di inviarla. Se manca o è cambiata, rilegge gli ordini. Una risposta tardiva non sostituisce un tentativo più recente. Il client confronta la bozza con la parte del carrello che può essere salvata. Un indirizzo senza data di acquisizione resta nella richiesta di consegna in corso e non viene aggiunto alla bozza. Un nuovo indirizzo valido salvato in un’altra scheda comporta un conflitto. Il client svuota la bozza persistita solo se la rilettura corrisponde al carrello inviato. Se il salvataggio del carrello vuoto fallisce, verifica di nuovo la corrispondenza prima di rimuovere la bozza. Il blocco riguarda i tentativi e non rende atomiche le modifiche ordinarie del carrello in altre schede.

Lo scambio tra schede richiede lo stesso spazio di archiviazione. Se il browser impedisce la scrittura, il recupero resta in memoria. Se manca lo spazio per il tentativo, il blocco resta alla scheda fino alla risoluzione o alla chiusura della vista. La ripresa dopo la chiusura richiede che il tentativo sia stato salvato. Senza Web Locks la rilettura locale da sola non garantisce l’esclusione simultanea. L’idempotenza del servizio vale per cliente e chiave della richiesta, anche su connessioni distinte. Due acquisti autonomi con chiavi diverse possono avere lo stesso contenuto. [Casi e limiti del collaudo](../../design/2026-12-30-stripe-sandbox/design.md#collaudo-t008-e-t011).

## Stato della specifica

Specifica del flusso individuale persistente, basata sul primo incremento D49-D55 e integrata dagli incrementi successivi sotto indicati. Consolidamento documentale del 25 novembre 2026; le prove conservano la data delle rispettive evidenze. Le decisioni approvate sono nel [registro](../decisions.md).

## Incrementi integrati e responsabilità

Quando il cliente apre `/ordina/carrello` senza prodotti nel carrello individuale, lo sfondo conserva la tonalità superiore su tutta l'altezza e «Powered by PizzaOS» è leggibile sopra la navigazione senza scorrere. L'intestazione e l'azione «Sfoglia il menu» restano disponibili. Su viewport insufficienti o con testo ingrandito è possibile scorrere per raggiungere tutto il contenuto. Copertura verificata localmente: `tests/e2e/individual-cart.spec.ts` a 375×667, 390×740, 390×844 e 1280×800; nessuna nuova evidenza online implicita.

Il servizio `services/checkout-api` possiede prezzi, riserve, ordini, pagamenti e transizioni; client e admin possiedono presentazione e interazioni tramite contratti pubblici. Il percorso di base sotto resta valido e si combina con:

- [Ordine di gruppo](group-ordering.md): carrello condiviso senza scadenza, anticipi per partecipante e saldo finale del creatore, secondo l'approvazione del 27 novembre che aggiorna D61-D63.
- [Coupon e fedeltà](promotions-and-loyalty.md): benefici applicabili sia all'individuale sia al gruppo, D64-D67; sostituiscono l'esclusione iniziale del primo incremento a prezzi ordinari, senza modificarne il contesto storico.
- [Email operative](operational-emails.md): notifiche automatiche del lifecycle, D68-D69. Il contatto per concordare alternative via email/WhatsApp resta manuale.
- [Operazioni e consegne rider](operations-and-delivery.md): assegnazione, avanzamento e problemi di consegna D57-D58 sullo stesso ordine canonico.

Il [menu operativo D79](menu-ordering.md) descrive consultazione, configuratore, scorte, allergeni e sconti sugli extra. Lo stesso preventivo si usa nel percorso individuale, di gruppo e nelle aggiunte.

Card prepagate e abbonamenti sono acquistabili separatamente. Per gli sconti sugli ordini e i dati per la cassa vedere [operazioni della sede](t016-operazioni.md). Lo stato delle prove e i limiti residui sono nella [roadmap](../roadmap.md).

## Obiettivo

Consentire al cliente di comporre un ordine come ospite, autenticarsi al termine senza percepire interruzioni, pagare e seguire l'accettazione del ristorante. Il carrello deve sopravvivere a un reload; ordine e pagamento confermati devono essere recuperabili dallo stato autorevole del servizio.

## Incassi delle sedi registrate

Il sito di una nuova sede diventa raggiungibile dopo la pubblicazione esplicita. Il servizio verifica il diritto a ricevere ordini nella stessa transazione che ammette l’ordine, un nuovo pagamento di gruppo, un’aggiunta o l’acquisto di un piano cliente. La verifica vale anche per un preventivo già mostrato. Un canone sospeso chiude i nuovi invii e conserva la gestione degli ordini e la riconciliazione dei tentativi già riservati. Con un canone valido, una restrizione Stripe disabilita la carta e lascia disponibili i contanti secondo il flusso della sede.

Gli addebiti delle nuove sedi sono diretti sul loro account Stripe. Il tentativo conserva il conto selezionato al momento della riserva. Lettura, annullamento, riconciliazione e rimborso usano lo stesso conto anche dopo un cambio di stato del collegamento. Il browser inizializza Stripe.js per il conto della sede e controlla che corrisponda alla risposta di pagamento prima di confermare. Gli ordini delle sedi pilota continuano a usare l’account Stripe di origine.

### Satispay per gli ordini individuali

Il checkout offre Satispay accanto alla carta solo con conto Connect della sede, pagamenti online disponibili, capability `satispay_payments` attiva e totale tra 0,50 e 999.999,99 EUR. Una verifica non riuscita nasconde il wallet. Il pilota La Pizza Speciale richiede il collegamento della sede tramite il percorso di adozione esistente e l’abilitazione Stripe. Non si sposta l’incasso sulla piattaforma.

Nel contratto HTTP il canale online storico `method: "card"` con `wallet: "satispay"` riserva esclusivamente Satispay. Omettendo il wallet resta la carta. Il servizio vincola la scelta alla chiave idempotente. Il ritorno non prova il pagamento. Il client elimina i parametri Stripe prima di mostrare la pagina, recupera il tentativo dell’utente e consente di riprenderlo. Un rifiuto mantiene la bozza. Conferme, annullamenti e rimborsi seguono l’intento originale anche a browser chiuso. I [rimborsi Satispay](https://docs.stripe.com/payments/satispay) totali o parziali vanno richiesti entro 180 giorni, possono richiedere fino a cinque minuti e non sono revocabili. Restano in attesa fino alla verifica del provider.

Prove locali con Stripe simulato in `restaurant-merchant-fulfillment.postgres.contract.test.ts`, `stripe-connect-payment-scope.contract.test.ts`, `operational-checkout-payment.test.tsx` e `satispay-return.test.ts`. Verificare separatamente capability, passaggio al wallet, ritorno, abbandono e rimborso in sandbox e abilitazione del conto reale. Nessuna estensione a modifiche, saldo di gruppo, abbonamenti o mance.

## Percorso approvato

Il percorso operativo usa un solo carrello per identità e sede. Creazione o ingresso nel gruppo rendono condiviso il carrello; uscita o annullamento riportano a un individuale vuoto secondo le [regole del gruppo](group-ordering.md#uscita-annullamento-e-riordino-carrello-unico). Non esistono un draft individuale sospeso e un condiviso selezionabili in parallelo. Un riordino durante un gruppo aggiunge, dopo conferma, le scelte al proprio contributo modificabile. Le richieste economiche individuali da una scheda obsoleta vengono rifiutate prima dell’invio se il contesto è diventato condiviso.

Le azioni iniziali del client sono «Sfoglia il menu» e «Ordine di gruppo». Il pulsante «I tuoi ordini» non compare in questo blocco; gli ordini restano accessibili dalla navigazione inferiore e lo storico mantiene le azioni di recupero e gestione.

Il menu mantiene 24 px tra l’ultima categoria e il pulsante Carrello. Lo storico «I tuoi ordini» e «Aggiorna ordini» non sono visibili in fondo al menu: compaiono aprendo Ordini nella navbar o un collegamento diretto allo storico o al singolo ordine. Tornare a Ordina o al menu nasconde nuovamente lo storico, anche tramite indietro/avanti. La suite browser del carrello verifica visibilità e spaziatura.

Il checkout `/ordina/checkout` non include lo storico «I tuoi ordini» né «Aggiorna ordini», anche per il cliente autenticato e dopo l'invio. La conferma mantiene «Segui l'ordine», che apre il dettaglio nella pagina `/ordina/ordini`; resta disponibile anche Ordini nella navbar. La suite `tests/e2e/individual-cart.spec.ts` verifica l'assenza della sezione nel checkout e l'accesso allo stato dell'ordine dopo l'invio.

La navigazione inferiore evidenzia **Ordini** su `/ordina/ordini`; le vecchie ancore dello storico e degli ordini sono normalizzate alla pagina dedicata. Menu evidenzia **Ordina**, mentre `/ordina/carrello` e `/ordina/checkout` evidenziano **Carrello**. La POC conserva `/orders`. Verifica: navigazione, pagina Ordini e suite browser operative della candidata.

Nel menu operativo, se una sola sezione contiene prodotti visibili, il suo titolo non compare sotto «Il menu». Con più sezioni visibili, il client mostra titoli e navigazione delle categorie. Le descrizioni restano visibili anche per la sezione singola; i nomi salvati nell'admin non cambiano.

Il checkout operativo è la pagina `/ordina/checkout`, raggiunta dal carrello dedicato. Il reload conserva il draft e il percorso; il recupero di un pagamento esistente resta un tentativo autorevole da riconciliare, anche senza nuovi articoli. Le API mantengono importi, disponibilità e permessi autorevoli.

1. Sull'indirizzo pubblico della sede il cliente trova già il menu della sede e sceglie modalità (consegna o ritiro), prodotti, personalizzazioni e slot. Può iniziare senza autenticarsi. L'origine storica del pilota conserva la scelta della sede.
2. Il carrello e il contesto di checkout si conservano localmente quanto basta per recuperare il percorso dopo reload. La UI mantiene i dati durante il passaggio a login/signup.
3. Prima di inviare l'ordine, il cliente accede o crea un account usando Google o magic link con Auth.js.
4. Dopo l'accesso, il sistema verifica nuovamente prezzi, disponibilità, slot e regole dell'ordine; eventuali differenze sono mostrate e confermate prima dell'invio.
5. Il pagamento carta viene incassato quando l'ordine viene inviato. Sono ammessi anche contanti alla consegna o al ritiro.
6. L'ordine entra in attesa di accettazione del ristorante. Il timeout dal momento di invio è calcolato dalla distanza all'orario di fulfillment richiesto:
   - ASAP o entro 30 minuti inclusi: 5 minuti;
   - oltre 30 e fino a 90 minuti inclusi: 10 minuti;
   - oltre 90 minuti: 15 minuti.
7. Se il ristorante accetta entro il timeout, l'ordine prosegue nel flusso operativo.
8. Se il ristorante non risponde entro il timeout, il sistema annulla l'ordine e avvia il rimborso. Il client mostra l'annullamento e lo stato del rimborso senza promettere un accredito immediato.
9. Se un articolo risulta indisponibile dopo l'invio, il ristorante contatta il cliente via email o WhatsApp per proporre un'alternativa. Se il cliente accetta, l'ordine originale viene annullato; “Ripeti ordine annullato” ricrea il carrello senza il prodotto mancante. Il cliente può modificarlo, aggiungere l'alternativa autonomamente e inviare un nuovo ordine con un nuovo pagamento.
10. Se il cliente non risponde alla proposta, il ristoratore può continuare ad attendere senza scadenza automatica oppure annullare l'intero ordine e avviare il rimborso. L'ordine in attesa è evidenziato in modo persistente nella dashboard admin; non si procede a sostituzione silenziosa o rimozione parziale.
11. Mentre il ristoratore attende, le risorse disponibili e la capacità dello slot restano riservate fino all'accettazione o all'annullamento. Se si procede con un nuovo ordine, si rilascia la riserva dell'ordine originale e si riconvalidano le disponibilità del nuovo carrello.
12. Il cliente può annullare autonomamente mentre l'ordine è in attesa di accettazione. Dopo l'accettazione, per chiedere l'annullamento contatta il ristorante via email o WhatsApp.
13. Se l'attesa di una risposta sull'alternativa supera l'orario richiesto, l'ordine resta in evidenza e le risorse continuano a essere riservate finché il ristoratore non lo risolve manualmente.
14. Gli ordini in contanti non richiedono rimborso se annullati prima del pagamento: il cliente paga al ritiro o alla consegna.

## Correzione delle quantità al checkout individuale

Prima dell'invio, una carenza di disponibilità mostra i prodotti coinvolti, quantità nel carrello e quantità mantenibile. Il servizio checkout calcola i limiti sulle ricette effettive, comprese personalizzazioni, impasti e componenti Box/Menu, sottraendo gli impegni attivi. Scorte e dosi non tracciate mantengono le regole del Magazzino. Non occorre una modifica recente dell'admin per produrre una carenza: bastano quantità superiori alla disponibilità.

Il cliente sceglie **Rimuovi N Nome** per togliere solo le unità in eccesso della riga indicata; con disponibilità zero si elimina la riga. Note e personalizzazioni delle unità rimaste, altre righe, indirizzo, orario e benefici restano conservati. Ogni clic invalida tutti i suggerimenti precedenti e avvia automaticamente una nuova verifica di disponibilità e totale. L'invio richiede sempre un clic separato e una validazione autorevole nella transazione esistente.

Se più righe consumano la stessa risorsa insufficiente, i limiti sono condizionati al mantenimento delle altre righe: la UI spiega che il cliente può scegliere quale ridurre, senza assegnare priorità né eliminare prodotti automaticamente. Un nuovo aggiornamento delle disponibilità può richiedere un'ulteriore correzione. Senza dettagli sicuri si offre **Correggi il carrello**, senza dedurre quantità dal catalogo pubblico. Gli errori commerciali non mostrano **Riprova caricamento**; per un errore tecnico resta **Riprova verifica**.

Le azioni valgono soltanto per sede e righe esatte della verifica corrente. Modifiche del draft, risposte tardive, invalidazioni remote, cambio sede e smontaggio rendono inutilizzabili i suggerimenti precedenti. Al clic si conservano i campi di checkout indipendenti già aggiornati nel draft persistito; se un'altra scheda ha cambiato righe o sede, si richiede di riaprire il carrello senza sovrascriverlo. Il writer locale esistente protegge il contesto individuale da trasferimenti a gruppo o modifica ordine. Durante un tentativo economico incerto le correzioni sono nascoste: il recupero mantiene la richiesta originale e non ripete l'invio con quantità diverse.

Copertura: `services/checkout-api/src/checkout-availability.contract.test.ts`, `apps/client/src/test/checkout-availability.test.tsx` e scenario HTTP/browser reale in `tests/e2e/operational-checkout.spec.ts`. Il checkout gruppo mantiene il proprio percorso di correzione; non usa le nuove azioni individuali. Specifica approvata e dettagli del contratto in [SDD disponibilità](../../design/2026-12-04-checkout-availability/design.md); le prove locali non attestano un nuovo rilascio online.

## Regole di modifica approvate

- Solo il cliente può modificare l'ordine. Fino allo stato accettato incluso può aggiungere articoli e modificare note, senza applicare modifiche che riducono il prezzo.
- Ogni aggiunta che aumenta il totale richiede consenso esplicito e pagamento del delta prima che la modifica diventi effettiva. Se il pagamento non riesce o il cliente non conferma, resta l'ordine originale.
- Dall'inizio della preparazione non sono più consentite nuove aggiunte né aggiornamenti delle note. Le righe già inviate restano immutabili anche prima.
- In caso di accordo via email o WhatsApp su un'alternativa, usare il percorso di annullamento e nuovo ordine; non alterare silenziosamente ordine e pagamento originali.

La richiesta di Andrea dell'11 dicembre 2026 estende D36 allo stato `accepted` incluso: restano ammessi `awaiting_acceptance` e `awaiting_customer`. Il servizio checkout possiede le scritture e verifica cliente proprietario, stato, disponibilità e fingerprint nella transazione che riserva/applica l'aggiunta. Le nuove righe si accodano preservando ordine significativo, note, consegna, fascia e benefici indipendenti; nessun nuovo campo o significato omissione/null viene introdotto. L'avvio della preparazione è atomico rispetto all'ammissione delle aggiunte e viene rifiutato con `payment_unresolved` mentre un delta è in verifica, come già l'accettazione. Un preventivo letto prima della preparazione non autorizza un nuovo invio dopo il passaggio. Richieste già ammesse si recuperano con la chiave originale anche dopo il cambio stato; una risposta incerta richiede riconciliazione prima di nuovi tentativi. Le riletture durante l'accettazione conservano le scelte e richiedono un preventivo corrente, senza aprire il modal di fine modifica. Test: `services/checkout-api/src/entity-ordering-effects.contract.test.ts` (due istanze PostgreSQL: aggiunta/preparazione concorrenti e note indipendenti), `services/checkout-api/src/ordering-service.test.ts`, `apps/client/src/test/order-modification.contract.test.tsx`, `apps/client/src/test/operational-orders.test.tsx` e `tests/e2e/order-modification.spec.ts`. Le prove locali restano distinte dal rilascio online.

Verifica locale dell’incremento dell’11 dicembre 2026: 790 test client e 2.095 test backend passati con Node 24 e PostgreSQL locale esplicitamente configurato; restano 39 test saltati nelle suite di accettazione telefono/integrazioni piattaforma. Superati lint e typecheck dei due moduli, entrambe le build, controllo architetturale, copertura MCP e contratto del registro riallineato. Il percorso `tests/e2e/order-modification.spec.ts` passa su build client di produzione isolata: aggiunte su ordine già accettato, conferma del delta, blocco da preparazione e viste a 375/390/1280 px. La prima esecuzione browser in sviluppo si è fermata sulla navigazione al checkout; le prime suite complete hanno incontrato il database spento/configurazione mancante e modifiche concorrenti poi completate. Questi risultati locali non attestano un nuovo rilascio o un pagamento online.

## Modifica ordine nel carrello

Se si perde la risposta a un’aggiunta in contanti, il servizio può averla già applicata. Anche dopo la ricarica, menu, carrello e checkout indicano che l’esito va verificato. **Recupera esito aggiunta** riutilizza al checkout la richiesta originale con la stessa chiave, senza richiedere un pagamento online o ripetere l’aggiunta. Per la carta rimangono il recupero del pagamento e la conferma del delta. Verifica in `order-modification.contract.test.tsx`.

Da Ordini, **Aggiungi prodotti** apre `/ordina/carrello` in modalità **Modifica ordine**, dopo la rilettura di sessione, ordine e contesto gruppo. Il carrello standard resta conservato integralmente nel suo draft: le sue righe non diventano aggiunte. Le righe già inviate sono mostrate dagli snapshot autorevoli, con quantità, prezzi, personalizzazioni e note, senza controlli di modifica o rimozione. Il menu e le schede prodotto normali compongono solo le nuove righe; il carrello permette di cambiarne quantità, personalizzazioni e note o rimuoverle.

Menu, carrello e checkout mantengono il contesto esplicito e **Annulla modifica ordine**. Il pulsante elimina soltanto la composizione delle aggiunte e ripristina il carrello standard; non annulla l'ordine né un eventuale pagamento pendente. Dopo la conferma riuscita delle aggiunte il contesto termina e il carrello standard resta disponibile. Il gruppo non si apre/trasferisce durante questa modalità; una scheda con il carrello standard superato non può sovrascrivere quello conservato.

Il checkout chiama i port esistenti `additionQuote` e `additions` con le sole nuove righe: mostra il riepilogo canonico, **Da aggiungere** e **Nuovo totale ordine**, senza creare un altro ordine o cambiare consegna, fascia e benefici originali. Modificare le nuove scelte o ricevere una revisione invalida la verifica precedente. Il pagamento usa Stripe già previsto; in caso di esito incerto conserva composizione originale e chiave idempotente, senza credenziali o clientSecret. **Recupera pagamento aggiunta** riprende lo stesso tentativo. Uscire dalla composizione lascia il recupero disponibile nell'ordine.

Il checkout presenta subito le sole nuove righe con quantità, personalizzazioni e note, e verifica automaticamente il totale all'apertura e dopo una variazione valida. Durante l'attesa non mostra importi autorevoli e impedisce la conferma; le risposte superate non riabilitano l'invio. Un errore conserva il riepilogo e offre **Riprova**, senza inviare un'aggiunta. L'aggiornamento non sposta il focus. L'intestazione contiene il ritorno secondario al carrello, l'avviso compatto sui prodotti già inviati e **Annulla modifica ordine**. Una sola azione principale resta nel pannello inferiore sopra la navigazione: conferma e pagamento del delta per carta, conferma dell'aggiunta per contanti, oppure recupero del tentativo esistente. Scelta approvata da Andrea il 3 dicembre 2026; copertura in `order-modification.contract.test.tsx` e `tests/e2e/order-modification.spec.ts`, distinta dalle prove online.

Se la rilettura autorevole trova l'ordine in preparazione (o già avanzato), annullato o completato, menu, carrello e checkout interrompono le nuove aggiunte con un modal bloccante. Il modal comunica la fine della possibilità di modifica o l'annullamento e l'impossibilità di modificare l'ordine. **Torna al carrello** (oppure Escape) elimina automaticamente la sola composizione temporanea corrente e apre il carrello standard conservato, senza richiedere **Annulla modifica ordine**. Non modifica l'ordine server né trasferisce le nuove scelte nel carrello standard. Una composizione sostituita da un'altra scheda non viene eliminata; un errore di uscita resta visibile e permette di riprovare. Un pagamento in corso, pendente o con esito incerto conserva invece il recupero originale, senza essere interrotto dal modal. Le letture superate non possono aprire il modal; sessione diversa, ordine assente o errore di rilettura impediscono nuovi invii senza cancellare le scelte. La composizione browser delle nuove righe scade dopo sette giorni come il draft individuale; gli snapshot ordine e lo stato economico restano nel servizio. Scelta approvata da Andrea il 5 dicembre 2026; regressioni in `order-modification.contract.test.tsx` e `tests/e2e/order-modification.spec.ts`. Il fixture browser verifica la rilettura con reload, senza attestare il trasporto Realtime esterno.

Conferma di Andrea in chat il 2 dicembre 2026. Contratti indipendenti: `apps/client/src/test/order-modification.contract.test.tsx`; percorso browser isolato: `pnpm exec playwright test --config playwright.order-modification.config.ts`. Le prove locali non attestano un nuovo rilascio online.

## Persistenza e autorità dei dati

### Presentazione del checkout operativo

Le proprietà JSON riordinate dal trasporto o dalla persistenza non costituiscono una variazione del riepilogo o del catalogo: a dati equivalenti il primo clic prosegue fino all'invio. L'ordine delle righe e delle scelte resta significativo. Il caricamento di menu e carrello termina senza attendere lo storico account; nel checkout la lettura iniziale degli ordini resta necessaria prima di un nuovo invio.

Se dopo aver ricevuto l'identificativo dell'ordine la riconciliazione fallisce, il client rilegge gli ordini e usa soltanto lo stesso identificativo e acquirente per verificare l'invio già avvenuto. Se lo stato autorevole conferma l'ordine inviato e non annullato, mostra la conferma e conclude il tentativo senza un secondo pagamento. Uno stato pendente o una lettura fallita conserva il recupero del tentativo originale. Regressioni locali in `operational-checkout.test.tsx`, `operational-checkout-payment.test.tsx` e `individual-cart.test.tsx`; percorso browser in `tests/e2e/operational-checkout.spec.ts`. Questi casi non attestano l'esito del tentativo osservato su un dispositivo fisico.

Il 3 dicembre 2026 Andrea approva la verifica implicita: l’ospite vede soltanto **Accedi per completare l’ordine**, senza azione di verifica. Dopo l’accesso, quando i dati necessari sono completi, il riepilogo si aggiorna automaticamente con prodotti, consegna e benefici; le modifiche ravvicinate sono accorpate e le risposte superate ignorate. Gli aggiornamenti non spostano il focus né cancellano i campi compilati. Il telefono resta obbligatorio per l’invio, non per il calcolo del riepilogo.

**Conferma e paga [importo]** e **Conferma e invia ordine** richiedono un preventivo corrente e ricontrollano sempre il carrello prima dell’invio economico. Se il riepilogo coincide, nello stesso clic si crea il tentativo originale idempotente e si procede al pagamento carta o all’invio contanti. Ogni variazione, anche in diminuzione, ferma l’invio e aggiorna il riepilogo: **Il totale è cambiato. Controlla il riepilogo e conferma di nuovo.** Il secondo clic ricontrolla nuovamente. Una variazione delle scelte canoniche a totale invariato richiede di controllare il riepilogo e confermare di nuovo; non viene descritta come un aumento del totale. Un prodotto o una fascia indisponibile richiede correzione senza sostituzioni silenziose. Il servizio mantiene l’ultima validazione autorevole fra preventivo e invio.

Errori di calcolo conservano il carrello, bloccano la conferma e permettono di riprovare il caricamento o correggere i dati; nessun tentativo economico nasce dal solo aggiornamento del riepilogo. Richieste concorrenti o doppi clic non autorizzano invii duplicati. Carta compilata, 3DS e recupero dei tentativi esistenti conservano la stessa istanza dei campi Stripe; un recupero usa la richiesta originale senza un nuovo preventivo. Il checkout finale gruppo applica la stessa regola a totale, anticipi e residuo. POC, anticipi personali e aggiunte restano separati. Test: `operational-checkout.test.tsx`, `operational-checkout-payment.test.tsx`, `individual-payment-live-update.contract.test.tsx`, `persistent-group.test.tsx`; browser `operational-checkout.spec.ts` e `persistent-group.spec.ts`. [SDD corrente](../../design/2026-12-03-implicit-checkout/design.md).

Il telefono viene raccolto dopo l'accesso Google o magic link, soltanto se manca nell'account, anche per gli account già esistenti. Dopo il salvataggio si ritorna al percorso operativo precedente con il carrello conservato. Se il numero è già disponibile il passaggio viene saltato. Nel checkout individuale e dell'organizzatore gruppo il telefono non è modificabile: si usa il contatto salvato e il profilo resta il punto di modifica. Un account già autenticato senza numero raggiunge lo stesso completamento tramite il collegamento nel checkout; la verifica del totale resta possibile ma la conferma è bloccata senza contatto.

Il checkout legge il contatto senza risalvarlo prima di ogni ordine: un errore coupon non comporta una scrittura del telefono. Una lettura fallita blocca la conferma e segnala di riprovare, senza creare un tentativo economico. Dopo cambio account il numero precedente viene rimosso mentre si legge quello nuovo. Il recupero dei tentativi esistenti usa i contatti originali. Nel profilo il cliente può modificare il numero per i prossimi ordini, senza cambiare quelli storici. Contatti account e ordine sono dati distinti; il draft non conserva il telefono. Contratti e casi limite: `contact-completion.test.tsx`, `customer-contact-checkout.contract.test.tsx`, `customer-profile.contract.test.tsx`, `customer-contact.contract.test.ts` e `customer-contact.postgres.contract.test.ts`. Browser: `pnpm exec playwright test --config playwright.checkout-profile.config.ts` (porte 3981/3984, `.next-checkout-profile-e2e`).

Il riepilogo verificato mantiene per le Box la stessa presentazione compatta del carrello, anche nel checkout del gruppo: titolo della Box una volta, prodotti senza ripetere i titoli dei gruppi e gli ingredienti omonimi, quantità, personalizzazioni, supplementi e note cucina conservati. La verifica non reintroduce le ripetizioni. I dati restano quelli del preventivo autorevole; le fasi Menu mantengono le etichette. [Regole e copertura](menu-ordering.md#configurazione-box).

Il checkout individuale `/ordina/checkout` riprende l'intestazione, le superfici e la gerarchia del carrello. Modalità, contatti, pagamento e riepilogo sono distinguibili. Ritiro/consegna e contanti/carta sono alternative visibili e utilizzabili da tastiera. L'indirizzo compare per la consegna; il telefono resta necessario per confermare. I contenuti commerciali continuano a provenire dal catalogo pubblicato.

Il blocco fisso mostra all’ospite la stima dei prodotti e dopo l’accesso il totale autorevole aggiornato automaticamente. La stima include le composizioni e non inventa consegna o benefici. Il prossimo passo è accesso o conferma; il motivo di un blocco è leggibile vicino all’azione. Lo spazio finale permette di leggere e raggiungere l’intero form sopra blocco e navbar, anche su mobile.

Il calcolo automatico non invia un ordine e non sposta il focus al riepilogo. La fascia prevista per «Appena possibile» è distinta dall’orario confermato dal servizio. Modificare modalità, indirizzo, fascia, note o benefici invalida il preventivo e avvia un nuovo calcolo; lo stesso avviene se il catalogo cambia nelle condizioni rilevanti. I campi già compilati restano disponibili.

Un tentativo irrisolto o un pagamento carta precedente hanno precedenza sul nuovo invio. Il checkout permette di recuperare l'ordine originale anche a carrello vuoto, conservando identità del tentativo e autorità del servizio. Il totale zero verificato non raccoglie dati carta. Dopo successo resta «Segui l'ordine», senza aggiungere lo storico alla pagina. Requisiti e verifiche dell'incremento: [SDD checkout](../../design/2026-11-27-checkout-alignment/design.md); prove locali e online restano distinte.

Il cliente apre **Carrello** dalla navigazione o dal menu: `/ordina/carrello` mostra prodotti, personalizzazioni, note, quantità a passi, rimozione e svuotamento con la presentazione del POC. Diminuire da uno elimina la riga. Il carrello vuoto propone il menu senza accesso al checkout. I prodotti rimossi dal catalogo o esauriti restano visibili e rimovibili. La stima include le personalizzazioni correnti di Pizza e Menu; non aggiunge un costo di consegna fittizio. **Vai al checkout** apre `/ordina/checkout` con consegna e pagamento già aperti. Menu, carrello e checkout rileggono lo stesso draft locale; il preventivo server conferma disponibilità, benefici e importo da pagare.

Il ripristino delle righe precede la risposta del catalogo: fino all'arrivo del catalogo della sede corretta il carrello mostra il caricamento, senza righe, falsi avvisi di rimozione, ID tecnici o collegamento checkout. In caso di errore mantiene il draft e consente di ripetere anche la richiesta catalogo. Dopo una risposta riuscita, i prodotti realmente mancanti restano rimovibili con l'avviso italiano esistente come nome, senza esporre identificativi. Il draft normalizza i riferimenti del catalogo importato al prefisso PizzaOS conservando personalizzazioni, note, quantità e scadenza; i retry economici conservano il payload originale. Copertura: `individual-cart.test.tsx`, `individual-draft.test.ts` e `tests/e2e/individual-cart.spec.ts` con catalogo rallentato.

Nel carrello operativo il fondo è uniforme a tutta larghezza, senza sfumature o rettangoli decorativi vuoti in fondo alla pagina; su desktop il contenuto conserva una larghezza di lettura limitata. Il totale stimato e il collegamento al checkout restano fissi sopra la navigazione inferiore durante lo scorrimento. Anche con molte righe, a fondo pagina il riepilogo e «Svuota carrello» sono leggibili e raggiungibili senza sovrapposizioni con il blocco checkout. Regressione locale: [suite browser del carrello](../../../tests/e2e/individual-cart.spec.ts), con viewport mobile e desktop; nessuna nuova evidenza online.

Il pagamento carta del pilota usa Stripe Elements e credenziali sandbox; non usa il pagamento simulato del POC. Il recupero del tentativo e la riconciliazione restano nel servizio: una risposta incerta non autorizza un secondo ordine. Dal menu, **Completa pagamento esistente** raggiunge il checkout per riprendere il pagamento sicuro anche a carrello vuoto. Le vecchie rotte `/cart` e `/checkout` in modalità operativa raggiungono le schermate corrispondenti; la sessione demo conserva l'isolamento POC. [Contratti e prove del carrello](../../design/2026-11-26-client-cart/design.md).

I job riprovano gli esiti economici incerti, ma smettono di verificare automaticamente un intento quando il provider ne conferma l'annullamento. La certezza viene conservata dal server anche dopo riavvio, senza eliminare l'ID storico o cambiare le etichette del pagamento. Vale anche per gli intenti delle aggiunte; una quota ancora incerta mantiene il proprio recupero. Un vecchio stato cancelled/failed senza conferma non è sufficiente per fermare i retry. Il recupero esplicito autenticato può chiedere una nuova verifica autorevole dello stesso intento: un incasso tardivo segue il rimborso idempotente previsto. Le normali GET non interrogano Stripe. [Contratti indipendenti](../../../services/checkout-api/src/terminal-cancellation.contract.test.ts).

- `localStorage` conserva carrello, personalizzazioni, note, sede, modalità e slot. Non sincronizza il carrello su altri dispositivi e non è il registro autorevole degli ordini.
- Non memorizzare credenziali, segreti o dati della carta nel browser storage.
- Dopo l'invio, il client deve poter recuperare ordine e stato pagamento dal servizio anche dopo reload o perdita della sessione UI.
- Prima dell'invio, validare nuovamente prezzi, scorte e slot sul server; segnalare i conflitti e richiedere conferma del nuovo riepilogo quando cambia il totale.

## Aggiornamenti admin

La dashboard admin è il canale operativo per nuovi ordini e scadenze; si aggiorna tramite revisioni Neon Realtime e riallineamento alla riconnessione, che sostituiscono il trasporto precedente di D40/D54. Non interroga periodicamente i dati. I contatti per concordare alternative via email/WhatsApp sono avviati manualmente. Le email automatiche del lifecycle sono descritte nella [specifica email operative](operational-emails.md).

## Sottodomini delle sedi

Per D76, il superadmin usa **Profilo → Sottodominio ordini**. Per una sede esistente senza indirizzo pubblico, digita una sola etichetta, per esempio `lapizzaspeciale`, e sceglie **Salva e conferma**. Uscire dal campo, premere Invio nel campo o modificare altre impostazioni lascia l'etichetta in bozza. In creazione vale la conferma esplicita **Crea sede**. Il Profilo mostra il link dopo aver ricevuto il valore confermato dal servizio. L'etichetta resta fissa per mantenere validi i link condivisi.

Il Profilo usa la coda revisionata di `StoreProfileApi`; il servizio salva l'assegnazione nella transazione di configurazione della sede, preservando il sottodominio in caso di omissione e rifiutando tentativi di rimozione o modifica. Solo il superadmin può assegnarlo. Etichette irregolari, riservate o già assegnate vengono rifiutate; per due richieste concorrenti vale l'unicità del sottodominio e una sede può avere una sola etichetta. Dopo un errore il campo conserva il valore digitato e un nuovo invio richiede **Salva e conferma**. In caso di risposta incerta la coda rilegge la configurazione prima di qualsiasi reinvio. Una rilettura che conferma l'assegnazione mostra il link anche se la risposta alla scrittura è andata persa. La bozza resta legata alla sede aperta. [Verifica Profilo](../../../apps/admin/src/test/profile-autosave.test.tsx); [verifica servizio](../../../services/checkout-api/src/store-subdomains.test.ts).

Il cliente ordina sul sottodominio della sede. Menu, disponibilità, storico cliente, eventi e wallet sono limitati alla stessa sede. Un carrello o un gruppo di un'altra sede viene rifiutato. Un host senza associazione mostra **Sito ordini non configurato**. La chiusura ordini della sede conserva il menu e mostra lo stato di sospensione. Google e link email concludono l'accesso nell'host della sede con cookie limitati a quell'host.

Verifica locale della conferma esplicita: 598 test admin, 12 test del servizio sui sottodomini, lint, typecheck, build admin e controllo architettura riusciti. Collaudo online da eseguire dopo il rilascio.

[Requisiti](../../design/2026-11-23-store-subdomains/store-subdomains/REQUIREMENTS.md) · [Test HTTP](../../../services/checkout-api/src/store-subdomains.test.ts) · [Prova browser](../../../tests/e2e/store-subdomains.spec.ts) · [Configurazione hosting](../architecture/pilot-deployment.md#sottodomini-delle-sedi).

## Indirizzo di consegna

Per la consegna, D77 introduce il campo **Indirizzo completo** anche per l’ospite. Digitando via, civico e comune si ottengono suggerimenti con priorità vicino alla sede scelta. È possibile identificare prima la via e completare il numero civico. Il calcolo automatico del totale richiede la scelta di un indirizzo completo. Il servizio usa il punto restituito dalla ricerca per applicare le [fasce di distanza della sede](../../../services/checkout-api/README.md#persistence-and-scaling).

- Modificare il testo annulla la scelta e il preventivo precedenti. Il carrello conserva soltanto l’indirizzo selezionato. Gli indirizzi completi già salvati restano riutilizzabili.
- In modalità consegna, nel checkout operativo individuale e in quello del creatore del gruppo, **Usa La Mia Posizione** chiede il permesso del browser al clic. Il servizio ricava via e civico e il client compila il campo editabile, usando il punto del civico per verificare la consegna. L'utente può correggere l'indirizzo prima di confermare l'ordine. Se il permesso è negato, la posizione non è disponibile o non si trova un civico, il cliente conserva il valore corrente e può riprovare o scrivere a mano. Una modifica manuale, l'uscita dalla consegna o un cambio di sede, gruppo o blocco del checkout annullano l'operazione in attesa. La posizione del dispositivo è usata per la sola ricerca.
- Se l’indirizzo è fuori zona, il servizio chiede di correggerlo o scegliere il ritiro. Nel checkout operativo individuale e del gruppo, il messaggio nel riepilogo fisso è rosso e la pagina scorre automaticamente alla scelta Modalità, dove è visibile «Ritiro in pizzeria», spostando il focus sul gruppo di opzioni. La modalità resta quella scelta dal cliente; scegliendo il ritiro o modificando la composizione si elimina l’errore precedente e si verifica nuovamente il totale. Lo scorrimento rispetta la preferenza di movimento ridotto. Regressione locale: `apps/client/src/test/operational-checkout.test.tsx`, `apps/client/src/test/persistent-group.test.tsx` e `tests/e2e/operational-checkout.spec.ts`; nessuna nuova evidenza online. Se la ricerca non restituisce risultati, il campo invita a precisare via, civico e comune. In caso di errore si può ritentare la ricerca o passare al ritiro.
- La card di conferma si nasconde quando la tastiera riduce il viewport durante la compilazione e ricompare alla chiusura, anche se il campo resta a fuoco. I suggerimenti rimangono scorribili e selezionabili; zoom e variazioni ordinarie della barra browser non devono nascondere la card. La regola è condivisa da checkout individuale e gruppo tramite `OrderActionDock`.
- Il servizio checkout gestisce Google Places API (New) tramite `GOOGLE_MAPS_API_KEY` server-only: autocompletamento italiano con priorità vicino alla sede e risoluzione dei civici con Place Details. Via e numero devono essere presenti nei componenti restituiti da Google prima di usare le coordinate; una via senza civico resta un suggerimento da completare. Nessuna coordinata viene inventata dal testo. Il campo mostra l’attribuzione Google Maps. Il Profilo admin conserva Geoapify per la ricerca della sede.
- Il pulsante di posizione usa Google Geocoding API con la stessa chiave server. Il lookup richiede che la chiave sia autorizzata anche per Geocoding. Le verifiche locali coprono browser con posizione simulata, assenza di civico, permessi, risposte superate e contratto HTTP. [Requisiti GPS](../../design/2026-12-07-delivery-location/delivery-location/REQUIREMENTS.md) · [Test client](../../../apps/client/src/test/delivery-address-location.test.tsx) · [Browser individuale](../../../tests/e2e/operational-checkout.spec.ts) · [Browser gruppo](../../../tests/e2e/persistent-group.spec.ts).
- La chiave assente o un errore Google rende indisponibile la ricerca con il retry già previsto; il ritiro resta disponibile. La selezione non modifica la richiesta originale di un tentativo da recuperare.
- Regressioni locali: `apps/client/src/test/order-action-dock.test.tsx`, `services/checkout-api/src/delivery-address-provider.test.ts`, `services/checkout-api/src/delivery-address-http.test.ts` e `tests/e2e/operational-checkout.spec.ts` (viewport ridotto come simulazione della tastiera). La prova sul dispositivo fisico e la ricerca reale Google richiedono verifiche distinte.

[Requisiti](../../design/2026-11-23-delivery-address-autocomplete/delivery-address/REQUIREMENTS.md) · [Test HTTP](../../../services/checkout-api/src/delivery-address-http.test.ts) · [Percorso browser individuale](../../../tests/e2e/individual-ordering.spec.ts).

## Pianificazione attiva

Quando la sede attiva la [pianificazione](operations-and-delivery.md#pianificazione-della-sede), gli orari del singolo servizio delimitano le aperture. Il servizio genera le fasce normali e flessibili con passo indipendente, senza attraversare pause o giorni. Il selettore conserva l'intera promessa. Per una fascia flessibile virtuale i due identificativi coincidono e devono appartenere al catalogo flessibile ricalcolato dal server. Un identificativo normale duplicato non dà diritto allo sconto. La percentuale configurata si applica al netto non prepagato dei prodotti con arrotondamento per difetto, esclusa la consegna. L'orario del ritiro vincola l'inizio fascia.

Il preventivo espone gli identificativi prenotabili e un suggerimento per giorno e tipo di finestra a domicilio. Il suggerimento usa il minor incremento stimato di percorso e non cambia la scelta del cliente. Appena possibile conserva la prima fascia normale fattibile. La proposta non riserva. Il checkout rilegge ordini, pagamenti in corso, configurazione e rider attivi dopo i lock della sede. Il gruppo impegna il carico intero alla conferma finale. Un'aggiunta verifica l'intera comanda nella promessa originale o riprogrammata. La disattivazione conserva gli impegni e usa i cicli dei forni del Profilo.

## Calendario e capacità

La sede configura orari separati per cucina, ritiro e consegna nel proprio fuso orario. Le eccezioni datate sostituiscono il giorno settimanale. Per i prossimi quattordici giorni la promessa deve iniziare nel futuro e rientrare per intero nel servizio scelto. La sede senza configurazione operativa non accetta nuovi checkout. Un ordine già confermato conserva la propria finestra anche dopo una modifica.

In manuale una pizza di qualsiasi formato occupa un posto. Si contano anche i panini configurati nel Menu e le quantità dei singoli componenti di Menu e Box. Gli altri prodotti occupano zero posti. Anche a forno pieno restano necessari disponibilità del servizio, scorte e verifica commerciale. I cicli interi di ciascun forno sono condivisi fra servizi. Una consegna consuma capacità prima della fascia, secondo l'anticipo configurato. Si possono usare cicli precedenti per una richiesta superiore al massimo teorico della fascia solo preservando gli impegni e la freschezza dalla prima sfornata fino all'inizio del ritiro o alla fine della consegna. L'ordine esterno usa prima la riserva.

Il checkout singolo e di gruppo rivaluta il carrello canonico. **Appena possibile** usa la prima finestra disponibile. Se una scelta precisa diventa indisponibile il servizio restituisce le alternative fattibili e richiede una nuova selezione. Una conferma concorrente sull'ultimo posto causa un conflitto. La prenotazione e gli eventuali impegni per il pagamento sono atomici. Una ripetizione idempotente recupera l'ordine originale.

[Requisiti del calendario](../../design/2026-11-23-order-calendar/calendar/REQUIREMENTS.md) · [Prove del servizio](../../../services/checkout-api/src/order-calendar.test.ts) · [Percorso browser](../../../tests/e2e/order-calendar.spec.ts).

### Scelta di data e orario

In assenza di fasce disponibili, il messaggio che richiede di aggiornare la disponibilità è rosso e preceduto da un triangolo con punto esclamativo, sia per «Appena possibile» sia nella scelta degli orari. Il testo e le regole di disponibilità restano invariati. Prima che il catalogo della sede sia caricato, il selettore non mostra né questo avviso né una previsione di disponibilità: dati ancora sconosciuti non equivalgono a fasce assenti. All'arrivo del catalogo mostra le fasce o l'avviso secondo i dati ricevuti, anche per la modalità flessibile. Copertura locale: `apps/client/src/test/order-slot-timing.acceptance.test.tsx`; nessuna nuova evidenza online implicita.

In manuale il checkout singolo e di gruppo presenta **Appena possibile** e **Scegli orario**. Una fascia completa rimane riconoscibile e disabilitata. Le finestre flessibili dipendono dalla pianificazione e dallo sconto configurato.

Il giorno corrente nel fuso sede è la scelta iniziale. **Cambia data** apre un pannello dal basso con i giorni del catalogo, data selezionata e chiusura senza modifiche. Scegliere una data chiude il pannello, aggiorna gli slot e richiede una nuova scelta dell'orario; una selezione incompleta blocca il calcolo automatico e la conferma e non equivale ad Appena possibile. Il pannello supporta tastiera, Escape e ritorno del focus al comando di apertura.

Le finestre flessibili esistono solo in automatico. Il riepilogo non ripete l’orario già visibile. Lo sconto configurato vale sui prodotti ancora da pagare dopo gli altri benefici, esclusa la consegna. L'aggiunta non riapplica lo sconto. Gli identificativi inviati e il preventivo verificato rimangono nel tentativo originale per il recupero.

Il client associa le richieste della sessione a un UUID casuale in memoria. Al primo tentativo osservato il servizio pianifica la scadenza a 24 ore. La tabella temporanea non contiene nomi, indirizzi, carrello o coordinate. Il riferimento operativo è un HMAC dell'ordine associato alla sede. Il job verifica l'invio effettivo, distingue pagamento fallito e ancora pendente e sostituisce le sessioni scadute con totali per sede, giorno, ora, servizio e motivo. I conteggi sono osservazioni parziali. Un ricaricamento può iniziare una nuova sessione. Le fasce già disabilitate prima di una selezione esplicita non sono preferenze osservate.

## Decisioni e fonti correnti

Le regole del flusso sono approvate da D18/D49, D27/D42/D50, D24/D41/D51, D23/D52, D17/D30/D40/D54 e D28/D29/D55, integrate da gruppo/promozioni/email D61–D69 e dalle successive decisioni menu/calendario. L'esclusione iniziale di queste estensioni dal primo incremento non è più un limite del flusso corrente. L’acquisto dei piani segue il [flusso profilo](customer-profile.md). D16/D31 continuano a riguardare l'avvio in esercizio.

La [configurazione sede](store-configuration.md) descrive il salvataggio concorrente: una bozza precedente a consumo scorte, pubblicazione o altra modifica non può sovrascrivere lo stato canonico. I controlli di versione sono verificati localmente; il [registro online](../../../services/checkout-api/online-deployment.md) distingue i rilasci effettivi. [SDD storico individuale](../../design/2026-11-05-individual-ordering/design.md).

## Casi limite e verifiche

Gli aggiornamenti operativi usano le revisioni Neon e la rilettura delle API canoniche. La route residua `GET /v1/pilot/events`, priva di consumer runtime, è ritirata e restituisce404; il metodo `events` non fa più parte dei port individuali. Il recupero del pagamento e dello stato ordine mantiene le API canoniche. Le revisioni ordine continuano ad avanzare; gli eventuali eventi/cursori storici restano congelati fino alla migrazione verificata. [Test pubblico del ritiro](../../../services/checkout-api/src/events-retirement.contract.test.ts).

La [diagnostica backend D73](backend-observability.md) aggiunge correlazione `requestId`, 500 `internal_error` e 503 per dipendenze temporanee. Un errore tecnico durante checkout non autorizza un nuovo tentativo di pagamento: recuperare sempre l'ordine/idempotency key esistente. Le verifiche HTTP distinguono firma webhook errata da guasto dopo verifica; la diagnostica dei pagamenti incerti conserva stato pending e unicità dell'ordine. [Test operativi indipendenti](../../../services/checkout-api/src/diagnostics-operational.acceptance.test.ts).

Questi scenari restano requisiti di regressione; l'elenco non certifica che ogni variante sia verificata online.

- Login completato in una nuova scheda o su dispositivo diverso da quello del carrello.
- Prezzo, ingrediente o slot cambiato durante il login.
- Reload durante autenticazione, pagamento o attesa 3DS.
- Doppio invio o retry di rete: una sola creazione ordine e un solo addebito.
- Carta rifiutata, 3DS abbandonato, servizio pagamenti non raggiungibile, pagamento riuscito ma risposta persa.
- Rifiuto esplicito e annullamento automatico allo scadere del timeout.
- Ordine in attesa di alternativa, sostituzione concordata via email/WhatsApp e ricreazione del carrello da ordine annullato.

Le Box/Menu contenenti pizze mantengono uno snapshot JSON valido anche quando la composizione rimuove i metadati alimentari dei topping inclusi. Questi campi opzionali vengono omessi; il recupero del checkout carta riusa ordine e pagamento originali. Copertura PostgreSQL: [checkout e recupero per entità](../../../services/checkout-api/src/entity-ordering.contract.test.ts).

Verifiche pertinenti: [servizio ordini](../../../services/checkout-api/src/ordering-service.test.ts), [recupero client](../../../apps/client/src/test/individual-recovery.test.tsx), [draft](../../../apps/client/src/test/individual-draft.test.ts) e [browser individuale](../../../tests/e2e/individual-ordering.spec.ts). [Strategia e prerequisiti dei test](../../../docs/testing/strategy.md). La prova su dispositivi fisici distinti resta aperta nel verbale online.


## Dettagli confermati di checkout

Draft locale per 7 giorni dall'ultima modifica; leggere o autenticarsi non rinnova la scadenza. Quantità, personalizzazioni, note, sede, modalità, slot e indirizzo scelto sono dati browser-owned; credenziali, contatti ordine e dati pagamento non vengono memorizzati nel draft. Metadati di recupero del tentativo (identificatore/chiave, senza segreti) consentono retry sicuro.

Lo stato dopo l'invio è recuperato dal servizio. Ordine annullato e rimborso sono stati distinti: l'interfaccia mostra in corso/fallito/eseguito secondo conferma provider. L'operatore può ritentare un rimborso fallito senza riaprire l'ordine. Una perdita di connessione non autorizza un nuovo addebito.

Il [recupero delle personalizzazioni obsolete](menu-ordering.md#recupero-delle-personalizzazioni-obsolete) propone la rimozione delle opzioni non più offerte senza salvare finché il cliente non conferma. La conferma modifica il draft, non riserva scorte e non sostituisce il preventivo server. Se il catalogo cambia dopo il riepilogo, il checkout richiede una nuova verifica. Ordini esistenti e tentativi incerti conservano rispettivamente snapshot acquistato e richiesta originale.


## Pagina Ordini cliente

Le schede operative usano data e ora di creazione come intestazione al posto del codice, nel formato `2 dicembre 2026 - 16:43`, conservando il fuso della sede già previsto dalla schermata. Non ripetono la data sotto i prodotti. «Vedi dettagli» rivela «Codice Ordine:» e il codice completo sulla riga successiva; lo storico resta chiuso salvo collegamento diretto al singolo ordine. Gli ordini in corso mantengono i dettagli inizialmente aperti. Copertura: `apps/client/src/test/operational-orders.test.tsx` e `tests/e2e/customer-orders.spec.ts`.

Nello storico operativo lo stato compare nella colonna destra sotto il totale. «Riordina» è un pulsante solo testo, senza bordo e in colore secondary della sede, allineato a destra sulla stessa riga di «Vedi dettagli». Aprire i dettagli non sposta il riordino sotto il contenuto; focus da tastiera e blocchi durante comandi o pagamenti irrisolti restano disponibili.

La navigazione inferiore apre `/ordina/ordini`, una pagina dedicata con intestazione e storico compatto del POC. Ogni ordine in corso mostra stato server, timeline per consegna/ritiro, prodotti e totale acquistati; i terminali e i pagamenti falliti sono nello storico con dettagli e **Riordina**. Sono raggiungibili più ordini attivi. Il catalogo corrente non riscrive prezzi o composizioni già acquistati.

L'ospite vede l'invito ad accedere, con ritorno alla pagina Ordini. Caricamento, assenza ordini, errore e riprova sono espliciti. La revoca della sessione elimina i dati riservati dalla vista. Revisioni Neon Realtime e l'icona di aggiornamento a destra di **Storico** rileggono il servizio senza avanzamenti locali né perdita delle note in bozza. L'icona è grande quanto il testo e usa il colore secondary della sede; sostituisce il pulsante testuale e conserva il nome accessibile **Aggiorna ordini**. Ruota almeno un giro per le letture automatiche e manuali, prosegue finché ci sono richieste pendenti e si ferma anche dopo errori; durante l'aggiornamento o un comando non accetta altri clic. La preferenza di movimento ridotto elimina la rotazione mantenendo lo stato accessibile. Il rinnovo dell'autorizzazione non interroga periodicamente gli ordini. Un errore transitorio conserva l'ultima lettura; una risposta precedente non sovrascrive quella nuova. Copertura dell'indicatore: `apps/client/src/test/operational-orders.test.tsx` e `tests/e2e/customer-orders.spec.ts`.

Nel dettaglio ordine, **Aggiorna note** e **Aggiungi prodotti** sono affiancati e occupano insieme tutta la larghezza disponibile. **Annulla ordine** occupa tutta la riga successiva con bordo rosso. Se una delle azioni di modifica non è disponibile, quella rimasta occupa la riga. Le note restano modificabili prima della preparazione; l'annullamento cliente è disponibile soltanto prima dell'accettazione. Le aggiunte conservano preventivo e pagamento canonici, con le preferenze alimentari dell'account. Pagamento in verifica e rimborsi in attesa, falliti o completati restano distinti dall'avanzamento ordine. **Verifica pagamento** riconcilia il tentativo; **Completa pagamento esistente** apre il checkout con il riferimento dell'ordine, senza generare un nuovo checkout.

**Riordina** ricrea il draft operativo con quantità e personalizzazioni acquistate e note correnti, senza la fascia precedente, benefici commerciali o prodotti segnalati indisponibili. Un pagamento incerto o un tentativo persistito blocca la scrittura; il catalogo corrente e il preventivo successivo confermano disponibilità e prezzi. Non viene inviato alcun ordine automaticamente. Il link **Vai al carrello** appare solo dopo il salvataggio riuscito; errori storage non dichiarano il successo.

Conferme individuali e gruppo raggiungono la pagina dedicata. Le vecchie ancore `/ordina#i-tuoi-ordini` e `/ordina#ordine-ID` vengono normalizzate mantenendo il riferimento; `/orders` in modalità live raggiunge la pagina operativa, mentre la demo conserva il proprio schermo e repository locali. Reload e cronologia mantengono la sezione corretta.

Verifica locale: [contratto della schermata](../../../apps/client/src/test/operational-orders.test.tsx), [browser con servizio isolato](../../../tests/e2e/customer-orders.spec.ts), `pnpm exec playwright test --config playwright.customer-orders.config.ts`. Prove locali e stato online restano distinti.

Le righe singole di prodotti presenti soltanto in categorie nascoste richiedono correzione del carrello: il preventivo canonico restituisce `product_unavailable`, anche per riordini o richieste dirette. I componenti dentro Box/Menu restano validi; ordini confermati e contributi già pagati mantengono gli snapshot. [Regole di visibilità delle categorie](menu-ordering.md#categorie-non-visibili).


### Posizione del rider e arrivo stimato

L'acquirente autenticato apre i dettagli di un ordine a domicilio in consegna. Per un ordine di gruppo l'acquirente è l'organizzatore. Quando il rider condivide la tappa corrispondente, la mappa Google mostra i due punti, il percorso stradale e i minuti stimati all'arrivo. Auto e scooter usano lo stesso profilo auto. La bici usa il profilo dedicato. I minuti sono una stima del viaggio, mentre l'avanzamento continua a provenire dall'ordine canonico.

La revisione di tracciamento rilegge soltanto il dettaglio. Quando il punto scade o viene revocato, il dettaglio rimuove mappa e stima e indica che la posizione è indisponibile. Se il fornitore del percorso risponde con un errore, i due punti restano visibili. Il ritiro e gli ordini terminali omettono la mappa. [Condivisione nell'area rider](operations-and-delivery.md#condivisione-della-posizione) · [Prova browser](../../../tests/e2e/delivery-tracking.spec.ts)

Con «posizione rider simulata» attivo dal Profilo, il dettaglio in consegna sostituisce il GPS con uno spostamento di prova dalla sede alla destinazione. Il cliente vede l'indicazione di simulazione. La posizione fittizia resta nel browser e non modifica l'ordine o la condivisione del rider. Spegnere lo switch ripristina il GPS reale. [Prova browser](../../../tests/e2e/delivery-tracking.spec.ts)

## Invito alle notifiche dopo l’invio

Dopo la submission autorevole, il checkout individuale e quello finale dell'organizzatore mostrano una pagina di conferma al posto di form, riepilogo e carrello vuoto. Un unico titolo **Ordine inviato** e il messaggio **Il ristorante deve ancora accettarlo.** (solo mentre lo stato canonico è `awaiting_acceptance`) sostituiscono i due avvisi precedenti. **Segui l'ordine** apre `/ordina/ordini#ordine-ID`; **Menu** torna al menu. La conferma è una vista dedicata nello stesso percorso checkout, senza stato locale persistito: reload e recupero mantengono i flussi esistenti. Il titolo riceve il focus. Pagamenti pendenti, 3DS, anticipi e invii falliti non mostrano un invio riuscito. L'invito push si sovrappone alla pagina come modale e non sposta il contenuto.

La conferma presenta uno sfondo bianco uniforme fino al footer. Esito, azioni e «Powered by PizzaOS» devono essere visibili senza scorrere nelle viewport mobile standard, con il footer sopra la navigazione fissa; se altezza disponibile o ingrandimento testo non bastano, il contenuto resta scorrevole. Adeguamento visivo richiesto da Andrea il 2 dicembre 2026; copertura in `operational-checkout.spec.ts` a 375×667, 390×740, 390×844 e 1280×800.

Approvato da Andrea il 2 dicembre 2026 sulla base dei mockup; nessuna aggiunta di loghi o nomi. Contratti: `operational-checkout.test.tsx`, `order-push.test.tsx`; prove browser: `operational-checkout.spec.ts`, `order-push.spec.ts`. Le prove locali non attestano un nuovo rilascio online.

Dopo submission autorevole, il cliente può attivare gli aggiornamenti push dal banner con Ok/Non ora. Pagamenti pending e tentativi incerti completano prima il flusso esistente. Le regole di consenso, destinatari, logout, iOS e gestione errori sono nella [fonte F15](order-push.md). La verifica locale non attesta la disponibilità delle push sul deploy.

Durante la conferma carta individuale, inclusi primo invio e recupero dello stesso pagamento, una lettura remota processing/requires_action non sostituisce i campi sicuri compilati mentre Stripe/3DS li sta ancora usando. L'operazione conserva un solo ordine/tentativo e continua a ricevere lo stato canonico; dopo la conferma torna a presentare il relativo esito o recupero. Nessun dato carta o clientSecret nello storage. [Contratto indipendente](../../../apps/client/src/test/individual-payment-live-update.contract.test.tsx).

## Garanzia sui prezzi del carrello

Il primo articolo apre 15 minuti di garanzia per prezzi dei prodotti e supplementi. Il cliente può prorogarla una volta di 5 minuti prima della scadenza. Menu, schede, carrello e preventivo usano il listino della garanzia. Un prezzo già cambiato tra la visualizzazione del primo articolo e il suo inserimento richiede di verificare l'importo prima di attivare il timer.

Il client non presenta promesse di prezzi garantiti, fasce informative permanenti o popup di proroga/scadenza. Il carrello individuale e condiviso conserva in alto a destra l'icona con il solo tempo residuo numerico, accessibile come «Tempo residuo del carrello». Il tempo si ferma a zero durante la rilettura autorevole; nessun comando di proroga è esposto nell'interfaccia. Le regole temporali e i contratti del servizio restano invariati.

Gli avvisi compaiono nella pagina solo quando necessari: «Verifica del carrello in corso…», «Alcuni prodotti o prezzi sono cambiati. Controlla il carrello prima di continuare» e «Conferma gli aggiornamenti». Le variazioni effettive conservano il dettaglio prima/ora e le scelte indisponibili richiedono correzione o rimozione. In errore è disponibile la riprova della verifica. La conferma resta bloccata finché verifica o revisione sono pendenti; quantità, note e personalizzazioni restano conservate. Le azioni continuano a usare revisioni e riconciliazione del servizio, senza modifiche ai contratti di scrittura. Copertura locale prevista: `individual-cart.test.tsx`, `persistent-group.test.tsx` e scenario «verifica carrello individuale» in `tests/e2e/persistent-group.spec.ts`; nessuna nuova evidenza online implicita.

Verifica locale dell’11 dicembre 2026: suite client completa (781 test prima delle due nuove regressioni), 17 test carrello individuale con risposta interrotta prima/dopo commit, 77 test gruppo, 2 test lifecycle abbinamenti e 2 scenari browser individuale/gruppo superati. Browser individuale verificato a 375, 390 e 1280 px, incluso checkout senza fascia. Lint, typecheck e confini architetturali superati; nessuna nuova verifica online. Una riesecuzione intermedia browser durante modifiche attive e una verifica temporale del lifecycle hanno fallito; la riesecuzione finale dei due scenari browser e quella isolata del lifecycle sono passate.

Sul medesimo browser il draft recupera la garanzia con il tempo residuo. Alla scadenza conserva quantità, note e scelte, mostra il prezzo precedente e il nuovo prezzo delle righe variate e offre conferma o svuotamento. La conferma apre 15 minuti ai prezzi correnti. Un vecchio draft senza garanzia viene ripristinato con richiesta di verifica. Una composizione modificata durante la garanzia richiede di rivedere la singola riga al prezzo corrente, lasciando protette le altre. Per una scelta non più ordinabile, correggere o rimuovere la riga prima di confermare.

La garanzia riguarda il listino. Scorte, fasce, consegna e benefici si verificano alle condizioni correnti. Un tentativo di pagamento già registrato usa l'importo originale anche se la garanzia scade durante l'autenticazione o il recupero. [Contratti e casi limite](../../design/2026-12-09-live-menu-prices/cart-prices/REQUIREMENTS.md).

## Ordini avviati con Dot

Nel pilota test, Dot consulta prima del login il menu pubblicato, gli allergeni dichiarati e le fasce di tutte le sedi pubblicate che accettano ordini e hanno un sottodominio assegnato. Quando il cliente chiede di preparare un carrello, ChatGPT ottiene il consenso dell'account PizzaOS per il solo salvataggio della bozza. Il risultato contiene il subtotale prodotti e un collegamento personale al sito della sede. La consegna richiede l'indirizzo sul sito, dove il cliente vede anche il totale definitivo. La bozza non crea ordini, riserve, tentativi di pagamento o garanzie di prezzo.

Il servizio lega bozza, sede, account e chiave della richiesta in una scrittura atomica. Un retry identico entro le 24 ore recupera la stessa ricevuta, anche dopo una risposta persa. Cambiare composizione con la stessa chiave genera un conflitto. Un link scaduto, aperto da un altro account o su un'altra sede risulta indisponibile. Il sito presenta l'anteprima e richiede conferma per importarla. Un nuovo carrello comparso durante la rilettura richiede una nuova conferma. Un gruppo attivo, una modifica d'ordine o un pagamento da recuperare hanno precedenza. Menu, scorte e fasce possono cambiare dopo la preparazione. Il carrello e il checkout esistenti verificano di nuovo prezzi e disponibilità prima della conferma.

Contratti indipendenti in `services/checkout-api/src/mcp/customer/*.contract.test.ts`. [Attivazione e collaudo Dot](../../../services/checkout-api/mcp-pilot.md#ordini-avviati-con-dot).

## Collaudo degli ordini tramite MCP

L’operatore autorizzato della sede test può provare ritiro in contanti, ritiro carta e consegna carta con un cliente dedicato configurato nel server. Preventivo e checkout applicano disponibilità, riserve, fasce, costo e minimo di consegna canonici. La prova usa un UUID persistente e circoscritto alla sede e all’operatore. Dopo un esito incerto si rilegge la prova con lo stesso UUID. L’eventuale retry del checkout conserva impronta e input. Il collaudo crea ordini di test nello storico canonico e applica le normali transizioni su riserve e scorte.

Per la carta, la conferma verifica il PaymentIntent nel sandbox prima di chiamare Stripe con una chiave idempotente legata all’intento. Il servizio riconcilia l’ordine tramite il percorso ordinario. La prova riporta soltanto esiti e identificativi operativi e distingue la conferma provider dall’esito letto dalla prospettiva del cliente di prova. Browser, autenticazione interattiva, 3D Secure e notifiche hanno prove dedicate. [Contratto e recupero](../../design/2026-12-10-mcp-pilot-sandbox/orders/CONTRACT_DESIGN.md) · [Test MCP](../../../services/checkout-api/src/mcp-sandbox-orders.contract.test.ts).

## Blacklist e Goldenlist

La sede può impostare Blacklist e Goldenlist indipendentemente sullo stesso cliente. Con Blacklist i nuovi importi dovuti si saldano online. L’ordine a totale zero si conferma senza addebito. Carta indisponibile o importo positivo inferiore al minimo lasciano il carrello modificabile. L’ingresso in Blacklist blocca le nuove aggiunte a ordini in contanti già inviati.

Il saldo di gruppo richiede il pagamento online se l’organizzatore è in Blacklist o se deve ancora coprire una quota positiva di quel cliente. Una quota già pagata online conserva il proprio esito. Il servizio applica la regola al preventivo e all’ammissione canonica. Il recupero dei tentativi già ammessi usa le condizioni registrate.

Il catalogo Goldenlist è disponibile nella sola ordinazione individuale con account e sede autorizzati. Dopo una revoca, il servizio rifiuta nuove ammissioni delle righe riservate e il carrello permette di correggerle. I prezzi già consultati non concedono accesso. [Regole di pubblicazione](menu-ordering.md#prodotti-riservati-alla-goldenlist).

## Incasso Stripe della sede

Con carta, ordine individuale, aggiunte, quote e saldo di gruppo sono addebitati direttamente sul conto Stripe Connect della sede. La carta è disponibile quando il collegamento autorizzato è attivo e il conto è idoneo. In caso di conto indisponibile, il cliente può usare i contanti dove la sede li prevede. Un totale a zero non richiede un addebito. A ogni tentativo è associato il conto originario per recuperi, annullamenti e rimborsi, anche dopo una sospensione. [Piano e contratti](../../design/2026-12-08-stripe-connect-per-sede/design.md)

Un cambio del conto della sede non sposta un pagamento già avviato. Una nuova aggiunta con carta su un ordine incassato e un saldo con carta di un gruppo con quote già pagate vengono rifiutati se il conto corrente è diverso da quello originario. Il recupero di una richiesta già ammessa conserva il conto registrato, anche dopo una risposta persa. Nei checkout di gruppo congelati, le precondizioni derivano dalle quote originarie e non dal nuovo conto della sede. Il saldo in contanti conserva le proprie regole. [Regressioni PostgreSQL](../../../services/checkout-api/src/restaurant-merchant-fulfillment.postgres.contract.test.ts).

## Mancia dopo la consegna

Nello storico operativo, l'intestatario di una consegna completata può aprire **Lascia una mancia** dal dettaglio. Negli ordini di gruppo la scelta spetta all'organizzatore. Vale anche per gli ordini pagati in contanti e per le consegne anteriori all'attivazione, senza scadenza. La sede deve avere l’incasso abilitato sullo stesso conto Stripe Connect degli ordini. Una consegna senza rider registrato consente la quota al locale.

Gli importi rapidi sono 1 €, 2 € e 5 €. L'importo personalizzato va da 1 € a 20 € al centesimo. Le quote sono mostrate prima dell'addebito. Dividendo 3,01 € fra entrambi, 1,51 € spettano al rider e 1,50 € al locale. Il pagamento usa carta, sul conto Stripe Connect della sede, in una transazione distinta dall'ordine e dai punti fedeltà.

Il cliente può recuperare lo stesso pagamento dopo ricarica, autenticazione 3DS, risposta persa o apertura in un'altra scheda. Un tentativo in verifica viene riletto e una scelta diversa richiede prima che l'annullamento del tentativo precedente sia confermato. Dopo l'incasso confermato, lo storico presenta l'importo e le quote. Il registro conserva l'unico incasso riuscito anche in caso di rimborso.

[Contratto HTTP e scenari PostgreSQL](../../../services/checkout-api/src/delivery-tips.acceptance.test.ts) · [Percorso browser con API di pagamento simulata](../../../tests/e2e/customer-orders.spec.ts) · [Liquidazione](operations-and-delivery.md#mance-e-liquidazioni).

### Nuova fascia confermata dal ristorante

Una [riprogrammazione dalla Visualizzazione Operativa](operations-and-delivery.md#visualizzazione-operativa) aggiorna l'orario mostrato nel dettaglio Ordini. Il servizio verifica la capienza e registra l'email operativa nella transazione che conferma il nuovo impegno. Il prezzo, i pagamenti e la composizione dell'ordine rimangono quelli confermati.

## Note libere

Le note facoltative di prodotto, portata e ordine riportano «Non inserire dati sanitari o informazioni relative ad allergie». L’avvertenza non filtra il testo. A domicilio è disponibile il campo distinto «Istruzioni per la consegna» (massimo 500 caratteri), anche al banco e in gruppo. Carrello completo senza campo o con stringa vuota significa nessuna istruzione. Null e istruzioni al ritiro sono invalidi. Passare al ritiro o svuotare il carrello le azzera. Modificare le sole note non cambia le istruzioni. Il salvataggio segue permessi, revisione, preventivo e idempotenza dell’ordine. Dopo esito incerto recuperare la richiesta originale senza sovrascrivere una nuova bozza.

Il servizio elimina questi testi dai dati operativi al primo passaggio dopo 168 ore dal completamento o annullamento, escluse le contestazioni aperte. La [procedura tecnica](../../../services/checkout-api/src/entity-ordering-storage/README.md#note-degli-ordini) distingue ordini, copie locali e backup. Nessun testo libero dell’ordine è previsto in AI, analytics, diagnostica, email o push.

La [manutenzione](../../../services/checkout-api/README.md#conservazione-dei-dati-dei-clienti) rimuove telefono e indirizzo dagli ordini chiusi da 90 giorni, comprese le copie del gruppo corrente. Lo storico a 24 mesi sostituisce il cliente con un identificativo casuale per ordine e mantiene vendite e ricevute tecniche contro i duplicati. È una separazione degli identificativi, non una certificazione di anonimato. I riferimenti di pagamento hanno un termine autonomo di 24 mesi dall’ultimo stato economico osservato. I rimborsi non riconciliati e le sospensioni bloccano la pulizia. Gli ordini legati a movimenti punti o utilizzi coupon richiedono riesame prima del distacco dello storico. I coupon personali scaduti o esauriti a uso singolo vengono disattivati e scollegati dopo 12 mesi salvo riserve e vincoli. [Test di conservazione](../../../services/checkout-api/src/retention/maintenance.test.ts).

Per la consegna, la selezione dell’indirizzo conserva il momento della ricerca anche nel gruppo e al banco. Quando le coordinate mancano o hanno raggiunto 14 giorni occorre una nuova ricerca. Alla lettura di un carrello locale la bozza perde il punto scaduto, mantenendo prodotti e scadenza originaria anche al ricaricamento. Il retry di un ordine già accettato mantiene l’esito originale. La manutenzione giornaliera rimuove le coordinate dal tredicesimo giorno o se la data è ignota, conservando il testo e rinviando gli ordini in corso con i relativi gruppi alla chiusura.

Per i link ai PDF prima della raccolta dei dati e la selezione del documento della sede valgono le [regole delle informative clienti](customer-profile.md#informative-clienti).

## Simulazione delle carte nelle demo commerciali

Il cliente di una sede già aperta e classificata dal server come demo sandbox può provare la carta senza un conto Stripe della sede. Il checkout individuale indica la simulazione e non monta campi carta. Annulla torna al carrello prima di impegnare risorse. Un rifiuto lascia il carrello disponibile e libera la prenotazione. Un successo porta l’ordine in attesa di accettazione. Lo storico e il dettaglio operativo distinguono il pagamento e il rimborso simulati. La consegna segue le transizioni ordinarie. Nessun invio di email, push, richieste di recensione o premi derivanti dall’ordine simulato.

Solo il titolare associato può avviare il collaudo facoltativo da Integrazioni. Con Connect in corso la simulazione non sostituisce un conto non ancora pronto. Dopo il collegamento le nuove carte usano il conto Stripe sandbox della sede. Le prove esplicite tramite MCP continuano a richiedere la riconciliazione del provider. Gli ordini già pagati mantengono il proprio circuito anche a rimborso o dopo il cambio di modalità. Restano invariati i requisiti di abilitazione della sede.

Il servizio rifiuta una modalità superata alla conferma. Una risposta incerta conserva la richiesta con la chiave e l’esito originali. Alla ripresa, la rilettura e il recupero idempotente impediscono un secondo ordine. [Configurazione e contratto](../../../services/checkout-api/README.md#carte-simulate-nelle-demo-commerciali)

Le aggiunte e le mance che aprirebbero Stripe sono disabilitate sugli ordini simulati. Per quote e saldo si applica il [flusso di gruppo](group-ordering.md#carte-simulate-nelle-demo-commerciali).

## Ordini avviati con Muse

Lo stesso endpoint cliente può abilitare [il flusso Muse](../../../services/checkout-api/mcp-pilot.md#ordini-avviati-con-muse) sul pilota. Il consenso è separato da Dot, con scritture deselezionate e autorizzazioni distinte per carrello, storico personale, invio, aggiunta e annullamento. Il ruolo operatore non dà accesso agli ordini altrui. Il Client espone i [termini del servizio](https://client.pizzaos.app/termini).

La bozza immutabile alimenta il preventivo di ritiro o consegna. L'utente approva il singolo preventivo, il metodo e l'importo prima dell'invio. Un riferimento scaduto, una variazione delle condizioni o una revisione superata richiedono rilettura e nuova conferma. La transazione del servizio verifica le precondizioni e registra il tentativo con le riserve. A risposta incerta si recupera il tentativo originale per cliente, sede e carrello, più ordine per le aggiunte. Il Client apre il pagamento indicato, senza ripiegare su un altro ordine. La lettura passiva distingue verifica, pagamento, accettazione, aggiunte e rimborso. L'annullamento cliente resta vincolato alla revisione e allo stato. Il ritorno dal provider da solo non prova l'incasso.

Prove locali in `mcp-oauth.contract.test.ts`, `mcp/customer/*.contract.test.ts` e `operational-checkout-payment.test.tsx`. Restano distinte la [verifica sul portale](../../design/2026-12-11-ai-ordering/muse/REQUIREMENTS.md), la prova sul pilota, la candidatura e la pubblicazione.

Il portale ha ricevuto la candidatura. Muse ha confermato la [verifica del server](../../../services/checkout-api/mcp-pilot.md#ordini-avviati-con-muse) con un singolo file pubblico privo di segreti. La risposta deve corrispondere al percorso assegnato e non viene generata per altri identificativi. La registrazione OAuth automatica usa il documento pubblico e il callback di test di Muse, solo per il profilo cliente. La discovery elenca tredici strumenti, il profilo Dot autenticato ne conserva tre. Verifica aziendale, questionario sui dati, prova OAuth con due utenti e collaudo rimangono passaggi separati.

## Consegna simulata nella Sandbox operativa

Il cliente conferma un suggerimento con coordinate valide prima del preventivo.
La coppia (0, 0) resta riservata alla bozza incompleta. Nella Sandbox, quando
la sede simulata usa questa origine, il suggerimento è circa un metro a nord.
Il server applica comunque il raggio configurato, senza consultare geocodificatori.
La prova sandbox-operational.contract.test.ts applica lo stesso controllo del
client prima di preventivo, invio, assegnazione e chiusura in contanti.

## Carte Stripe nella Sandbox operativa

Nella sola Sandbox operativa ogni sede usa un conto Connect italiano di prova
per gli addebiti diretti. La piattaforma crea o recupera il conto. Chi gestisce
la Sandbox completa una volta per sede la registrazione di prova ospitata da
Stripe, usando solo dati simulati. PizzaOS non accetta le condizioni tramite API.
La copia della sede resta valida e il cliente può usare i contanti mentre
Stripe verifica il conto. La carta richiede un conto della sede con addebiti
abilitati e capacità `card_payments` attiva. Le commissioni simulate spettano
al conto connesso. Pilot e Produzione mantengono le proprie configurazioni.

L'ordine individuale ammette contanti e, con un conto Connect di test pronto,
carta di prova. Il cliente invitato digita uno dei tre numeri ufficiali nei
campi Stripe Elements della sede e usa data futura e CVC di tre cifre.
La guida ricorda di non usare carte reali. Riuscita, rifiuto e challenge 3DS
dipendono dal [provider di prova](https://docs.stripe.com/testing).
Né il numero né il CVC transitano nell'API PizzaOS. Il servizio riconcilia
l'intento usando il conto registrato con il tentativo. Il webhook Connect
firmato funziona anche a pagina chiusa e il rimborso dopo annullamento usa
lo stesso conto. Un esito incerto richiede il recupero del tentativo.
La simulazione senza Stripe del POC resta distinta.

[Specifica iniziale](../../design/2026-12-30-stripe-sandbox/design.md),
[contratto aggiornato per gli addebiti diretti](../../design/2026-12-30-release-control/design.md#correzione-critica-degli-addebiti-diretti-in-sandbox) e
[configurazione Connect corrente](../../../services/checkout-api/README.md#conti-connect-per-addebiti-diretti-di-prova).
[Contratti locali](../../../services/checkout-api/src/sandbox-operational.contract.test.ts) con PostgreSQL e trasporto
Stripe sostitutivo, sandbox-operational.test.tsx e operational-checkout-payment.test.tsx.
Il collaudo con chiavi di prova e webhook pubblici resta una verifica separata.

L'API confronta la chiave di test con la piattaforma prevista prima di offrire
la carta o impegnare un ordine con quel metodo. Un errore mantiene i contanti
disponibili. Il [recupero periodico](../../../.github/workflows/sandbox-reconcile.yml)
riprende i rimborsi incerti e verifica le prenotazioni dopo l'abbandono del
3D Secure, anche a pagina chiusa. Nessun timer esegue un incasso o una conferma
per conto del cliente.
Il recupero considera anche il conto delle aggiunte pagate separatamente
quando il totale iniziale è zero. Il preventivo di aggiunta può essere la
prima richiesta di un nuovo processo API e verifica la piattaforma prima
della lettura del conto.
