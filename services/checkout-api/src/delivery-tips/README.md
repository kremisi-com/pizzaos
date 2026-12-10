# Mance dopo la consegna

Il servizio autorizza sul titolare canonico e la sede verifica l'appartenenza dell'operatore. Legge il rider dell'assegnazione definitiva, conservata anche dopo il completamento, e ne registra il riferimento per la quota. La riserva acquisisce il lock canonico dell'ordine, verifica il destinatario, ammette il lavoro di recupero e salva tutto nella stessa transazione.

Il PaymentIntent diretto usa la chiave stabile della mancia e il [conto Connect dell’onboarding della sede](../restaurant-onboarding/README.md), condiviso con il checkout degli ordini. La riserva verifica il collegamento attivo nella stessa transazione in cui registra il destinatario. Il servizio salva l'ID del PaymentIntent prima di restituire il client secret effimero. I job non ricreano un intento ambiguo dopo la finestra in cui la chiave Stripe è garantita. Un intento senza ID pubblicato può diventare obsoleto senza addebiti. Il job verifica gli intenti con carta in attesa per almeno 24 ore; dopo sono disponibili rilettura esplicita e webhook. Elaborazioni in corso continuano a essere verificate.

Riconciliazioni concorrenti usano la revisione del provider e rileggono lo stato dopo un conflitto. Aggiornamenti senza variazione economica non invalidano la revisione del gestore. La liquidazione blocca la riga, verifica la revisione e registra il fatto una sola volta. Rimborsi e contestazioni mantengono il movimento storico.

[Attivazione](../../pilot-operations.md#attivazione-delle-mance-stripe-connect) · [Contratti PostgreSQL](../delivery-tips.acceptance.test.ts) · [Addebito diretto e firma](stripe.test.ts).
