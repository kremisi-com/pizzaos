# Ordine di gruppo e carrello condiviso

Le scelte approvate da Andrea il 27 novembre 2026 aggiornano D61–D63, D64/D69 e i permessi dell'organizzatore del 26 novembre. Requisiti e contratti: [SDD carrello condiviso](../../design/2026-11-27-shared-cart/design.md). Le verifiche storiche dei gruppi con scadenza attestano soltanto quelle versioni.

## Verifica implicita del checkout finale

Approvata da Andrea il 3 dicembre 2026, con le stesse [regole del checkout individuale](customer-ordering-and-payment.md#presentazione-del-checkout-operativo): nessuna azione manuale di verifica, riepilogo automatico e dati carta già disponibili prima della conferma. **Conferma e paga [residuo]** o **Conferma e invia ordine** ricontrollano totale, anticipi e residuo sulla revisione corrente. Qualsiasi variazione richiede nuova conferma prima di creare il tentativo economico, anche se il totale complessivo non cambia ma cambiano gli anticipi. Una revisione o una risposta superata non autorizza il checkout; indisponibilità e conflitti richiedono correzione. Restano minimo carta, residuo zero e recupero del tentativo server originale; anticipi personali e rimborsi non cambiano. Copertura: `persistent-group.test.tsx` e `tests/e2e/persistent-group.spec.ts`. [SDD](../../design/2026-12-03-implicit-checkout/design.md).

Una rilettura concorrente che restituisce lo stesso gruppo e catalogo non annulla il controllo finale già avviato: un clic valido prosegue con una sola richiesta di checkout. Una revisione nuova o condizioni commerciali diverse invalidano invece la verifica precedente e impediscono l'invio superato. Regressione controllata con risposta finale trattenuta e rilettura concorrente in `apps/client/src/test/persistent-group.test.tsx`; il percorso coupon e premio è verificato anche da `tests/e2e/promotions-loyalty.spec.ts`.

## Creazione, accessi e navigazione

**Ordine di gruppo** converte automaticamente il carrello della sede in **Carrello condiviso**, senza modulo nome/scadenza e senza scadenza automatica. Quantità, personalizzazioni e note diventano il contributo del creatore; consegna, indirizzo, slot e benefici rimangono preferenze da rivalidare. La creazione è idempotente e il draft individuale viene svuotato soltanto dopo conferma del trasferimento.

Il gruppo riceve un nome stabile alimentare sostantivo–aggettivo dal servizio, distinto dalle persone e mostrato sotto l’eyebrow Gruppo. L’account usa il nome esistente senza comando Modifica nome nel carrello; un ospite riceve un nome alimentare generato, modificabile senza cambiare identità. Creazione e partecipazione non richiedono account. L'accesso collega la partecipazione esistente; pagamenti e conferma finale richiedono account, anche con residuo zero. Nome e link non concedono i permessi del creatore. Capability private HttpOnly appartengono al trasporto; dati e revisioni al servizio checkout.

Menu, Carrello e checkout seguono un unico carrello operativo per identità e sede. Creazione o ingresso lo rendono condiviso; non esistono sospensione o selettore di carrelli paralleli. Un invito con scelte individuali della stessa sede mostra prima il gruppo di destinazione e richiede conferma del trasferimento; annullare conserva il draft e non crea una partecipazione. Senza scelte l’ingresso è diretto. Le scelte di un’altra sede non si trasferiscono. L’invito usa l’origine della sede e il frammento privato, senza generatori QR esterni.

La pagina contiene **PizzaOS · Insieme a tavola**, **Ordine di gruppo**, **Pensa solo a cosa vuoi mangiare, mentre i tuoi amici scelgono.**, QR già visibile, link e condivisione/copia, persone espandibili con le loro scelte. Non contiene menu o checkout e non usa «Raccolta». Il creatore modifica integralmente i contributi non pagati, anche altrui; un invitato modifica solo il proprio.

## Presentazione di menu, carrello e checkout

Andrea approva l'allineamento al flusso individuale mantenendo le funzioni del gruppo. Menu e personalizzazione usano la stessa presentazione, con contesto del gruppo compatto, collegamento alla condivisione e ritorno all'individuale. Il pulsante Carrello rimane visibile durante lo scorrimento e conta i prodotti personali. Quando il creatore sceglie per un altro partecipante, il destinatario resta evidente.

Con un gruppo attivo, il menu conserva il riquadro **Stai ordinando in gruppo**, la spiegazione **Le tue scelte vanno nel carrello condiviso.**, l’identità **Gruppo** con il nome assegnato e **Apri il gruppo** verso inviti e partecipanti. Non mostra le azioni iniziali individuali né il nome personale come nome gruppo. Non offre Passa all’ordine individuale. Nella pagina gruppo l’invitato usa **Lascia il gruppo** e l’organizzatore **Annulla il gruppo**, con conferma delle conseguenze. La home individuale conserva **Sfoglia il menu** e **Ordine di gruppo**.

Il carrello presenta le proprie scelte aperte e le altre persone espandibili. Schede prodotto, prezzi, quantità, rimozione, note ed editor condividono la presentazione individuale; permessi e snapshot pagati seguono le regole del gruppo. Le note in scrittura sopravvivono agli aggiornamenti remoti; il salvataggio usa la revisione corrente.

Il blocco fisso sopra la navbar distingue i ruoli: il creatore vede totale stimato prodotti, anticipi e residuo stimato e accede al checkout, anche quando tutti i prodotti sono già pagati; l'invitato vede la propria quota e l'azione per accesso, anticipo facoltativo, conferma dell'importo o recupero. Il creatore conserva l'anticipo personale nel contenuto. Una quota sotto soglia rimane nel residuo senza addebito.

Anche con un solo prodotto, il footer segue le ultime scelte senza un vuoto dovuto a riserve duplicate per il blocco fisso. Lo spazio per riepilogo e navigazione è riservato una sola volta nel footer, in base all'altezza effettiva del blocco. A fondo scorrimento le azioni personali e il link PizzaOS restano raggiungibili sopra il riepilogo. La regressione del carrello breve e le prove mobile/desktop dei carrelli lunghi sono in `tests/e2e/persistent-group.spec.ts`.

Il checkout del creatore riprende navigazione Carrello/Menu, sezioni e scelte radio dell'individuale, fasce per giorno e previsione Appena possibile. Il riepilogo distingue totale, anticipi e residuo autorevoli e si aggiorna automaticamente senza spostare il focus. L'azione fissa guida accesso, conferma o recupero e spiega telefono mancante, disponibilità e blocchi. Una modifica delle scelte/catalogo invalida il totale e avvia un nuovo calcolo automatico. Residuo zero richiede conferma esplicita senza raccogliere carta, anche durante l'invio; residuo positivo sotto minimo carta richiede contanti. Elements necessario al residuo positivo resta montato durante conferma e 3DS. Se la sessione scade con tentativo pendente, l'accesso riporta allo stesso checkout per recuperarlo; loading o guasto identità mantengono il retry senza fingere un ospite. L'invitato non accede alla conferma finale.

La stessa continuità vale per la carta della quota personale: invio, recupero e nuova conferma dell'importo conservano i campi compilati fino all'esito della conferma, anche se una lettura già avviata o un segnale remoto aggiorna il gruppo durante l'operazione. Il comando in corso resta disabilitato fino alla sua conclusione; i nuovi stati autorevoli continuano a essere ricevuti. Una quota già pagata non rende azionabile una precedente conferma di importo. Carta e segreti restano soltanto nei campi sicuri correnti, senza storage. [Regressioni indipendenti](../../../apps/client/src/test/share-payment-live-update.test.tsx).

La pagina QR conserva testi e titolo approvati, invito e persone espandibili, con presentazione coerente. Test del comportamento: [componenti gruppo](../../../apps/client/src/test/persistent-group.test.tsx), [totale zero](../../../apps/client/src/test/promotions-zero-total.test.tsx), [browser gruppo](../../../tests/e2e/persistent-group.spec.ts). [SDD e verifiche locali dell'allineamento](../../design/2026-11-27-group-ui-alignment/design.md); nessuna nuova evidenza online implicita.


## Uscita, annullamento e riordino: carrello unico

Scelte approvate in chat il 30 novembre 2026; aggiornano il ritorno all’individuale del 27 novembre. L’invitato non pagante conferma l’uscita: il servizio elimina partecipazione e scelte, il client riparte con un carrello vuoto della stessa sede. Non ricompaiono draft individuali sospesi. Se la quota è pagata, l’uscita richiede il rimborso: il contesto resta visibile e le scelte bloccate durante refund_pending o refund_failed; solo il successo completa l’uscita. Gli errori sono ritentabili senza doppio rimborso; il checkout non può includere una quota con uscita in corso.

L’organizzatore può annullare l’intero gruppo prima dell’invio, dopo conferma esplicita. Il servizio terminalizza il gruppo e richiede il rimborso di tutti gli anticipi ai finanziatori effettivi, conservando il registro economico e i recuperi. Il carrello individuale riparte subito vuoto; il dettaglio del gruppo annullato resta consultabile per gli esiti dei rimborsi. Un pagamento o saldo incerto deve essere recuperato prima. Gli ordini già inviati seguono il loro flusso di annullamento, senza usare questa operazione.

Aprire un altro invito richiede prima l’uscita/annullamento espliciti del gruppo corrente. Lo stesso vale per un conflitto tra partecipazione ospite e gruppo dell’account al login: nessuna fusione o cambio silenzioso. Il servizio applica l’unicità per identità e sede anche tra richieste concorrenti.

Riordinare dallo storico con un gruppo corrente chiede conferma e aggiunge i prodotti disponibili alle proprie scelte modificabili. Quote bloccate e pagamenti incerti impediscono la modifica; non viene scritto un carrello individuale parallelo. Senza gruppo continua il riordino individuale. Reload e retry conservano la richiesta di trasferimento originale; le schede con contesto obsoleto devono aggiornarsi prima dell’invio individuale.

La bonifica autorizzata riguarda i soli gruppi non inviati di sviluppo/test: riconciliazione, annullamento e rimborsi con resoconto degli esiti, senza cancellare ordini, account, catalogo o registro economico. POC e produzione commerciale sono esclusi.

Contratti indipendenti: `services/checkout-api/src/group/single-cart.independent.test.ts`; guardia HTTP individuale: `services/checkout-api/src/individual-cart-context.test.ts`. Verifiche effettive e limiti: [SDD carrello unico](../../design/2026-11-30-single-cart/design.md).

## Quote, riserve e conclusione

Ogni partecipante autenticato può pagare anticipatamente con carta il proprio contributo completo. Il server verifica importo, composizione e ingredienti e riserva prima del provider; il pagamento confermato blocca prezzo e scelte e mantiene la riserva senza scadenza. I tentativi incompleti hanno soltanto il timeout tecnico del servizio, con riconciliazione prima del rilascio. Nessuno slot prima del checkout finale. Scorte/dosi non tracciate restano tali, senza riserve fittizie.

Al primo incasso la pizzeria vede **Ordine di gruppo ancora in corso**: segue contributi e rimborsi, senza accettazione o preparazione. Il creatore sceglie unico indirizzo e slot e conferma un unico ordine; solo allora iniziano flusso cucina, timeout accettazione e notifiche ordine. Fallimento del saldo conserva gruppo, quote pagate e riserve. Un riferimento stabile collega il gruppo all'ordine canonico, senza duplicati nella coda.

Il residuo del creatore comprende quote non anticipate e consegna. Quote pagate mantengono il prezzo, non pagate usano il catalogo corrente. Coupon/premio del creatore si applicano soltanto ai prodotti non pagati; punti dell'ordine al creatore. Importi server in centesimi. Una quota carta sotto minimo provider rimane nel residuo; un residuo positivo sotto soglia è saldato in contanti, senza maggiorazioni. Carta/contanti ammessi al saldo finale. Rider vede solo contanti ancora dovuti.

## Rimborsi e casi limite

- Dal sottodominio della pizzeria, **Annulla il gruppo** e **Lascia il gruppo** raggiungono le stesse transizioni del servizio. Il filtro verifica la sede del gruppo prima dei permessi personali: l'organizzatore annulla, l'invitato esce anche se ospite. Il tentativo su un gruppo di un'altra sede restituisce 404 senza modificarlo; il ruolo sbagliato riceve 403. L'annullamento libera il carrello corrente e conserva il dettaglio annullato; l'uscita non pagata libera quello dell'invitato e lascia aperto il gruppo degli altri. Copertura: [HTTP sottodomini](../../../services/checkout-api/src/store-subdomains.test.ts).

- Se una lettura del gruppo o del catalogo invalidata dagli aggiornamenti remoti fallisce, il client conserva i dati già caricati e mostra soltanto il messaggio di stato discreto «Aggiornamenti interrotti. Riprovo automaticamente.», senza riquadro rosso né testo tecnico del browser. Il tentativo successivo riuscito rimuove lo stato, anche dopo interruzioni ripetute e senza riaprire la pagina. Gli errori delle operazioni esplicite restano separati: il recupero della connessione non nasconde un salvataggio o pagamento fallito. Regressioni locali: [componenti gruppo](../../../apps/client/src/test/persistent-group.test.tsx); simulazione browser di interruzione/ripresa: [browser gruppo](../../../tests/e2e/persistent-group.spec.ts). Queste prove non attestano un nuovo rilascio online.
- Il pulsante cliente **Rimborsa la mia quota** e quello operatore **Rimborsa quota** (anche il retry della singola quota) aprono un modal con importo e conferma esplicita. **Annulla** ed Escape chiudono senza chiamare il servizio. Il cliente vede le conseguenze sulle proprie scelte e sull’uscita prima dell’invio; l’operatore vede il titolare della quota. Una revisione o un gruppo cambiati invalidano la conferma aperta: occorre riaprirla sui dati aggiornati. Il modal non modifica permessi, atomicità, idempotenza o recupero del rimborso, che restano nei contratti esistenti del servizio. I contanti richiedono anche l’attestazione di restituzione già prevista. Copertura locale: `persistent-group.test.tsx`, `shared-group-orders.test.tsx`; percorso browser in `persistent-group.spec.ts`. Nessuna nuova evidenza online.
- Prima dell'invio rimborsano il pagante della quota e gli operatori autorizzati della sede. Il creatore non può rimborsare quote altrui.
- Rimborso pre-invio elimina scelte e partecipazione invitato, libera riserve e richiede nuovo ingresso dal link. Non effettua logout dall'account. Il creatore conserva il ruolo se rimborsa il proprio contributo.
- Denaro al finanziatore effettivo. Dopo invio il rimborso per quota è monetario e conserva comanda/cronologia; se il creatore aveva coperto la quota, riceve il rimborso. Annullamento completo segue flusso ordine e restituisce tutti i pagamenti. Contanti già incassati richiedono restituzione manuale esplicita.
- Rimborso richiesto, riuscito e fallito sono distinti. Un errore non ricrea scelte cancellate né duplica l'accredito: l'operatore ritenta il movimento durevole.
- Pagamenti in verifica, rimborsi e conferma finale si escludono sulle stesse quote; nessun doppio addebito o riserva. Retry e riavvii recuperano le richieste originali.
- Cookie cancellati: ospite non collegato perde accesso personale; il creatore gestisce le sue scelte non pagate. Pagante collegato a un account recupera tramite accesso. Nome/invito non consentono impersonificazione.
- Riserve indefinite: gruppo visibile alla pizzeria, che può annullarlo e rimborsarlo. Limiti antiabuso server su creazione/ingresso; isolamento sede/origin/demo obbligatorio.
- Gruppi aperti storici perdono deadline; chiusi/inviati non riaprono. Nessun contatto o fulfillment fittizio per convertire un gruppo incompleto in ordine normale.

## Copertura ed evidenze

Test indipendenti: [servizio](../../../services/checkout-api/src/group/shared-cart.contract.test.ts), [pizzeria](../../../apps/admin/src/test/shared-group-orders.test.tsx). Suite client e browser sono collegate dal [riesame](../../design/2026-11-27-shared-cart/REVIEW.md). Le vecchie prove del 25–26 novembre restano evidenze dei rispettivi incrementi. Modifiche a codice/documentazione non rinnovano le prove online.


## Notifiche push dopo l’invio finale

Dopo l'invio finale riuscito l'organizzatore vede la stessa [pagina di conferma dell'individuale](customer-ordering-and-payment.md#invito-alle-notifiche-dopo-linvio), al posto del checkout e degli avvisi inline. **Segui l'ordine** raggiunge l'ordine canonico e **Menu** torna al menu; l'invito notifiche è modale sopra pagina e navigazione. Anticipi, pagamenti pendenti e recuperi non attivano questa conferma. La suite browser `order-push.spec.ts` copre anche il passaggio dal checkout gruppo al consenso.

Il banner di attivazione compare soltanto all’organizzatore dopo l’invio finale riuscito dell’ordine canonico, mai dopo un anticipo personale. Gli aggiornamenti push dell’ordine spettano all’organizzatore; iscrizione, stati comunicati e casi limite seguono la [fonte F15](order-push.md). Nessun nuovo permesso o dato viene assegnato ai partecipanti.

Verifica locale della conferma rimborsi: lint, TypeScript e build di client/admin superati; 73 test nelle due suite proprietarie superati. Tre test esterni alla modifica, falliti nella prima esecuzione completa, passano nella riesecuzione isolata (101 test complessivi). Lo scenario browser storico che controlla anche la coda admin si ferma prima dei rimborsi nella visualizzazione del gruppo: non costituisce evidenza per il modal.

Scenario browser locale dedicato **il rimborso della quota richiede conferma e si può annullare** superato: focus iniziale su Annulla, Escape e pulsante Annulla senza rimborso, ritorno del focus al comando e rimborso confermato nel servizio di test. Non attesta Stripe reale o un rilascio online.
