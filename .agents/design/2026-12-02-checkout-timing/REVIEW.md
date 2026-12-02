# Riesame locale — 2 dicembre 2026

## Ambito approvato e implementato

Tre modalità Quando?, slot singoli e coppie contigue dal calendario admin, pannello Cambia data e stile client approvato. Il servizio conferma una finestra della coppia e calcola il 3% sui prodotti netti dopo coupon/premi; nel gruppo esclude i contributi pagati. Draft e tentativo conservano entrambi gli ID; riordino li azzera e conversione iniziale nel gruppo li conserva. Nessun cambiamento alle configurazioni delle sedi o al POC.

## Evidenze

- Test indipendenti SDD: UI inizialmente rossa per modalità mancanti; servizio inizialmente rosso sul campo non supportato. Le ulteriori prove UI hanno rilevato e corretto il caso di una sola finestra della coppia piena e gli estremi mancanti/non validi. Finali: 9 UI, 11 servizio, 14 promozioni/gruppo/HTTP/fuso passati.
- `individual-draft.test.ts`: 13 passati, compresa copia della richiesta originale flessibile. `customer-orders-reorder.test.ts`: 12 passati; `shared-cart-bootstrap.test.ts`: 17 passati, inclusa conservazione della coppia.
- Suite completa client eseguita: 446 passati e un fallimento dovuto all'aspettativa precedente di uno slot nel menu Quando?. Il test è stato aggiornato al messaggio ASAP. La riesecuzione mirata successiva ha avuto un timeout transitorio preesistente sul caricamento del catalogo, poi `individual-cart.test.tsx` isolato è passato 10/10. Gli altri quattro file del run mirato sono passati (51 test).
- Suite completa servizio eseguita: 1077 passati, 59 skipped; quattro suite PostgreSQL non eseguibili senza database di test dedicato (`postgres-read`, benchmark read-getters, realtime HTTP/repository). Ulteriori test nuovi HTTP e fuso passati nel run mirato. Non è un gate completo PostgreSQL verde.
- Build e lint client/servizio, typecheck client/servizio/dominio, lint dominio e `pnpm architecture:check`: passati. Build client isolata `.next-checkout-timing-build`.
- `playwright.checkout-timing.config.ts`: percorso mobile attraverso API/servizio locale, slot singolo, cambio data, coppia flessibile, sconto canonico 48 centesimi su 1600, reload e larghezza 320 px passati. Screenshot di slot e pannello ispezionati; stile conforme alle proposte.
- `playwright.checkout-alignment.config.ts`: 10/10 passati. Il dev server ha emesso un errore webpack transitorio durante il cambio route, recuperato senza fallimenti del flusso. Il dock lascia il contenuto raggiungibile.

## Limiti

Verifiche locali con repository e provider fixture. Nessuna prova del nuovo comportamento sul deploy, nessuna nuova attestazione Stripe/Google/Neon online o su dispositivi fisici. Le modifiche concorrenti esterne a questo intervento sono escluse dal commit.
