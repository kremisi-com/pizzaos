# Cart

La superficie comune dei prezzi espone anche `useVisibleCartRefresh`. L’hook notifica il ritorno sulla pagina visibile quando abilitato. La scelta dei dati da rileggere, delle revisioni e del momento di riconciliazione rimane nel flusso individuale o di gruppo.

I collegamenti operativi verso menu e checkout usano la navigazione client per conservare il ciclo delle letture posseduto dalla composizione. Il carrello attende ancora il catalogo della sede corretta prima di mostrare le righe; il draft non diventa un listino autorevole.

Il carrello operativo individuale vuoto estende la tonalità di fondo a tutta l'altezza disponibile e mostra «Powered by PizzaOS» sopra la navigazione senza scorrere nelle viewport ordinarie. Lo stato vuoto occupa lo spazio residuo dopo intestazione e footer; con altezze insufficienti o testo ingrandito il contenuto resta scorribile. La regressione `tests/e2e/individual-cart.spec.ts` verifica sfondo e footer a 375×667, 390×740, 390×844 e 1280×800.

Il carrello operativo attende il catalogo della sede prima di presentare righe, avvisi e checkout. Durante il caricamento non interpreta i dati mancanti come rimozioni. Un prodotto realmente assente mostra l'avviso italiano esistente anche nel titolo e nelle note, mai l'ID tecnico; quantità, note e rimozione restano disponibili. Test differiti e recupero dopo errore in `individual-cart.test.tsx`, prova browser con catalogo rallentato in `tests/e2e/individual-cart.spec.ts`.

`IndividualCartScreen` riceve opzionalmente la presentazione `modification`: intestazione del contesto e righe già inviate in sola lettura. Le sue callback continuano a modificare soltanto la composizione delle nuove righe fornita dal chiamante; gestione e conservazione del carrello standard appartengono alla feature `individual-ordering`. Il dock distingue l'importo **Da aggiungere**. [Flusso corrente](../../../../../.agents/product-definition/flows/customer-ordering-and-payment.md#modifica-ordine-nel-carrello).

Owns the individual customer's persisted cart lines and cart review screen. `cart-model` exposes load, save, add, quantity, remove, and clear operations; the screen also consumes the client API port.

Group orders keep separate state. Checkout owns slot selection, payment, and order confirmation. This cart's storage key and line shape are part of the current demo-state contract, so changes need persistence and reorder coverage.

The screen resolves product names from the catalog port when hydrating or updating API cart lines. Reordered products retain their readable names instead of displaying transport identifiers.

Il carrello POC usa lo stesso stato iniziale vuoto sul server e nel primo render del browser. Dopo il montaggio carica righe e catalogo tramite il port esistente, conservando quantità, note e contenuto persistito. Il render non legge o riscrive lo storage e l'idratazione non richiede di rigenerare un HTML diverso da quello del server.

Run `pnpm --filter @pizzaos/client test` for cart model, screen, and local API coverage.

Il public entry `index.ts` espone `IndividualCartScreen`, presentazione del carrello operativo su `/ordina/carrello`. Riceve composizione, catalogo e callback dal flusso individuale, senza usare il repository POC. Riusa gli stili del POC, con quantità a passi, rimozione, svuotamento, note e modifica delle scelte. La stima dei prodotti usa i resolver pubblici del dominio, comprese Pizza e Menu; consegna, benefici e totale definitivo restano nel preventivo server. Il pulsante checkout rimane sopra la navigazione mobile. Test dedicati: `src/test/individual-cart.test.tsx` e `pnpm exec playwright test --config playwright.individual-cart.config.ts` dalla root.

Il carrello operativo usa un fondo uniforme a tutta larghezza, senza sfumature, aloni del riepilogo o pannelli decorativi vuoti a fondo pagina. Il contenuto mantiene una larghezza di lettura limitata su desktop. Il blocco fisso del checkout è esterno al riepilogo e resta ancorato al viewport anche nei carrelli lunghi. Lo spazio a fondo pagina permette di leggere il riepilogo e raggiungere lo svuotamento sopra il blocco checkout. La suite browser verifica posizione e scorrimento su mobile e desktop.

L'entry pubblico espone anche `CartProductRow` e `cartPresentationStyles` per la presentazione delle righe nei due flussi, e `OrderActionDock` per importo, istruzioni e azione sopra la navigazione. Sono componenti di presentazione: il chiamante possiede stime, dati confermati, permessi e callback. Il dock misura la propria altezza e la pubblica al footer root, che riserva una sola volta lo spazio per rendere raggiungibili i contenuti finali anche quando il messaggio occupa più righe. Il carrello non aggiunge un secondo distanziatore né impone un'altezza minima di un viewport prima del footer. I pagamenti e le revisioni del gruppo restano nella feature `group-order`.

La stima e i dettagli delle Box usano il risolutore condiviso dei Menu: quantità delle scelte moltiplicate per quelle della riga, prezzo fisso più variazioni e snapshot leggibili dei prodotti. Composizioni con quantità diverse restano righe distinte. Test `catalog-boxes.test.tsx` e `individual-cart.test.tsx`.

Con tastiera aperta durante la compilazione, `OrderActionDock` si nasconde per lasciare leggibili i suggerimenti e ricompare alla chiusura. La misura resta riservata nel footer per evitare salti del contenuto. La rilevazione usa Visual Viewport e focus di scrittura, distinguendo zoom e variazioni della barra browser. Test `order-action-dock.test.tsx` e `tests/e2e/operational-checkout.spec.ts` con viewport ridotto; la simulazione browser non sostituisce la verifica su tastiera fisica mobile.

`CartPriceTimer` presenta soltanto l'icona e il tempo residuo numerico in alto a destra nel carrello individuale e condiviso. Non apre popup e non espone proroghe. `CartPrices` non renderizza pannelli quando non ci sono verifiche, revisioni o errori da mostrare; alla scadenza gli avvisi restano inline e preservano le azioni correttive. Nessuna promessa di prezzi garantiti è mostrata nel client. Le scadenze e i controlli restano del servizio. Test `individual-cart.test.tsx`, `persistent-group.test.tsx` e scenario «verifica carrello individuale» con `pnpm exec playwright test --config playwright.group-ordering.config.ts --grep "verifica carrello individuale"`.
