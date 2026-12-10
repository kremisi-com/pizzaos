# Requisiti

1. Il rimborso di un ordine incassato su A è inviato ad A anche dopo una sospensione o sostituzione del conto della sede. Un ordine pagato in precedenza sul conto di piattaforma è riconciliato e rimborsato su quel conto. La mancia di un ordine storico completato segue il conto attivo della sede al momento del nuovo addebito.
2. Annullamenti dopo scadenza, rimborsi di aggiunte, rimborsi parziali e recupero dei pagamenti dei gruppi conservano gli esiti definitivi del rispettivo conto.
3. Webhook notificati due volte o in ordine diverso convergono allo stato Stripe corrente. Un evento di B riferito a un tentativo di A non modifica A. Eventi con firma o ambiente invalidi sono respinti.
4. L’anteprima del passaggio distingue tentativi storici, tentativi Connect e casi con esito incerto. Un gruppo aperto con quote storiche non genera un addebito sul nuovo conto prima della gestione delle quote preesistenti. Il passaggio conserva ordini e rimborsi già registrati.
