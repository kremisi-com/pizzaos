# Verifica locale della modifica ordine

Conferma funzionale: Andrea, chat del 2 dicembre 2026. Implementazione client: modalità modifica sulle route operative, snapshot acquistati immutabili, nuove scelte nel menu/carrello, preventivo e pagamento del delta tramite i port esistenti, uscita con conservazione integrale del carrello standard. Nessuna modifica alle API del servizio, ai prezzi configurati o al catalogo amministrativo.

## Verifiche eseguite

- `pnpm --filter @pizzaos/client lint`: superato senza warning.
- `pnpm --filter @pizzaos/client typecheck`: superato.
- `pnpm --filter @pizzaos/client test`: 495/495 test superati prima delle ultime rifiniture di presentazione e degli ultimi due contratti pagamento. Dopo le rifiniture: 98/98 test pertinenti superati; suite indipendente definitiva `order-modification.contract.test.tsx`: 28/28, inclusi risposta persa/retry identico e conservazione dei campi Stripe durante refresh e 3DS.
- `pnpm architecture:check`: confini rispettati, 4/4 test superati.
- `PIZZAOS_BUILD_DIRECTORY=.next-order-modification-build pnpm --filter @pizzaos/client build`: build produzione isolata superata, incluse lint e verifica tipi.
- `pnpm exec playwright test --config playwright.order-modification.config.ts`: percorso integrato superato con servizio e identità del fixture locale. Controlla ingresso da Ordini, snapshot senza pulsanti, aggiunta dal menu, quantità/note, reload, ripristino byte esatti dopo annullamento, conferma delle sole nuove righe e unicità dell'ordine. Viewport 375, 390 e 1280 px senza eccedenze orizzontali; screenshot ispezionato a 390 px.

Il test browser iniziale è stato corretto per inviare l'header Origin alle richieste preparatorie del fixture; una successiva esecuzione ha evidenziato una lettura superflua del body della risposta dopo la navigazione, eliminata dal test. La prova finale passa. Gli artefatti rimangono in `test-results/order-modification` (ignorati da Git).

Le prove Stripe usano un provider di test del componente: verificano identità dei campi, singola conferma e assenza di segreti nello storage. Non attestano un nuovo pagamento Stripe esterno né un rilascio o collaudo online. Il workspace contiene lavorazioni concorrenti estranee, escluse dal commit di questo intervento.
