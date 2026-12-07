# Requisiti

1. Il team PizzaOS abilita il collegamento per una sede determinata. Il gestore autorizzato di A può aprire o riprendere la procedura di A. Un operatore di B non può leggere o modificare la configurazione di A.
2. Per A e per uno stesso ambiente è presente un solo conto operativo. Due avvii paralleli, un link scaduto, il ritorno dal modulo e un riavvio del servizio non creano un secondo conto.
3. Il titolare inserisce o conferma dati, IBAN e termini sulla pagina Stripe. Il ritorno alla app può restituire uno stato in attesa. La carta diventa disponibile quando Stripe conferma pagamenti, accrediti, capacità carta e commissioni a carico dell’esercente e il team ha abilitato la sede.
4. Una perdita di idoneità sospende i nuovi incassi e mantiene leggibile lo storico. Il gestore vede se può riprendere la procedura o deve attendere Stripe.
5. Le associazioni mance già presenti possono essere adottate previa verifica del conto, della sede e dell’ambiente. Un conflitto resta visibile e non sovrascrive un collegamento. Le sedi A e B usate per il collaudo hanno conti distinti.
