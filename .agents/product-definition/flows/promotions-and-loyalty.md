# Coupon e fedeltà

Fonte D11/D64-D67, dopo il gruppo verificato. Il ristoratore configura programma e coupon nell'admin reale. Default modificabili: 1 punto/euro netto prodotti, premio 100 punti=5 euro prodotti, nessuna scadenza. Il cliente usa codici coupon e al massimo un premio nel checkout individuale o come host del gruppo; gli invitati non ricevono saldo o benefici propri sull'ordine comune.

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
