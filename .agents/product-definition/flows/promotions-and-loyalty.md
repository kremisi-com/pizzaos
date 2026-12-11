# Promozioni, coupon e fedeltà

Fonte D11/D64-D67, dopo il gruppo verificato. Il ristoratore configura programma e coupon nell'admin reale. Default modificabili: 1 punto/euro netto prodotti, premio 100 punti=5 euro prodotti, nessuna scadenza. Il cliente usa codici coupon e al massimo un premio nel checkout individuale o come host del gruppo; gli invitati non ricevono saldo o benefici propri sull'ordine comune.

## Banner di categoria

In **Marketing → Promozioni**, il gestore crea un banner con titolo, didascalia, immagine facoltativa, categoria pubblica del menu e periodo di validità. Il banner indirizza alla categoria e gli acquisti seguono il menu ai prezzi di catalogo. Il gestore può mostrare il banner nel menu, inviarlo dai [canali delle campagne](customer-profile.md#campagne-collegate-alle-promozioni) o usare entrambe le possibilità. La pubblicazione è esplicita e riusa l’autosalvataggio con precondizioni per campo.

Conta l’ID della categoria pubblicata. Un nome modificato appare al prossimo accesso. La pubblicazione del menu segnala e sospende atomicamente i banner che perdono la categoria o i relativi prodotti pubblici. Una modifica diretta al menu attivo che invaliderebbe il banner viene rifiutata. Un link già inviato apre il menu generale della stessa sede dopo scadenza, sospensione o perdita della categoria pubblica. Il catalogo applica le proprie regole di visibilità a ogni accesso. [Requisiti e contratti](../../design/2026-12-11-promotion-campaigns/design.md).

## Promozioni attivabili della sede

Il [flusso demo via MCP](mcp-commercial-demo.md) prepara il banner su una sede test con ordini sospesi e lo pubblica, su richiesta, dopo il menu che contiene il prodotto collegato.

Scelte approvate da Andrea il 4 dicembre 2026: prodotto singolo oppure Menu/Box collegato al catalogo pubblicato, anche in categorie nascoste. Le promozioni non sono coupon automatici né regole che cercano combinazioni nel carrello. Il servizio possiede contenuto pubblicato, condizioni, attivazioni, permessi e calcolo; gli editor restano nell'admin e i configuratori nel client.

L'operatore crea, duplica, modifica, pubblica, sospende e ordina le promozioni da Marketing. Titolo, didascalia integrale, descrizione, immagine/punto focale, prodotto, formula, validità e home appartengono alla bozza autosalvata. Pubblicare è esplicito: modificare la bozza non cambia la versione cliente. Campi omessi si conservano, null cancella i valori nullable; aggiornamenti indipendenti si preservano e conflitti sullo stesso campo conservano la bozza. Pubblicazione usa la revisione salvata; risposte incerte si riconciliano prima di ripetere senza cambiare precondizioni.

Le immagini si caricano o generano con il workflow persistente già usato per il menu. Generazione e applicazione sono distinte: il risultato resta anteprima finché scelto, con controllo che la foto non sia cambiata nel frattempo. Errori incerti non avviano automaticamente altre generazioni. Il ritaglio è un punto focale; titolo e didascalia sono testo dell'interfaccia, non parte della foto.

La home mostra il blocco sotto Ordine di gruppo: nessuna promozione, nessun blocco; una, banner senza pallini; più, carosello scorribile. Pallini a sinistra e Visualizza promozioni a destra condividono la stessa riga esterna alle slide. Didascalia visualmente limitata a due righe con ellissi; il dato originale resta integrale. Il banner apre il dettaglio; il link apre l'elenco completo. Il dettaglio apre lo stesso configuratore del prodotto/Menu/Box, senza un secondo motore di composizione.

L'aggiunta conferma una sola unità promozionale al servizio. Ogni nuova unità richiede un'attivazione distinta, sempre ripetibile, legata a sede e proprietario autenticato/ospite; nel gruppo ciascuno attiva per sé. L'identificativo nella composizione browser non contiene prezzo né autorità. Righe ordinarie e attivazioni non vengono accorpate; retry della stessa attivazione non aggiungono due volte. Il trasferimento al gruppo conserva le attivazioni e le quote già pagate restano bloccate.

Prezzo totale promozionale, percentuale o fisso si applicano al prezzo base, escludendo extra e supplementi. Seguono abbonamento, coupon, premio e orario flessibile, senza consegna o importi negativi. Ogni attivazione confermata conserva condizioni e prezzi fino all'invio dell'ordine, anche se la promozione scade o viene sospesa. Modificare le scelte originariamente ammesse conserva i termini; una nuova attivazione richiede invece una promo ancora valida. La garanzia economica non prenota ingredienti o slot: disponibilità sempre rivalidata. Ordini e rimborsi mantengono lo snapshot economico.

Le categorie nascoste restano tali: solo il contesto autorizzato di una promozione permette di configurare/acquistare il prodotto collegato. Prima della pubblicazione menu si riepilogano le offerte invalidate; la conferma pubblica il menu e le sospende atomicamente. Le attivazioni esistenti non vengono cancellate.

Prima dell'aggiunta, le revisioni attese del pubblicato e delle condizioni commerciali del catalogo impediscono che un cambiamento durante la configurazione venga accettato silenziosamente. La bozza non pubblicata non modifica la revisione pubblica. Il recupero di un'attivazione già confermata avviene prima di controllare validità e revisioni correnti, conservando i termini originali anche dopo login dell'ospite.

Se una modifica diretta al menu attivo rimuove o disattiva il prodotto di una promozione pubblicata, il salvataggio del menu indica quale promozione occorre correggere o sospendere prima di riprovare. [Modifiche del menu pubblicato](menu-ordering.md#modifiche-del-menu-pubblicato)

Riordinare un ordine storico conserva la composizione ma azzera riferimenti promozionali e benefici precedenti: una vecchia attivazione non viene riutilizzata. I prezzi correnti sono rivalidati dal normale checkout; per una nuova offerta occorre attivarla esplicitamente. I prodotti nascosti continuano a richiedere il percorso promozionale autorizzato.

Requisiti, contratti, avanzamento e verifiche: [SDD promozioni](../../design/2026-12-04-store-promotions/design.md). Test indipendenti: `store-promotions.contract.test.ts` nel servizio e `store-promotions.contract.test.tsx` nelle due app. Implementazione e verifiche sono registrate nel riesame dello stesso SDD; nessuna prova locale attesta un deploy, una chiamata AI reale o pagamenti esterni.

L'approvazione del 27 novembre per il [carrello condiviso](group-ordering.md) mantiene punti e benefici al creatore, ma limita coupon/premio ai prodotti non ancora pagati: anticipi e prezzi già confermati non vengono scontati retroattivamente. Rimborsi e relativi importi sono riconciliati dal registro server senza doppio accredito o restituzione di benefici.

Un rimborso monetario riuscito riduce i punti maturati dal creatore sul valore netto prodotti effettivo, escludendo la parte consegna. Conserva il movimento originale e non genera accrediti duplicati: 17 euro prodotti completati -> 17 punti; quota prodotti rimborsata da 8 euro -> 9 punti, invariati durante pending/fallimento e ai retry successivi. Gli altri paganti non ricevono punti sull'ordine comune. [Test indipendente](../../../services/checkout-api/src/group/shared-cart-notifications.contract.test.ts).

Percentuali in sequenza, poi fissi e premio; prodotti ammessi e minimo prima degli sconti, delivery esclusa, netto mai negativo. I server calcolano e verificano prezzi, saldo e limiti al pagamento. Quote senza riserve; pending carta impegna benefici atomicamente con scorte/slot, invio consuma coupon, esito incerto mantiene impegni. Annullamento/fallimento definitivo restituisce punti e utilizzi una sola volta.

I punti maturano soltanto a completamento: floor della spesa netta prodotti finale moltiplicata per il rapporto configurato, senza consegna/mance o spesa coperta dal premio. L'host pagante riceve i punti del gruppo. Retry e riavvio non duplicano movimenti. Gli aumenti canonici conservano benefici originali e usano delta pieno, senza applicare nuovamente coupon/premio.

Il servizio promozioni possiede programma, coupon e movimenti, integrati con le transizioni canoniche dell'ordine. Client e admin usano i contratti pubblici. Le [email operative](operational-emails.md) sono state integrate nell'incremento successivo; gli abbonamenti restano esclusi.

## Casi limite e verifiche

Il [profilo cliente e i piani della sede](customer-profile.md) aggiungono coupon esplicitamente pubblici/personali e sconto da card/abbonamento prima dei coupon e del premio, con utilizzi riservati atomicamente nel checkout. L'acquisto del piano è separato e non matura punti. Questo aggiorna l'esclusione degli abbonamenti relativa all'incremento originario sopra; billing PizzaOS e fatturazione restano distinti. Implementazione locale e collaudi online vanno consultati separatamente.

Il checkout individuale e quello dell'organizzatore presentano soltanto inserimento codici, applicazione e scelta compatta del premio disponibile. Un premio già selezionato resta rimovibile anche se i punti diventano insufficienti. Saldo, punti impegnati/disponibili, regole e movimenti sono nel profilo, raggiungibile mantenendo la sede. Sul pilota multisede si può cambiare sede; sul dominio del locale viene restituita solo quella consentita. Le revisioni continuano a ricaricare il wallet e invalidare il preventivo senza cancellare codici in digitazione. Un errore di lettura non produce saldi fittizi; il profilo lo segnala e permette di ricaricare. Nessuna regola economica cambia.

Copertura dell'incremento: `checkout-profile-promotions.contract.test.tsx`, `customer-profile.contract.test.tsx` e `tests/e2e/checkout-profile.spec.ts`; il monitor della suite promozioni usa il profilo per verificare gli aggiornamenti del saldo. Queste prove sono locali, distinte dal rilascio online.

- Due checkout competono per punti o ultimo utilizzo coupon: il controllo server concorrente impedisce il superamento dei limiti.
- Pagamento incerto: gli impegni restano attivi; un retry non duplica utilizzi o movimenti.
- Annullamento o fallimento definitivo: punti e utilizzi sono restituiti una sola volta. Un ordine annullato non matura punti.
- Il totale arriva a zero: la conferma server non richiede un addebito Stripe, anche se è selezionata la carta.
- Il gruppo completa l'ordine: punti e benefici appartengono al solo organizzatore; le aggiunte successive non riapplicano i benefici originali.

Requisiti completi: [economia](../../design/2026-11-05-promotions-loyalty/promotion-economics/REQUIREMENTS.md) e [superfici](../../design/2026-11-05-promotions-loyalty/promotion-surfaces/REQUIREMENTS.md). Verifiche: [concorrenza PostgreSQL](../../../services/checkout-api/src/promotions/promotions-postgres.test.ts), [totale zero client](../../../apps/client/src/test/promotions-zero-total.test.tsx), [browser](../../../tests/e2e/promotions-loyalty.spec.ts). Evidenze locali: [riesame](../../design/2026-11-05-promotions-loyalty/REVIEW.md); la prova online dell'individuale non attesta tutti questi scenari.

Nel checkout individuale operativo, «Applica coupon» salva i codici e richiede subito il preventivo canonico con la nuova selezione. Se il servizio rifiuta un codice perché non applicabile o perché gli utilizzi sono esauriti, il campo segnala l'errore e il messaggio compare subito sotto, annunciato come alert e associato all'input. Non è possibile confermare senza preventivo valido. Correggere il codice o svuotare il campo e premere nuovamente «Applica coupon» ripete la verifica e rimuove l'errore precedente. La verifica non invia ordini né riserva utilizzi. Gli altri conflitti del preventivo restano nel riepilogo del checkout. Copertura: `apps/client/src/test/operational-checkout.test.tsx` e `tests/e2e/operational-checkout.spec.ts`; nessuna nuova evidenza online.

## Cliente del mese

L'operatore configura l'automazione in Marketing per la sede. All'ora scelta del primo giorno del mese, inizialmente le 10:00 locali, partecipano gli account con punti fedeltà positivi guadagnati nel mese solare precedente e raggiungibili via email o push promozionale. Valgono gli accrediti del registro fedeltà, compresi gli adeguamenti per rimborsi confermati prima della selezione. Nei gruppi conta l'organizzatore. A parità di punti vince chi ha completato più ordini, poi chi ha raggiunto prima il punteggio e infine l'ID account crescente. Ogni mese è indipendente.

Il gestore sceglie un modello di coupon attivo oppure un'offerta pubblicata con destinazione riservata ai premi, su prodotto o Menu/Box. Il profilo del vincitore mostra il coupon personale monouso oppure l'offerta personale per una singola unità. Il modello riservato resta nel pannello, separato da elenco e home pubblici. Il premio conserva le condizioni assegnate, con validità configurabile dalla data di assegnazione, inizialmente 14 giorni. Il servizio autorizza l'attivazione sull'account vincitore e riusa i vincoli canonici di carrello e checkout, incluso il contributo del vincitore nel gruppo.

La configurazione parte disattivata. Il Workflow registra un esito per sede e mese, anche se mancano candidati o il modello non è valido. Il servizio salva insieme esito, premio e richiesta di notifica. Il recapito segue le preferenze ancora attive, con priorità email e fallback push dopo rifiuto certo. Un esito incerto viene riconciliato. Una revoca dopo l'assegnazione lascia il premio nel profilo e impedisce l'invio sul canale revocato. Il registro in Marketing mostra l'esito.

[Requisiti, contratti e verifiche](../../design/2026-12-11-customer-of-month/design.md).
