# Caricamento del client

`PizzaLoading` è la presentazione condivisa dei caricamenti del client, esportata da `@/features/loading`. Riceve `label` (messaggio italiano già posseduto dal chiamante) e `compact` opzionale per le attese all'interno di pannelli. La vista predefinita centra la pizza nell'area dei contenuti senza overlay o blocchi della navigazione.

La pizza approvata usa otto tranci, contorni sottili, ingredienti essenziali e palette ufficiale PizzaOS, indipendente dai colori configurati dalla sede. Ogni trancio si stacca e scompare, poi ricompare; il ciclo CSS dura sei secondi. Nessun timer JavaScript, richiesta di rete, dipendenza aggiuntiva o durata minima artificiale. Con `prefers-reduced-motion: reduce` la pizza resta intera e ferma. Il messaggio è un unico `role="status"`; l'illustrazione è decorativa e non annuncia i fotogrammi.

Il chiamante mantiene caricamento, dati, errori e retry: il loader non conferma operazioni o pagamenti e non sostituisce le riletture in background quando esistono già contenuti utilizzabili. I pulsanti occupati conservano il proprio testo e gli stati disabilitati. Il fallback delle route usa lo stesso componente, prima dell'arrivo dei dati della pagina.

Comportamento e casi limite: [interfaccia operativa](../../../../../.agents/product-definition/flows/poc-and-interface.md#caricamenti-del-client). Verifica locale: `src/test/pizza-loading.test.tsx` e scenario del catalogo lento in `tests/e2e/individual-cart.spec.ts` (movimento, riduzione movimento, navbar e risoluzione dell'attesa). Queste prove non attestano un rilascio online o miglioramenti dei tempi API.

Verifiche eseguite sull'incremento: lint e typecheck client, 617 test client, build di produzione isolata `.next-pizza-loading-build`, controlli architetturali e dieci scenari Playwright del carrello (con ripetizione mirata riuscita del catalogo lento). Screenshot mobile controllato in `.codex/evidence/pizza-loading-mobile.png`, artefatto locale ignorato da Git. Nessuna nuova verifica online.
