# Promozioni della sede

La feature consuma `StorePromotionsClientApi` iniettata dalla composizione. `StorePromotionsCarousel` presenta le promozioni home, `StorePromotionsScreen` l'elenco/dettaglio e l'attivazione; `PromotionLineEditor` recupera il contesto della singola attivazione. Riusa il configuratore pubblico del Menu per prodotto, pizza, panino, Menu e Box, senza duplicare composizione o calcolo autorevole.

Zero offerte: nessun blocco. Una: nessun pallino. Più: scroll-snap, swipe e frecce da tastiera; controlli esterni alle slide, pallini sinistra/link destra su una riga. Didascalia conservata intera, limitata a due righe solo visivamente.

L'adapter offre anche `schedule`: restituisce le sole offerte attive e la prossima transizione temporale, senza esporre contenuto futuro. Un timer singolo rilegge alla transizione; l'orologio server evita dipendenze dal fuso o da un orologio dispositivo errato. Nessun polling periodico. Le invalidazioni e il ritorno online/focus aggiornano il contesto senza sostituire una configurazione aperta.

Il percorso conferma una unità per attivazione con requestId persistito come composizione browser non segreta. Dopo risposta incerta riprende la stessa richiesta prima di permettere altre scelte. L'adapter usa cookie same-origin; proprietario e condizioni appartengono al servizio. L'aggiunta al draft riconosce l'identificativo già presente; il gruppo rilegge l'esito dopo una scrittura incerta senza ripeterla alla cieca con una nuova revisione.

Le righe promozionali non vengono accorpate né aumentate in quantità; ogni nuova unità passa da nuova attivazione. La modifica recupera i prodotti e i prezzi congelati, mantenendo identificativo e quantità. Disponibilità e totale restano verificati dal servizio. Le letture tardive e i risultati di un'altra risorsa sono scartati.

Il dettaglio di un premio **Cliente del mese** si apre dal profilo e recupera l'eventuale attivazione già confermata. Riaggiungere la stessa unità conserva l'identificativo, evita il duplicato e verifica il vincolo al gruppo prima di comporre il carrello. Il servizio garantisce l'accesso riservato e l'utilizzo singolo.

Il link di un banner di categoria passa dal resolver pubblico della promozione e apre il menu operativo della stessa sede. Dopo il caricamento della categoria, il menu aggiorna la selezione e porta il focus alla sezione. I link recapitati via email e push passano dallo stesso resolver. Una promozione ora indisponibile riporta al menu generale.

Fonte corrente: [promozioni e fedeltà](../../../../../.agents/product-definition/flows/promotions-and-loyalty.md). Verifiche e limiti nell'[SDD](../../../../../.agents/design/2026-12-04-store-promotions/design.md).
